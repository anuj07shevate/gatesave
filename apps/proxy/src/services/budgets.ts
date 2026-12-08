import { and, eq, lte, ne, sql } from 'drizzle-orm';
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

export function estimateRequestTokens(request: ChatCompletionRequest): {
  promptTokens: number;
  completionTokens: number;
} {
  const messageChars = request.messages
    .map((m) => {
      const text = extractTextContent(m.content);
      const calls = m.tool_calls ? JSON.stringify(m.tool_calls) : '';
      return `${text}${calls}`;
    })
    .join('\n');
  const toolSchemaChars = request.tools ? JSON.stringify(request.tools) : '';
  const promptTokens =
    estimateTokensFromText(messageChars) + estimateTokensFromText(toolSchemaChars);
  const completionTokens = request.max_tokens ?? 1024;
  return { promptTokens, completionTokens };
}

export type BudgetEvaluation =
  | {
      action: 'allow';
      model: string;
      budget: CustomerBudget | null;
      estimatedCostMicroUsd: number;
      reservedMicroUsd: number;
    }
  | {
      action: 'downgrade';
      model: string;
      originalModel: string;
      budget: CustomerBudget;
      estimatedCostMicroUsd: number;
      reservedMicroUsd: number;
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

async function tryAtomicReserve(
  db: GateSaveDb,
  budgetId: string,
  budgetMonth: string,
  reserveMicroUsd: number,
  hardLimitMicroUsd: number,
  wasDowngraded: boolean,
  now: Date,
): Promise<boolean> {
  const safeReserve = Math.max(0, Math.trunc(reserveMicroUsd));
  const res = await db
    .update(customerBudgets)
    .set({
      currentMonthSpendMicroUsd: sql`${customerBudgets.currentMonthSpendMicroUsd} + ${safeReserve}`,
      downgradedCount: wasDowngraded
        ? sql`${customerBudgets.downgradedCount} + 1`
        : customerBudgets.downgradedCount,
      updatedAt: now,
    })
    .where(
      and(
        eq(customerBudgets.id, budgetId),
        eq(customerBudgets.budgetMonth, budgetMonth),
        lte(sql`${customerBudgets.currentMonthSpendMicroUsd} + ${safeReserve}`, hardLimitMicroUsd),
      ),
    );

  return (res.rowsAffected ?? 0) > 0;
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
    return {
      action: 'allow',
      model: targetModel,
      budget: null,
      estimatedCostMicroUsd: 0,
      reservedMicroUsd: 0,
    };
  }

  const rows = await db
    .select()
    .from(customerBudgets)
    .where(and(eq(customerBudgets.orgId, org.id), eq(customerBudgets.customerId, customerId)))
    .limit(1);

  let budget = rows[0];
  if (!budget) {
    return {
      action: 'allow',
      model: targetModel,
      budget: null,
      estimatedCostMicroUsd: 0,
      reservedMicroUsd: 0,
    };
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
      .where(and(eq(customerBudgets.id, budget.id), ne(customerBudgets.budgetMonth, currentMonth)));

    const refreshed = await db
      .select()
      .from(customerBudgets)
      .where(eq(customerBudgets.id, budget.id))
      .limit(1);
    budget = refreshed[0] ?? budget;
  }

  const { promptTokens, completionTokens } = estimateRequestTokens(request);
  const estPrimaryCost = calculateCostMicroUsd(targetModel, promptTokens, completionTokens);

  if (budget.currentMonthSpendMicroUsd + estPrimaryCost <= budget.monthlyLimitMicroUsd) {
    const reserved = await tryAtomicReserve(
      db,
      budget.id,
      currentMonth,
      estPrimaryCost,
      budget.hardLimitMicroUsd,
      false,
      now,
    );
    if (reserved) {
      return {
        action: 'allow',
        model: targetModel,
        budget,
        estimatedCostMicroUsd: estPrimaryCost,
        reservedMicroUsd: estPrimaryCost,
      };
    }
    // Re-read after concurrent update exceeded limit
    const latest = await db
      .select()
      .from(customerBudgets)
      .where(eq(customerBudgets.id, budget.id))
      .limit(1);
    budget = latest[0] ?? budget;
  }

  // Monthly soft cap exceeded -> attempt auto-downgrade
  const orgMap = parseOrgDowngradeMap(org.downgradeMapJson);
  const cheaperModel = resolveDowngradeModel(targetModel, orgMap, budget.downgradeModel);

  if (!cheaperModel) {
    const reservedPrimary = await tryAtomicReserve(
      db,
      budget.id,
      currentMonth,
      estPrimaryCost,
      budget.hardLimitMicroUsd,
      false,
      now,
    );
    if (!reservedPrimary) {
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
      reservedMicroUsd: estPrimaryCost,
    };
  }

  const estCheaperCost = calculateCostMicroUsd(cheaperModel, promptTokens, completionTokens);
  const reservedCheaper = await tryAtomicReserve(
    db,
    budget.id,
    currentMonth,
    estCheaperCost,
    budget.hardLimitMicroUsd,
    true,
    now,
  );
  if (!reservedCheaper) {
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
    reservedMicroUsd: estCheaperCost,
  };
}

export async function reconcileCustomerSpend(
  db: GateSaveDb,
  budgetId: string,
  reservedMicroUsd: number,
  actualMicroUsd: number,
  now = new Date(),
): Promise<void> {
  const delta = Math.trunc(actualMicroUsd) - Math.trunc(reservedMicroUsd);
  if (delta === 0) return;
  const currentMonth = getCurrentUtcMonth(now);

  await db
    .update(customerBudgets)
    .set({
      currentMonthSpendMicroUsd: sql`MAX(0, ${customerBudgets.currentMonthSpendMicroUsd} + ${delta})`,
      updatedAt: now,
    })
    .where(and(eq(customerBudgets.id, budgetId), eq(customerBudgets.budgetMonth, currentMonth)));
}
