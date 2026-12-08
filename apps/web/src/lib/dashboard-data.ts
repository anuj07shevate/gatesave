import crypto from 'node:crypto';
import { and, desc, eq, gte, like } from 'drizzle-orm';
import {
  customerBudgets,
  encryptSecret,
  generateVirtualKey,
  loopEvents,
  organizations,
  providerKeys,
  requestLogs,
  routingRules,
  shadowEvals,
  users,
  virtualKeys,
  type GateSaveDb,
  type KeyRing,
} from '@gatesave/db';
import {
  buildSavingsRecommendation,
  inferProviderFromModel,
  MIN_SHADOW_SAMPLES,
  type ProviderId,
  type RequestStatus,
  type SavingsRecommendation,
} from '@gatesave/shared';

export interface OverviewData {
  totalRequests: number;
  totalSpendMicroUsd: number;
  savedTotalMicroUsd: number;
  savedCacheMicroUsd: number;
  savedDowngradeMicroUsd: number;
  savedLoopMicroUsd: number;
  avgLatencyMs: number;
  cacheHits: number;
  downgradedCount: number;
  preventedLoops: number;
  dailySeries: Array<{
    date: string;
    spendUsd: number;
    savedUsd: number;
    avgLatencyMs: number;
    requests: number;
  }>;
  modelBreakdown: Array<{
    model: string;
    requests: number;
    spendMicroUsd: number;
    savedMicroUsd: number;
  }>;
}

export async function getOverviewMetrics(
  db: GateSaveDb,
  orgId: string,
  days = 7,
): Promise<OverviewData> {
  const safeDays = Math.max(1, Math.min(30, Math.trunc(days)));
  const since = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);

  const logs = await db
    .select()
    .from(requestLogs)
    .where(and(eq(requestLogs.orgId, orgId), gte(requestLogs.createdAt, since)))
    .orderBy(requestLogs.createdAt);

  const loops = await db
    .select()
    .from(loopEvents)
    .where(and(eq(loopEvents.orgId, orgId), gte(loopEvents.createdAt, since)));

  let totalSpendMicroUsd = 0;
  let savedCacheMicroUsd = 0;
  let savedDowngradeMicroUsd = 0;
  let totalLatency = 0;
  let cacheHits = 0;
  let downgradedCount = 0;

  const dayMap = new Map<
    string,
    { spendMicro: number; savedMicro: number; latencySum: number; count: number }
  >();
  for (let i = safeDays - 1; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    dayMap.set(key, { spendMicro: 0, savedMicro: 0, latencySum: 0, count: 0 });
  }

  const modelMap = new Map<
    string,
    { requests: number; spendMicroUsd: number; savedMicroUsd: number }
  >();

  for (const log of logs) {
    totalSpendMicroUsd += log.costMicroUsd;
    totalLatency += log.latencyMs;

    if (log.cacheHit) {
      cacheHits += 1;
      savedCacheMicroUsd += log.savedMicroUsd;
    } else if (log.downgraded || log.savedMicroUsd > 0) {
      if (log.downgraded) downgradedCount += 1;
      if (log.status !== 'loop_halted') {
        savedDowngradeMicroUsd += log.savedMicroUsd;
      }
    }

    const dayKey = log.createdAt.toISOString().slice(0, 10);
    const dayBucket = dayMap.get(dayKey);
    if (dayBucket) {
      dayBucket.spendMicro += log.costMicroUsd;
      dayBucket.savedMicro += log.savedMicroUsd;
      dayBucket.latencySum += log.latencyMs;
      dayBucket.count += 1;
    }

    const mBucket = modelMap.get(log.actualModel) ?? {
      requests: 0,
      spendMicroUsd: 0,
      savedMicroUsd: 0,
    };
    mBucket.requests += 1;
    mBucket.spendMicroUsd += log.costMicroUsd;
    mBucket.savedMicroUsd += log.savedMicroUsd;
    modelMap.set(log.actualModel, mBucket);
  }

  const savedLoopMicroUsd = loops.reduce((acc, l) => acc + l.estimatedSavedMicroUsd, 0);
  const savedTotalMicroUsd = savedCacheMicroUsd + savedDowngradeMicroUsd + savedLoopMicroUsd;

  const dailySeries = Array.from(dayMap.entries()).map(([date, bucket]) => ({
    date: date.slice(5),
    spendUsd: Math.round(bucket.spendMicro / 10_000) / 100,
    savedUsd: Math.round(bucket.savedMicro / 10_000) / 100,
    avgLatencyMs: bucket.count > 0 ? Math.round(bucket.latencySum / bucket.count) : 0,
    requests: bucket.count,
  }));

  const modelBreakdown = Array.from(modelMap.entries())
    .map(([model, stats]) => ({ model, ...stats }))
    .sort((a, b) => b.requests - a.requests);

  return {
    totalRequests: logs.length,
    totalSpendMicroUsd,
    savedTotalMicroUsd,
    savedCacheMicroUsd,
    savedDowngradeMicroUsd,
    savedLoopMicroUsd,
    avgLatencyMs: logs.length > 0 ? Math.round(totalLatency / logs.length) : 0,
    cacheHits,
    downgradedCount,
    preventedLoops: loops.length,
    dailySeries,
    modelBreakdown,
  };
}

export interface ShadowEvidenceRow {
  id: string;
  routeKey: string;
  primaryModel: string;
  candidateModel: string;
  judgeModel: string;
  parityScore: number;
  primaryCostMicroUsd: number;
  candidateCostMicroUsd: number;
  primaryLatencyMs: number;
  candidateLatencyMs: number;
  judgeReason: string | null;
  createdAt: string;
}

export interface PendingShadowRoute {
  routeKey: string;
  primaryModel: string;
  candidateModel: string;
  sampleCount: number;
  neededSamples: number;
}

export interface SavingsDashboardData {
  recommendations: SavingsRecommendation[];
  pendingRoutes: PendingShadowRoute[];
  evidenceByPair: Record<string, ShadowEvidenceRow[]>;
  rules: Array<typeof routingRules.$inferSelect>;
}

export async function getSavingsData(
  db: GateSaveDb,
  orgId: string,
): Promise<SavingsDashboardData> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [evals, rules, logs] = await Promise.all([
    db
      .select()
      .from(shadowEvals)
      .where(eq(shadowEvals.orgId, orgId))
      .orderBy(desc(shadowEvals.createdAt)),
    db.select().from(routingRules).where(eq(routingRules.orgId, orgId)),
    db
      .select({
        routeKey: requestLogs.routeKey,
        requestedModel: requestLogs.requestedModel,
      })
      .from(requestLogs)
      .where(and(eq(requestLogs.orgId, orgId), gte(requestLogs.createdAt, sevenDaysAgo))),
  ]);

  const groups = new Map<
    string,
    {
      routeKey: string;
      primaryModel: string;
      candidateModel: string;
      rows: typeof evals;
    }
  >();

  for (const ev of evals) {
    const key = `${ev.routeKey}::${ev.primaryModel}::${ev.candidateModel}`;
    const existing = groups.get(key) ?? {
      routeKey: ev.routeKey,
      primaryModel: ev.primaryModel,
      candidateModel: ev.candidateModel,
      rows: [],
    };
    existing.rows.push(ev);
    groups.set(key, existing);
  }

  const recommendations: SavingsRecommendation[] = [];
  const pendingRoutes: PendingShadowRoute[] = [];
  const evidenceByPair: Record<string, ShadowEvidenceRow[]> = {};

  for (const [key, group] of groups.entries()) {
    evidenceByPair[key] = group.rows.slice(0, 20).map((r) => ({
      id: r.id,
      routeKey: r.routeKey,
      primaryModel: r.primaryModel,
      candidateModel: r.candidateModel,
      judgeModel: r.judgeModel,
      parityScore: r.parityScore,
      primaryCostMicroUsd: r.primaryCostMicroUsd,
      candidateCostMicroUsd: r.candidateCostMicroUsd,
      primaryLatencyMs: r.primaryLatencyMs,
      candidateLatencyMs: r.candidateLatencyMs,
      judgeReason: r.judgeReason,
      createdAt: r.createdAt.toISOString(),
    }));

    if (group.rows.length < MIN_SHADOW_SAMPLES) {
      pendingRoutes.push({
        routeKey: group.routeKey,
        primaryModel: group.primaryModel,
        candidateModel: group.candidateModel,
        sampleCount: group.rows.length,
        neededSamples: MIN_SHADOW_SAMPLES,
      });
      continue;
    }

    const observed7d = logs.filter(
      (l) =>
        l.requestedModel === group.primaryModel &&
        (l.routeKey ?? 'default') === group.routeKey,
    ).length;
    const projectedMonthlyReqs = Math.max(group.rows.length, Math.round((observed7d * 30) / 7));

    const matchingRule = rules.find(
      (r) =>
        r.routeKey === group.routeKey &&
        r.sourceModel === group.primaryModel &&
        r.targetModel === group.candidateModel &&
        r.appliedAt !== null,
    );

    const rec = buildSavingsRecommendation({
      routeKey: group.routeKey,
      primaryModel: group.primaryModel,
      candidateModel: group.candidateModel,
      candidateProvider: inferProviderFromModel(group.candidateModel),
      scores: group.rows.map((r) => r.parityScore),
      primaryCostsMicroUsd: group.rows.map((r) => r.primaryCostMicroUsd),
      candidateCostsMicroUsd: group.rows.map((r) => r.candidateCostMicroUsd),
      primaryLatenciesMs: group.rows.map((r) => r.primaryLatencyMs),
      candidateLatenciesMs: group.rows.map((r) => r.candidateLatencyMs),
      observedMonthlySourceRequests: projectedMonthlyReqs,
      alreadyApplied: Boolean(matchingRule),
    });

    if (rec) {
      recommendations.push(rec);
    }
  }

  recommendations.sort(
    (a, b) => b.projectedMonthlySavingsMicroUsd - a.projectedMonthlySavingsMicroUsd,
  );

  return { recommendations, pendingRoutes, evidenceByPair, rules };
}

export async function applyRouteSwitch(
  db: GateSaveDb,
  orgId: string,
  input: { routeKey: string; primaryModel: string; candidateModel: string },
): Promise<{ ok: true; ruleId: string } | { ok: false; message: string }> {
  const evals = await db
    .select({ id: shadowEvals.id })
    .from(shadowEvals)
    .where(
      and(
        eq(shadowEvals.orgId, orgId),
        eq(shadowEvals.routeKey, input.routeKey),
        eq(shadowEvals.primaryModel, input.primaryModel),
        eq(shadowEvals.candidateModel, input.candidateModel),
      ),
    );

  if (evals.length < MIN_SHADOW_SAMPLES) {
    return {
      ok: false,
      message: `At least ${MIN_SHADOW_SAMPLES} scored shadow samples are required before applying a route switch (found ${evals.length}).`,
    };
  }

  const now = new Date();
  const targetProvider = inferProviderFromModel(input.candidateModel);
  const existing = await db
    .select()
    .from(routingRules)
    .where(
      and(
        eq(routingRules.orgId, orgId),
        eq(routingRules.routeKey, input.routeKey),
        eq(routingRules.sourceModel, input.primaryModel),
      ),
    )
    .limit(1);

  if (existing[0]) {
    await db
      .update(routingRules)
      .set({
        targetProvider,
        targetModel: input.candidateModel,
        isActive: true,
        appliedAt: now,
        updatedAt: now,
      })
      .where(and(eq(routingRules.id, existing[0].id), eq(routingRules.orgId, orgId)));
    return { ok: true, ruleId: existing[0].id };
  }

  const ruleId = `rule_${crypto.randomBytes(8).toString('hex')}`;
  await db.insert(routingRules).values({
    id: ruleId,
    orgId,
    name: `1-Click Savings (${input.routeKey})`,
    routeKey: input.routeKey,
    sourceModel: input.primaryModel,
    targetProvider,
    targetModel: input.candidateModel,
    shadowEnabled: false,
    shadowSampleRatePct: 10,
    shadowCandidateProvider: targetProvider,
    shadowCandidateModel: input.candidateModel,
    judgeModel: null,
    isActive: true,
    appliedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  return { ok: true, ruleId };
}

export async function revertRouteSwitch(
  db: GateSaveDb,
  orgId: string,
  input: { routeKey: string; primaryModel: string },
): Promise<boolean> {
  const targetProvider = inferProviderFromModel(input.primaryModel);
  const res = await db
    .update(routingRules)
    .set({
      targetProvider,
      targetModel: input.primaryModel,
      appliedAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(routingRules.orgId, orgId),
        eq(routingRules.routeKey, input.routeKey),
        eq(routingRules.sourceModel, input.primaryModel),
      ),
    );
  return (res.rowsAffected ?? 0) > 0;
}

export async function createOrgRoutingRule(
  db: GateSaveDb,
  orgId: string,
  input: {
    name: string;
    routeKey: string;
    sourceModel: string;
    targetProvider: ProviderId;
    targetModel: string;
    shadowEnabled: boolean;
    shadowSampleRatePct: number;
    shadowCandidateProvider?: ProviderId | null;
    shadowCandidateModel?: string | null;
    judgeModel?: string | null;
  },
) {
  const id = `rule_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date();
  await db.insert(routingRules).values({
    id,
    orgId,
    name: input.name,
    routeKey: input.routeKey,
    sourceModel: input.sourceModel,
    targetProvider: input.targetProvider,
    targetModel: input.targetModel,
    shadowEnabled: input.shadowEnabled,
    shadowSampleRatePct: input.shadowSampleRatePct,
    shadowCandidateProvider: input.shadowCandidateProvider ?? null,
    shadowCandidateModel: input.shadowCandidateModel ?? null,
    judgeModel: input.judgeModel ?? null,
    isActive: true,
    appliedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function getKeysAndSettings(db: GateSaveDb, orgId: string) {
  const [orgRows, vKeys, pKeys] = await Promise.all([
    db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1),
    db
      .select({
        id: virtualKeys.id,
        name: virtualKeys.name,
        keyPrefix: virtualKeys.keyPrefix,
        rateLimitRpm: virtualKeys.rateLimitRpm,
        isActive: virtualKeys.isActive,
        lastUsedAt: virtualKeys.lastUsedAt,
        createdAt: virtualKeys.createdAt,
      })
      .from(virtualKeys)
      .where(eq(virtualKeys.orgId, orgId))
      .orderBy(desc(virtualKeys.createdAt)),
    db
      .select({
        id: providerKeys.id,
        provider: providerKeys.provider,
        label: providerKeys.label,
        keyLast4: providerKeys.keyLast4,
        keyVersion: providerKeys.keyVersion,
        isActive: providerKeys.isActive,
        createdAt: providerKeys.createdAt,
        updatedAt: providerKeys.updatedAt,
      })
      .from(providerKeys)
      .where(eq(providerKeys.orgId, orgId))
      .orderBy(desc(providerKeys.createdAt)),
  ]);

  return {
    org: orgRows[0] ?? null,
    virtualKeys: vKeys,
    providerKeys: pKeys,
  };
}

export async function createOrgVirtualKey(
  db: GateSaveDb,
  orgId: string,
  input: { name: string; rateLimitRpm: number },
) {
  const generated = generateVirtualKey();
  const id = `vk_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date();
  await db.insert(virtualKeys).values({
    id,
    orgId,
    name: input.name,
    keyPrefix: generated.keyPrefix,
    keyHash: generated.keyHash,
    rateLimitRpm: input.rateLimitRpm,
    isActive: true,
    createdAt: now,
  });
  return { id, name: input.name, keyPrefix: generated.keyPrefix, rawKey: generated.rawKey };
}

export async function revokeOrgVirtualKey(
  db: GateSaveDb,
  orgId: string,
  keyId: string,
): Promise<boolean> {
  const res = await db
    .update(virtualKeys)
    .set({ isActive: false })
    .where(and(eq(virtualKeys.id, keyId), eq(virtualKeys.orgId, orgId)));
  return (res.rowsAffected ?? 0) > 0;
}

export async function upsertOrgProviderKey(
  db: GateSaveDb,
  orgId: string,
  input: { provider: ProviderId; label: string; apiKey: string },
  keyRing: KeyRing,
): Promise<{ ok: true; id: string } | { ok: false; status: number; message: string }> {
  const orgRows = await db
    .select({ isDemo: organizations.isDemo })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);

  if (orgRows[0]?.isDemo) {
    return {
      ok: false,
      status: 403,
      message: 'Demo organization cannot store or use external provider API keys.',
    };
  }

  const encryptedKey = encryptSecret(input.apiKey, keyRing);
  const keyLast4 = input.apiKey.slice(-4);
  const now = new Date();

  const existing = await db
    .select({ id: providerKeys.id })
    .from(providerKeys)
    .where(and(eq(providerKeys.orgId, orgId), eq(providerKeys.provider, input.provider)))
    .limit(1);

  if (existing[0]) {
    await db
      .update(providerKeys)
      .set({
        label: input.label,
        encryptedKey,
        keyVersion: keyRing.currentVersion,
        keyLast4,
        isActive: true,
        updatedAt: now,
      })
      .where(and(eq(providerKeys.id, existing[0].id), eq(providerKeys.orgId, orgId)));
    return { ok: true, id: existing[0].id };
  }

  const id = `pk_${crypto.randomBytes(8).toString('hex')}`;
  await db.insert(providerKeys).values({
    id,
    orgId,
    provider: input.provider,
    label: input.label,
    encryptedKey,
    keyVersion: keyRing.currentVersion,
    keyLast4,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });
  return { ok: true, id };
}

export async function getCustomerBudgets(db: GateSaveDb, orgId: string) {
  return db
    .select()
    .from(customerBudgets)
    .where(eq(customerBudgets.orgId, orgId))
    .orderBy(desc(customerBudgets.currentMonthSpendMicroUsd));
}

export async function upsertCustomerBudget(
  db: GateSaveDb,
  orgId: string,
  input: {
    customerId: string;
    monthlyLimitMicroUsd: number;
    hardLimitMicroUsd: number;
    downgradeModel?: string | null;
  },
) {
  const now = new Date();
  const budgetMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const hardLimit = Math.max(input.monthlyLimitMicroUsd, input.hardLimitMicroUsd);

  const existing = await db
    .select()
    .from(customerBudgets)
    .where(
      and(eq(customerBudgets.orgId, orgId), eq(customerBudgets.customerId, input.customerId)),
    )
    .limit(1);

  if (existing[0]) {
    await db
      .update(customerBudgets)
      .set({
        monthlyLimitMicroUsd: input.monthlyLimitMicroUsd,
        hardLimitMicroUsd: hardLimit,
        downgradeModel: input.downgradeModel ?? null,
        updatedAt: now,
      })
      .where(and(eq(customerBudgets.id, existing[0].id), eq(customerBudgets.orgId, orgId)));
    return existing[0].id;
  }

  const id = `bud_${crypto.randomBytes(8).toString('hex')}`;
  await db.insert(customerBudgets).values({
    id,
    orgId,
    customerId: input.customerId,
    monthlyLimitMicroUsd: input.monthlyLimitMicroUsd,
    hardLimitMicroUsd: hardLimit,
    downgradeModel: input.downgradeModel ?? null,
    currentMonthSpendMicroUsd: 0,
    budgetMonth,
    downgradedCount: 0,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export async function getOrgLogs(
  db: GateSaveDb,
  orgId: string,
  filters?: {
    status?: RequestStatus | 'all';
    model?: string;
    customerId?: string;
    limit?: number;
  },
) {
  const conditions = [eq(requestLogs.orgId, orgId)];
  if (filters?.status && filters.status !== 'all') {
    conditions.push(eq(requestLogs.status, filters.status));
  }
  if (filters?.model && filters.model.trim()) {
    conditions.push(like(requestLogs.actualModel, `%${filters.model.trim()}%`));
  }
  if (filters?.customerId && filters.customerId.trim()) {
    conditions.push(like(requestLogs.customerId, `%${filters.customerId.trim()}%`));
  }

  const limit = Math.max(1, Math.min(200, filters?.limit ?? 60));

  const [logs, loops] = await Promise.all([
    db
      .select()
      .from(requestLogs)
      .where(and(...conditions))
      .orderBy(desc(requestLogs.createdAt))
      .limit(limit),
    db
      .select()
      .from(loopEvents)
      .where(eq(loopEvents.orgId, orgId))
      .orderBy(desc(loopEvents.createdAt))
      .limit(20),
  ]);

  return { logs, loops };
}

export async function deleteOrganizationHard(
  db: GateSaveDb,
  params: {
    orgId: string;
    actorRole: 'owner' | 'admin' | 'member' | 'demo';
    confirmOrgName: string;
  },
): Promise<
  | { ok: true; orgId: string }
  | { ok: false; status: 400 | 403 | 404; error: string }
> {
  if (params.actorRole !== 'owner' && params.actorRole !== 'admin') {
    return {
      ok: false,
      status: 403,
      error: 'Only organization owners or admins can delete an organization.',
    };
  }

  const orgRows = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, params.orgId))
    .limit(1);

  const org = orgRows[0];
  if (!org) {
    return { ok: false, status: 404, error: 'Organization not found.' };
  }

  if (org.isDemo) {
    return {
      ok: false,
      status: 403,
      error: 'Demo organization cannot be deleted.',
    };
  }

  if (params.confirmOrgName !== org.name) {
    return {
      ok: false,
      status: 400,
      error: 'Confirmation text does not match the exact organization name.',
    };
  }

  // Hard delete in ONE transaction across every org-scoped table (does not rely on CASCADE)
  await db.transaction(async (tx) => {
    await tx.delete(shadowEvals).where(eq(shadowEvals.orgId, params.orgId));
    await tx.delete(loopEvents).where(eq(loopEvents.orgId, params.orgId));
    await tx.delete(requestLogs).where(eq(requestLogs.orgId, params.orgId));
    await tx.delete(routingRules).where(eq(routingRules.orgId, params.orgId));
    await tx.delete(customerBudgets).where(eq(customerBudgets.orgId, params.orgId));
    await tx.delete(providerKeys).where(eq(providerKeys.orgId, params.orgId));
    await tx.delete(virtualKeys).where(eq(virtualKeys.orgId, params.orgId));
    await tx.delete(users).where(eq(users.orgId, params.orgId));
    await tx.delete(organizations).where(eq(organizations.id, params.orgId));
  });

  return { ok: true, orgId: params.orgId };
}
