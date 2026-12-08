import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { calculateCostMicroUsd } from '@gatesave/shared';
import { getDb, type GateSaveDb } from './client.js';
import { hashPassword, hashVirtualKey } from './crypto.js';
import {
  customerBudgets,
  loopEvents,
  organizations,
  requestLogs,
  routingRules,
  shadowEvals,
  users,
  virtualKeys,
} from './schema.js';

export const DEMO_ORG_ID = 'org_demo_gatesave';
export const DEMO_USER_ID = 'usr_demo_gatesave';
export const DEMO_USER_EMAIL = 'demo@gatesave.dev';
export const DEFAULT_DEMO_VIRTUAL_KEY = 'gs_live_demo000000000000000000000000';

/**
 * Deterministic PRNG (Mulberry32) for idempotent 7-day traffic generation.
 */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic, idempotent 7-day demo org seed.
 * Resets ONLY DEMO_ORG_ID records so other tenant organizations remain untouched.
 */
export async function seedDemoOrg(customDb?: GateSaveDb): Promise<{
  orgId: string;
  userId: string;
  demoVirtualKey: string;
}> {
  const db = customDb ?? getDb().db;
  const now = new Date();
  const demoVirtualKey = process.env.DEMO_VIRTUAL_KEY?.trim() || DEFAULT_DEMO_VIRTUAL_KEY;
  const rng = createSeededRng(20261208);

  return db.transaction(async (tx) => {
    // Clean existing demo org rows (cascades from organizations, plus explicit safety deletes)
    await tx.delete(shadowEvals).where(eq(shadowEvals.orgId, DEMO_ORG_ID));
    await tx.delete(loopEvents).where(eq(loopEvents.orgId, DEMO_ORG_ID));
    await tx.delete(requestLogs).where(eq(requestLogs.orgId, DEMO_ORG_ID));
    await tx.delete(routingRules).where(eq(routingRules.orgId, DEMO_ORG_ID));
    await tx.delete(customerBudgets).where(eq(customerBudgets.orgId, DEMO_ORG_ID));
    await tx.delete(virtualKeys).where(eq(virtualKeys.orgId, DEMO_ORG_ID));
    await tx.delete(users).where(eq(users.orgId, DEMO_ORG_ID));
    await tx.delete(organizations).where(eq(organizations.id, DEMO_ORG_ID));

    // 1. Demo Organization (Mock Provider only, storeBodies = false)
    await tx.insert(organizations).values({
    id: DEMO_ORG_ID,
    name: 'Acme AI (Live Demo)',
    slug: 'acme-ai-demo',
    isDemo: true,
    storeBodies: false,
    loopMaxRepeats: 5,
    loopWindowSeconds: 60,
    loopSessionCapMicroUsd: 250_000,
    createdAt: new Date(now.getTime() - 14 * 86_400_000),
    updatedAt: now,
  });

  // 2. Demo User
  await tx.insert(users).values({
    id: DEMO_USER_ID,
    orgId: DEMO_ORG_ID,
    email: DEMO_USER_EMAIL,
    name: 'Demo Engineer',
    passwordHash: hashPassword('DemoPass!2026'),
    role: 'demo',
    createdAt: new Date(now.getTime() - 14 * 86_400_000),
  });

  // 3. Demo Virtual Key
  const demoKeyId = 'vk_demo_primary';
  await tx.insert(virtualKeys).values({
    id: demoKeyId,
    orgId: DEMO_ORG_ID,
    name: 'Demo Gateway Key',
    keyPrefix: demoVirtualKey.slice(0, 14),
    keyHash: hashVirtualKey(demoVirtualKey),
    rateLimitRpm: 120,
    isActive: true,
    lastUsedAt: now,
    createdAt: new Date(now.getTime() - 14 * 86_400_000),
  });

  // 4. 3 Auto-Downgraded Customers (UTC current month)
  const budgetMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  await tx.insert(customerBudgets).values([
    {
      id: 'bud_demo_1',
      orgId: DEMO_ORG_ID,
      customerId: 'cust_finops_pro',
      monthlyLimitMicroUsd: 5_000_000,
      hardLimitMicroUsd: 12_000_000,
      downgradeModel: 'mock-mini',
      currentMonthSpendMicroUsd: 5_420_000,
      budgetMonth,
      downgradedCount: 14,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'bud_demo_2',
      orgId: DEMO_ORG_ID,
      customerId: 'cust_legal_copilot',
      monthlyLimitMicroUsd: 3_000_000,
      hardLimitMicroUsd: 8_000_000,
      downgradeModel: 'mock-mini',
      currentMonthSpendMicroUsd: 3_210_000,
      budgetMonth,
      downgradedCount: 9,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'bud_demo_3',
      orgId: DEMO_ORG_ID,
      customerId: 'cust_support_bot',
      monthlyLimitMicroUsd: 1_500_000,
      hardLimitMicroUsd: 4_000_000,
      downgradeModel: 'mock-mini',
      currentMonthSpendMicroUsd: 1_680_000,
      budgetMonth,
      downgradedCount: 11,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  // 5. Routing Rules (2 shadow-enabled ready for 1-Click Savings + 1 collecting samples)
  const ruleSupportId = 'rule_demo_support';
  const ruleCodeId = 'rule_demo_code';
  const ruleExtractId = 'rule_demo_extract';

  await tx.insert(routingRules).values([
    {
      id: ruleSupportId,
      orgId: DEMO_ORG_ID,
      name: 'Support Triage Shadow',
      routeKey: 'support-triage',
      sourceModel: 'mock-pro',
      targetProvider: 'mock',
      targetModel: 'mock-pro',
      shadowEnabled: true,
      shadowSampleRatePct: 10,
      shadowCandidateProvider: 'mock',
      shadowCandidateModel: 'mock-mini',
      judgeModel: 'mock-judge',
      isActive: true,
      appliedAt: null,
      createdAt: new Date(now.getTime() - 7 * 86_400_000),
      updatedAt: now,
    },
    {
      id: ruleCodeId,
      orgId: DEMO_ORG_ID,
      name: 'Code Review Summary Shadow',
      routeKey: 'code-review',
      sourceModel: 'mock-standard',
      targetProvider: 'mock',
      targetModel: 'mock-standard',
      shadowEnabled: true,
      shadowSampleRatePct: 10,
      shadowCandidateProvider: 'mock',
      shadowCandidateModel: 'mock-mini',
      judgeModel: 'mock-judge',
      isActive: true,
      appliedAt: null,
      createdAt: new Date(now.getTime() - 7 * 86_400_000),
      updatedAt: now,
    },
    {
      id: ruleExtractId,
      orgId: DEMO_ORG_ID,
      name: 'Document Extraction Shadow',
      routeKey: 'doc-extract',
      sourceModel: 'mock-pro',
      targetProvider: 'mock',
      targetModel: 'mock-pro',
      shadowEnabled: true,
      shadowSampleRatePct: 10,
      shadowCandidateProvider: 'mock',
      shadowCandidateModel: 'mock-standard',
      judgeModel: 'mock-judge',
      isActive: true,
      appliedAt: null,
      createdAt: new Date(now.getTime() - 2 * 86_400_000),
      updatedAt: now,
    },
  ]);

  // 6. 7 Days of Realistic Request Logs (168 normal/cached/downgraded/failover + 2 loop halts)
  const logRows: Array<typeof requestLogs.$inferInsert> = [];
  const customers = [
    'cust_finops_pro',
    'cust_legal_copilot',
    'cust_support_bot',
    'cust_enterprise_eu',
  ];

  for (let dayOffset = 6; dayOffset >= 0; dayOffset -= 1) {
    const reqsToday = 22 + Math.floor(rng() * 8);
    for (let i = 0; i < reqsToday; i += 1) {
      const ts = new Date(
        now.getTime() -
          dayOffset * 86_400_000 -
          Math.floor(rng() * 20 * 3_600_000),
      );
      const roll = rng();
      const routeKey =
        roll < 0.45 ? 'support-triage' : roll < 0.8 ? 'code-review' : 'doc-extract';
      const requestedModel = routeKey === 'code-review' ? 'mock-standard' : 'mock-pro';
      const promptTokens = 650 + Math.floor(rng() * 900);
      const completionTokens = 220 + Math.floor(rng() * 340);
      const customerId = customers[Math.floor(rng() * customers.length)]!;

      const isCacheHit = i % 4 === 0;
      const isDowngraded =
        !isCacheHit &&
        (customerId === 'cust_finops_pro' ||
          customerId === 'cust_legal_copilot' ||
          customerId === 'cust_support_bot') &&
        i % 5 === 1;
      const isFailover = !isCacheHit && !isDowngraded && i === 7;

      const actualModel = isDowngraded
        ? 'mock-mini'
        : isFailover
          ? 'mock-standard'
          : requestedModel;
      const originalCost = calculateCostMicroUsd(requestedModel, promptTokens, completionTokens);
      const actualCost = isCacheHit
        ? 0
        : calculateCostMicroUsd(actualModel, promptTokens, completionTokens);
      const saved = Math.max(0, originalCost - actualCost);

      const latencyMs = isCacheHit
        ? 6 + Math.floor(rng() * 10)
        : actualModel === 'mock-mini'
          ? 180 + Math.floor(rng() * 90)
          : 420 + Math.floor(rng() * 260);

      logRows.push({
        id: `req_demo_${dayOffset}_${i}`,
        orgId: DEMO_ORG_ID,
        virtualKeyId: demoKeyId,
        customerId,
        sessionId: `sess_demo_${dayOffset}_${i % 6}`,
        routeKey,
        requestedModel,
        actualModel,
        provider: 'mock',
        statusCode: 200,
        status: isCacheHit
          ? 'cache_hit'
          : isDowngraded
            ? 'downgraded'
            : isFailover
              ? 'failover'
              : 'ok',
        latencyMs,
        promptTokens,
        completionTokens,
        costMicroUsd: actualCost,
        originalCostMicroUsd: originalCost,
        savedMicroUsd: saved,
        costEstimated: false,
        cacheHit: isCacheHit,
        downgraded: isDowngraded,
        failoverUsed: isFailover,
        streamed: i % 3 === 0,
        errorMessage: null,
        requestHash: `hash_${dayOffset}_${i}`,
        promptBody: null,
        responseBody: null,
        createdAt: ts,
      });
    }
  }

  // 7. 2 Prevented Agent Loops
  const loop1Ts = new Date(now.getTime() - 2 * 86_400_000 - 3_600_000);
  const loop2Ts = new Date(now.getTime() - 14 * 3_600_000);
  const loopSaved1 = calculateCostMicroUsd('mock-pro', 1400, 450) * 12;
  const loopSaved2 = calculateCostMicroUsd('mock-standard', 1100, 380) * 9;

  await tx.insert(loopEvents).values([
    {
      id: 'loop_demo_1',
      orgId: DEMO_ORG_ID,
      virtualKeyId: demoKeyId,
      customerId: 'cust_finops_pro',
      sessionId: 'sess_agent_runaway_41',
      reason: 'repeat_threshold',
      repeatCount: 6,
      sessionSpendMicroUsd: 112_000,
      requestHash: '9f8e7d6c5b4a3210',
      model: 'mock-pro',
      estimatedSavedMicroUsd: loopSaved1,
      createdAt: loop1Ts,
    },
    {
      id: 'loop_demo_2',
      orgId: DEMO_ORG_ID,
      virtualKeyId: demoKeyId,
      customerId: 'cust_legal_copilot',
      sessionId: 'sess_agent_spend_88',
      reason: 'session_spend_cap',
      repeatCount: 4,
      sessionSpendMicroUsd: 264_500,
      requestHash: '1a2b3c4d5e6f7788',
      model: 'mock-standard',
      estimatedSavedMicroUsd: loopSaved2,
      createdAt: loop2Ts,
    },
  ]);

  logRows.push(
    {
      id: 'req_demo_loop_1',
      orgId: DEMO_ORG_ID,
      virtualKeyId: demoKeyId,
      customerId: 'cust_finops_pro',
      sessionId: 'sess_agent_runaway_41',
      routeKey: 'support-triage',
      requestedModel: 'mock-pro',
      actualModel: 'mock-pro',
      provider: 'mock',
      statusCode: 429,
      status: 'loop_halted',
      latencyMs: 3,
      promptTokens: 0,
      completionTokens: 0,
      costMicroUsd: 0,
      originalCostMicroUsd: loopSaved1,
      savedMicroUsd: loopSaved1,
      costEstimated: true,
      cacheHit: false,
      downgraded: false,
      failoverUsed: false,
      streamed: false,
      errorMessage: 'Agent loop halted: 6 identical/near-identical requests in 60s (limit: 5).',
      requestHash: '9f8e7d6c5b4a3210',
      promptBody: null,
      responseBody: null,
      createdAt: loop1Ts,
    },
    {
      id: 'req_demo_loop_2',
      orgId: DEMO_ORG_ID,
      virtualKeyId: demoKeyId,
      customerId: 'cust_legal_copilot',
      sessionId: 'sess_agent_spend_88',
      routeKey: 'code-review',
      requestedModel: 'mock-standard',
      actualModel: 'mock-standard',
      provider: 'mock',
      statusCode: 429,
      status: 'loop_halted',
      latencyMs: 2,
      promptTokens: 0,
      completionTokens: 0,
      costMicroUsd: 0,
      originalCostMicroUsd: loopSaved2,
      savedMicroUsd: loopSaved2,
      costEstimated: true,
      cacheHit: false,
      downgraded: false,
      failoverUsed: false,
      streamed: false,
      errorMessage: 'Agent loop halted: session spend exceeded $0.25 cap.',
      requestHash: '1a2b3c4d5e6f7788',
      promptBody: null,
      responseBody: null,
      createdAt: loop2Ts,
    },
  );

  // Batch insert logs (chunks of 50 for SQLite bind limits)
  for (let idx = 0; idx < logRows.length; idx += 50) {
    await tx.insert(requestLogs).values(logRows.slice(idx, idx + 50));
  }

  // 8. Pre-computed Shadow Evals:
  //    - 38 samples for support-triage (mock-pro -> mock-mini) => Ready 1-Click Savings #1
  //    - 34 samples for code-review (mock-standard -> mock-mini) => Ready 1-Click Savings #2
  //    - 12 samples for doc-extract (mock-pro -> mock-standard) => Pending (< 30 samples)
  const evalRows: Array<typeof shadowEvals.$inferInsert> = [];

  for (let i = 0; i < 38; i += 1) {
    const pTokens = 900 + Math.floor(rng() * 500);
    const cTokens = 280 + Math.floor(rng() * 180);
    evalRows.push({
      id: `eval_demo_support_${i}`,
      orgId: DEMO_ORG_ID,
      routingRuleId: ruleSupportId,
      requestLogId: logRows[i % logRows.length]!.id,
      routeKey: 'support-triage',
      primaryModel: 'mock-pro',
      candidateModel: 'mock-mini',
      judgeModel: 'mock-judge',
      parityScore: 90 + Math.floor(rng() * 8),
      primaryCostMicroUsd: calculateCostMicroUsd('mock-pro', pTokens, cTokens),
      candidateCostMicroUsd: calculateCostMicroUsd('mock-mini', pTokens, cTokens),
      primaryLatencyMs: 520 + Math.floor(rng() * 180),
      candidateLatencyMs: 190 + Math.floor(rng() * 70),
      judgeReason: 'Ticket intent classification and suggested action match primary output.',
      createdAt: new Date(now.getTime() - Math.floor(rng() * 6 * 86_400_000)),
    });
  }

  for (let i = 0; i < 34; i += 1) {
    const pTokens = 1100 + Math.floor(rng() * 600);
    const cTokens = 320 + Math.floor(rng() * 190);
    evalRows.push({
      id: `eval_demo_code_${i}`,
      orgId: DEMO_ORG_ID,
      routingRuleId: ruleCodeId,
      requestLogId: logRows[(i + 20) % logRows.length]!.id,
      routeKey: 'code-review',
      primaryModel: 'mock-standard',
      candidateModel: 'mock-mini',
      judgeModel: 'mock-judge',
      parityScore: 87 + Math.floor(rng() * 10),
      primaryCostMicroUsd: calculateCostMicroUsd('mock-standard', pTokens, cTokens),
      candidateCostMicroUsd: calculateCostMicroUsd('mock-mini', pTokens, cTokens),
      primaryLatencyMs: 430 + Math.floor(rng() * 140),
      candidateLatencyMs: 175 + Math.floor(rng() * 60),
      judgeReason: 'Diff summary captures all breaking changes and line references accurately.',
      createdAt: new Date(now.getTime() - Math.floor(rng() * 6 * 86_400_000)),
    });
  }

  for (let i = 0; i < 12; i += 1) {
    const pTokens = 850 + Math.floor(rng() * 400);
    const cTokens = 260 + Math.floor(rng() * 120);
    evalRows.push({
      id: `eval_demo_extract_${i}`,
      orgId: DEMO_ORG_ID,
      routingRuleId: ruleExtractId,
      requestLogId: logRows[(i + 40) % logRows.length]!.id,
      routeKey: 'doc-extract',
      primaryModel: 'mock-pro',
      candidateModel: 'mock-standard',
      judgeModel: 'mock-judge',
      parityScore: 84 + Math.floor(rng() * 10),
      primaryCostMicroUsd: calculateCostMicroUsd('mock-pro', pTokens, cTokens),
      candidateCostMicroUsd: calculateCostMicroUsd('mock-standard', pTokens, cTokens),
      primaryLatencyMs: 560 + Math.floor(rng() * 140),
      candidateLatencyMs: 310 + Math.floor(rng() * 90),
      judgeReason: 'JSON schema extraction parity verified on sample document.',
      createdAt: new Date(now.getTime() - Math.floor(rng() * 2 * 86_400_000)),
    });
  }

  for (let idx = 0; idx < evalRows.length; idx += 50) {
    await tx.insert(shadowEvals).values(evalRows.slice(idx, idx + 50));
  }

  return { orgId: DEMO_ORG_ID, userId: DEMO_USER_ID, demoVirtualKey };
  });
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  seedDemoOrg()
    .then((res) => {
      console.log(`[db:seed] Seeded demo org ${res.orgId} cleanly.`);
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error('[db:seed] Failed:', err);
      process.exit(1);
    });
}
