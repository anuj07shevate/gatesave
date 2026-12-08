import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import {
  createDbConnection,
  generateVirtualKey,
  organizations,
  routingRules,
  shadowEvals,
  virtualKeys,
  type GateSaveDb,
} from '@gatesave/db';
import {
  buildSavingsRecommendation,
  MIN_SHADOW_SAMPLES,
  parseEnv,
  proxyEnvSchema,
  type ProxyEnv,
} from '@gatesave/shared';
import { createDefaultAdapters } from '../adapters/index.js';
import { createProxyApp } from '../app.js';
import {
  parseJudgeResult,
  selectJudgeModel,
  ShadowEvaluator,
  shouldSampleShadow,
} from '../services/shadow.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../../../packages/db/drizzle');

function makeTestEnv(): ProxyEnv {
  return parseEnv(
    proxyEnvSchema,
    {
      DATABASE_URL: ':memory:',
      NODE_ENV: 'test',
      PROXY_PORT: '4000',
      ALLOWED_ORIGIN: 'http://localhost:3000',
      ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      ENCRYPTION_KEY_VERSION: '1',
      ENABLE_SEMANTIC_CACHE: 'false',
      SHADOW_CONCURRENCY: '2',
    },
    'shadow-test',
  );
}

describe('Shadow Testing & 1-Click Savings (Phase 3)', () => {
  let db: GateSaveDb;
  let closeDb: () => void;

  beforeEach(async () => {
    const conn = createDbConnection({ url: ':memory:' });
    await migrate(conn.db, { migrationsFolder: MIGRATIONS_DIR });
    db = conn.db;
    closeDb = () => conn.client.close();
  });

  afterEach(() => {
    closeDb();
  });

  it('samples according to configured percentage and enforces judge !== candidate', () => {
    expect(shouldSampleShadow(0, () => 0)).toBe(false);
    expect(shouldSampleShadow(100, () => 0.999)).toBe(true);
    expect(shouldSampleShadow(10, () => 0.05)).toBe(true);
    expect(shouldSampleShadow(10, () => 0.15)).toBe(false);

    // Even if configured judge equals candidate, selectJudgeModel picks a different model
    expect(selectJudgeModel('mock-pro', 'mock-mini', 'mock-mini')).not.toBe('mock-mini');
    expect(selectJudgeModel('gpt-4o', 'gpt-4o-mini', 'gpt-4o-mini')).not.toBe('gpt-4o-mini');
    expect(selectJudgeModel('mock-pro', 'mock-judge', 'mock-judge')).not.toBe('mock-judge');

    expect(parseJudgeResult('{"score": 94, "reason": "Strong parity"}')).toEqual({
      score: 94,
      reason: 'Strong parity',
    });
    expect(parseJudgeResult('{"score": 140}')).toMatchObject({ score: 100 });
  });

  it('replays candidate and scores with judge asynchronously without delaying live response', async () => {
    const now = new Date();
    const orgId = 'org_shadow_1';
    await db.insert(organizations).values({
      id: orgId,
      name: 'Shadow Org',
      slug: 'shadow-org',
      isDemo: false,
      storeBodies: false,
      loopMaxRepeats: 5,
      loopWindowSeconds: 60,
      loopSessionCapMicroUsd: 250_000,
      createdAt: now,
      updatedAt: now,
    });

    const vk = generateVirtualKey();
    await db.insert(virtualKeys).values({
      id: 'vk_shadow',
      orgId,
      name: 'Shadow Key',
      keyPrefix: vk.keyPrefix,
      keyHash: vk.keyHash,
      rateLimitRpm: 120,
      isActive: true,
      createdAt: now,
    });

    await db.insert(routingRules).values({
      id: 'rule_shadow',
      orgId,
      name: 'Support Triage',
      routeKey: 'support-triage',
      sourceModel: 'mock-pro',
      targetProvider: 'mock',
      targetModel: 'mock-pro',
      shadowEnabled: true,
      shadowSampleRatePct: 100,
      shadowCandidateProvider: 'mock',
      shadowCandidateModel: 'mock-mini',
      judgeModel: 'mock-judge',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const adapters = createDefaultAdapters();
    const shadowEvaluator = new ShadowEvaluator({
      adapters,
      concurrency: 2,
      randomFn: () => 0.01,
    });

    const { app, telemetry } = createProxyApp(makeTestEnv(), {
      db,
      adapters,
      shadowEvaluator,
    });

    const res = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${vk.rawKey}`,
        'content-type': 'application/json',
        'x-gatesave-route': 'support-triage',
      },
      body: JSON.stringify({
        model: 'mock-pro',
        messages: [{ role: 'user', content: 'Classify ticket: billing invoice failed' }],
        gatesave: { mock_latency_ms: 0 },
      }),
    });
    expect(res.status).toBe(200);

    await telemetry.flush();
    await shadowEvaluator.flush();

    const evals = await db.select().from(shadowEvals).where(eq(shadowEvals.orgId, orgId));
    expect(evals.length).toBe(1);
    const row = evals[0]!;
    expect(row.primaryModel).toBe('mock-pro');
    expect(row.candidateModel).toBe('mock-mini');
    expect(row.judgeModel).toBe('mock-judge');
    expect(row.judgeModel).not.toBe(row.candidateModel);
    expect(row.parityScore).toBeGreaterThanOrEqual(80);
    expect(row.parityScore).toBeLessThanOrEqual(100);
    expect(row.candidateCostMicroUsd).toBeLessThan(row.primaryCostMicroUsd);
  });

  it('requires >= 30 samples before emitting a 1-Click Savings recommendation', () => {
    const scores29 = Array.from({ length: MIN_SHADOW_SAMPLES - 1 }, () => 92);
    const belowThreshold = buildSavingsRecommendation({
      routeKey: 'support-triage',
      primaryModel: 'mock-pro',
      candidateModel: 'mock-mini',
      candidateProvider: 'mock',
      scores: scores29,
      primaryCostsMicroUsd: scores29.map(() => 10_000),
      candidateCostsMicroUsd: scores29.map(() => 400),
      primaryLatenciesMs: scores29.map(() => 600),
      candidateLatenciesMs: scores29.map(() => 220),
      observedMonthlySourceRequests: 10_000,
      alreadyApplied: false,
    });
    expect(belowThreshold).toBeNull();

    const scores30 = Array.from({ length: MIN_SHADOW_SAMPLES }, () => 93);
    const ready = buildSavingsRecommendation({
      routeKey: 'support-triage',
      primaryModel: 'mock-pro',
      candidateModel: 'mock-mini',
      candidateProvider: 'mock',
      scores: scores30,
      primaryCostsMicroUsd: scores30.map(() => 10_000),
      candidateCostsMicroUsd: scores30.map(() => 400),
      primaryLatenciesMs: scores30.map(() => 600),
      candidateLatenciesMs: scores30.map(() => 220),
      observedMonthlySourceRequests: 10_000,
      alreadyApplied: false,
    });
    expect(ready).not.toBeNull();
    expect(ready?.sampleCount).toBe(30);
    expect(ready?.avgParityScore).toBe(93);
    expect(ready?.confidencePct).toBeGreaterThanOrEqual(90);
    // (10,000 - 400) * 10,000 = 96,000,000 micro-USD ($96.00/mo)
    expect(ready?.projectedMonthlySavingsMicroUsd).toBe(96_000_000);
  });
});
