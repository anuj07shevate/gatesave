import { and, eq, sql } from 'drizzle-orm';
import { customerBudgets, type CustomerBudget, type GateSaveDb, type Organization } from '@gatesave/db';
import {
  calculateCostMicroUsd,
  estimateTokensFromText,
  resolveDowngradeModel,
  type ChatCompletionRequest,
} from '@gatesave/shared';
import { extractTextContent } from '../adapters/types.js';

export function getCurrentUtcMonth(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export type BudgetEvaluation =
  | {
      action: 'allow';
      model: string;
      budget: CustomerBudget | null;
      estimatedCostMicroUsd: number;
    }
  | {
      action: 'downgrade';
      model: string;
      originalModel: string;
      budget: CustomerBudget;
      estimatedCostMicroUsd: number;
    }
  | {
      action: 'block';
      statusCode: 402;
      reason: string;
      budget: CustomerBudget;
      estimatedCostMicroUsd: number;
    };

function parseOrgDowngradeMap(raw: string | null): Record<string, string> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // Ignore malformed JSON overrides
  }
  return null;
}

export async function evaluateCustomerBudget(params: {
  db: GateSaveDb;
  org: Organization;
  customerId: string | undefined;
  targetModel: string;
  request: ChatCompletionRequest;
  now?: Date;
}): Promise<BudgetEvaluation> {
  const { db, org, customerId, targetModel, request, now = new Date() } = params;
  if (!customerId) {
    return { action: 'allow', model: targetModel, budget: null, estimatedCostMicroUsd: 0 };
  }

  const rows = await db
    .select()
    .from(customerBudgets)
    .where(and(eq(customerBudgets.orgId, org.id), eq(customerBudgets.customerId, customerId)))
    .limit(1);

  let budget = rows[0];
  if (!budget) {
    return { action: 'allow', model: targetModel, budget: null, estimatedCostMicroUsd: 0 };
  }

  const currentMonth = getCurrentUtcMonth(now);
  if (budget.budgetMonth !== currentMonth) {
    await db
      .update(customerBudgets)
      .set({
        budgetMonth: currentMonth,
        currentMonthSpendMicroUsd: 0,
        downgradedCount: 0,
        updatedAt: now,
      })
      .where(eq(customerBudgets.id, budget.id));

    budget = {
      ...budget,
      budgetMonth: currentMonth,
      currentMonthSpendMicroUsd: 0,
      downgradedCount: 0,
      updatedAt: now,
    };
  }

  const promptText = request.messages.map((m) => extractTextContent(m.content)).join('\n');
  const estPromptTokens = estimateTokensFromText(promptText);
  const estCompletionTokens = request.max_tokens ?? 512;
  const estPrimaryCost = calculateCostMicroUsd(targetModel, estPromptTokens, estCompletionTokens);

  if (budget.currentMonthSpendMicroUsd + estPrimaryCost <= budget.monthlyLimitMicroUsd) {
    return {
      action: 'allow',
      model: targetModel,
      budget,
      estimatedCostMicroUsd: estPrimaryCost,
    };
  }

  // Monthly soft cap exceeded -> attempt auto-downgrade
  const orgMap = parseOrgDowngradeMap(org.downgradeMapJson);
  const cheaperModel = resolveDowngradeModel(targetModel, orgMap, budget.downgradeModel);

  if (!cheaperModel) {
    if (budget.currentMonthSpendMicroUsd + estPrimaryCost > budget.hardLimitMicroUsd) {
      return {
        action: 'block',
        statusCode: 402,
        reason: `Customer "${customerId}" exceeded monthly hard budget cap (${budget.hardLimitMicroUsd} micro-USD) and no cheaper model is configured.`,
        budget,
        estimatedCostMicroUsd: estPrimaryCost,
      };
    }
    return {
      action: 'allow',
      model: targetModel,
      budget,
      estimatedCostMicroUsd: estPrimaryCost,
    };
  }

  const estCheaperCost = calculateCostMicroUsd(cheaperModel, estPromptTokens, estCompletionTokens);
  if (budget.currentMonthSpendMicroUsd + estCheaperCost > budget.hardLimitMicroUsd) {
    return {
      action: 'block',
      statusCode: 402,
      reason: `Customer "${customerId}" exceeded monthly hard budget cap (${budget.hardLimitMicroUsd} micro-USD) even after downgrade to ${cheaperModel}.`,
      budget,
      estimatedCostMicroUsd: estCheaperCost,
    };
  }

  return {
    action: 'downgrade',
    model: cheaperModel,
    originalModel: targetModel,
    budget,
    estimatedCostMicroUsd: estCheaperCost,
  };
}

export async function recordCustomerSpend(
  db: GateSaveDb,
  budgetId: string,
  costMicroUsd: number,
  wasDowngraded: boolean,
  now = new Date(),
): Promise<void> {
  const safeCost = Math.max(0, Math.trunc(costMicroUsd));
  const currentMonth = getCurrentUtcMonth(now);

  await db
    .update(customerBudgets)
    .set({
      currentMonthSpendMicroUsd: sql`CASE WHEN ${customerBudgets.budgetMonth} = ${currentMonth} THEN ${customerBudgets.currentMonthSpendMicroUsd} + ${safeCost} ELSE ${safeCost} END`,
      downgradedCount: wasDowngraded
        ? sql`CASE WHEN ${customerBudgets.budgetMonth} = ${currentMonth} THEN ${customerBudgets.downgradedCount} + 1 ELSE 1 END`
        : customerBudgets.downgradedCount,
      budgetMonth: currentMonth,
      updatedAt: now,
    })
    .where(eq(customerBudgets.id, budgetId));
}
