import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import {
  buildKeyRing,
  createDbConnection,
  DEMO_ORG_ID,
  organizations,
  requestLogs,
  seedDemoOrg,
  shadowEvals,
  type GateSaveDb,
} from '@gatesave/db';
import {
  applyRouteSwitch,
  createOrgVirtualKey,
  getCustomerBudgets,
  getKeysAndSettings,
  getOrgLogs,
  getOverviewMetrics,
  getSavingsData,
  revokeOrgVirtualKey,
  upsertCustomerBudget,
  upsertOrgProviderKey,
} from '../lib/dashboard-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../../../packages/db/drizzle');

describe('Multi-Tenant Isolation & Deterministic Demo Seed (Phase 5)', () => {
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

  it('prevents Tenant A from reading or modifying Tenant B resources', async () => {
    const now = new Date();
    await db.insert(organizations).values([
      {
        id: 'org_tenant_a',
        name: 'Tenant A',
        slug: 'tenant-a',
        isDemo: false,
        storeBodies: false,
        loopMaxRepeats: 5,
        loopWindowSeconds: 60,
        loopSessionCapMicroUsd: 250_000,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'org_tenant_b',
        name: 'Tenant B',
        slug: 'tenant-b',
        isDemo: false,
        storeBodies: false,
        loopMaxRepeats: 5,
        loopWindowSeconds: 60,
        loopSessionCapMicroUsd: 250_000,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const keyB = await createOrgVirtualKey(db, 'org_tenant_b', {
      name: 'Tenant B Secret Key',
      rateLimitRpm: 100,
    });
    const ring = buildKeyRing(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      1,
    );
    await upsertOrgProviderKey(
      db,
      'org_tenant_b',
      { provider: 'openai', label: 'Tenant B OpenAI', apiKey: 'sk-tenant-b-secret-9999' },
      ring,
    );
    await upsertCustomerBudget(db, 'org_tenant_b', {
      customerId: 'tenant_b_vip',
      monthlyLimitMicroUsd: 2_000_000,
      hardLimitMicroUsd: 4_000_000,
    });
    await db.insert(requestLogs).values({
      id: 'req_tenant_b_only',
      orgId: 'org_tenant_b',
      virtualKeyId: keyB.id,
      customerId: 'tenant_b_vip',
      sessionId: 'sess_b',
      routeKey: 'default',
      requestedModel: 'gpt-4o',
      actualModel: 'gpt-4o',
      provider: 'openai',
      statusCode: 200,
      status: 'ok',
      latencyMs: 310,
      promptTokens: 500,
      completionTokens: 200,
      costMicroUsd: 3250,
      originalCostMicroUsd: 3250,
      savedMicroUsd: 0,
      costEstimated: false,
      cacheHit: false,
      downgraded: false,
      failoverUsed: false,
      streamed: false,
      errorMessage: null,
      requestHash: null,
      promptBody: null,
      responseBody: null,
      createdAt: now,
    });

    // Seed 35 shadow evals in Tenant B only
    for (let i = 0; i < 35; i += 1) {
      await db.insert(shadowEvals).values({
        id: `ev_b_${i}`,
        orgId: 'org_tenant_b',
        routingRuleId: null,
        requestLogId: 'req_tenant_b_only',
        routeKey: 'vip-route',
        primaryModel: 'mock-pro',
        candidateModel: 'mock-mini',
        judgeModel: 'mock-judge',
        parityScore: 92,
        primaryCostMicroUsd: 8000,
        candidateCostMicroUsd: 400,
        primaryLatencyMs: 500,
        candidateLatencyMs: 180,
        judgeReason: 'High parity',
        createdAt: now,
      });
    }

    // Tenant A queries MUST return zero records from Tenant B
    const overviewA = await getOverviewMetrics(db, 'org_tenant_a', 7);
    expect(overviewA.totalRequests).toBe(0);
    expect(overviewA.totalSpendMicroUsd).toBe(0);

    const keysA = await getKeysAndSettings(db, 'org_tenant_a');
    expect(keysA.virtualKeys).toHaveLength(0);
    expect(keysA.providerKeys).toHaveLength(0);

    const budgetsA = await getCustomerBudgets(db, 'org_tenant_a');
    expect(budgetsA).toHaveLength(0);

    const logsA = await getOrgLogs(db, 'org_tenant_a');
    expect(logsA.logs).toHaveLength(0);

    const savingsA = await getSavingsData(db, 'org_tenant_a');
    expect(savingsA.recommendations).toHaveLength(0);

    // Tenant A MUST NOT be able to revoke Tenant B's virtual key or apply Tenant B's route switch
    const revokeAttempt = await revokeOrgVirtualKey(db, 'org_tenant_a', keyB.id);
    expect(revokeAttempt).toBe(false);

    const keysB = await getKeysAndSettings(db, 'org_tenant_b');
    expect(keysB.virtualKeys[0]?.isActive).toBe(true);

    const applyAttempt = await applyRouteSwitch(db, 'org_tenant_a', {
      routeKey: 'vip-route',
      primaryModel: 'mock-pro',
      candidateModel: 'mock-mini',
    });
    expect(applyAttempt.ok).toBe(false);
  });

  it('seeds deterministic 7-day demo org idempotently without disturbing other orgs', async () => {
    const now = new Date();
    await db.insert(organizations).values({
      id: 'org_other_real',
      name: 'Other Org',
      slug: 'other-org',
      isDemo: false,
      storeBodies: false,
      loopMaxRepeats: 5,
      loopWindowSeconds: 60,
      loopSessionCapMicroUsd: 250_000,
      createdAt: now,
      updatedAt: now,
    });

    await seedDemoOrg(db);
    // Run a second time to verify idempotency
    await seedDemoOrg(db);

    const overview = await getOverviewMetrics(db, DEMO_ORG_ID, 7);
    expect(overview.totalRequests).toBeGreaterThan(100);
    expect(overview.cacheHits).toBeGreaterThan(10);
    expect(overview.preventedLoops).toBe(2);
    expect(overview.downgradedCount).toBeGreaterThanOrEqual(3);

    const budgets = await getCustomerBudgets(db, DEMO_ORG_ID);
    expect(budgets.length).toBe(3);

    const savings = await getSavingsData(db, DEMO_ORG_ID);
    expect(savings.recommendations.length).toBe(2);
    expect(savings.pendingRoutes.length).toBe(1);
    expect(savings.recommendations[0]?.sampleCount).toBeGreaterThanOrEqual(30);
    expect(savings.recommendations[1]?.sampleCount).toBeGreaterThanOrEqual(30);

    // Demo org cannot save external provider keys
    const ring = buildKeyRing(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      1,
    );
    const demoPkAttempt = await upsertOrgProviderKey(
      db,
      DEMO_ORG_ID,
      { provider: 'openai', label: 'Blocked', apiKey: 'sk-blocked-1234' },
      ring,
    );
    expect(demoPkAttempt.ok).toBe(false);

    // Other org must remain intact
    const otherOrg = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, 'org_other_real'));
    expect(otherOrg.length).toBe(1);
  });
});
