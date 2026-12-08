import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import {
  buildKeyRing,
  createDbConnection,
  customerBudgets,
  DEMO_ORG_ID,
  hashPassword,
  loopEvents,
  organizations,
  providerKeys,
  requestLogs,
  routingRules,
  seedDemoOrg,
  shadowEvals,
  users,
  virtualKeys,
  type GateSaveDb,
} from '@gatesave/db';
import type { Client } from '@libsql/client';
import { verifySameOriginCsrf } from '../lib/csrf.js';
import {
  createOrgVirtualKey,
  deleteOrganizationHard,
  upsertCustomerBudget,
  upsertOrgProviderKey,
} from '../lib/dashboard-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../../../packages/db/drizzle');

async function seedFullOrg(db: GateSaveDb, orgId: string, orgName: string) {
  const now = new Date();
  await db.insert(organizations).values({
    id: orgId,
    name: orgName,
    slug: `${orgId}-slug`,
    isDemo: false,
    storeBodies: false,
    loopMaxRepeats: 5,
    loopWindowSeconds: 60,
    loopSessionCapMicroUsd: 250_000,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(users).values([
    {
      id: `usr_owner_${orgId}`,
      orgId,
      email: `owner@${orgId}.test`,
      name: 'Owner',
      passwordHash: hashPassword('Password123!'),
      role: 'owner',
      createdAt: now,
    },
    {
      id: `usr_member_${orgId}`,
      orgId,
      email: `member@${orgId}.test`,
      name: 'Member',
      passwordHash: hashPassword('Password123!'),
      role: 'member',
      createdAt: now,
    },
  ]);

  const vk = await createOrgVirtualKey(db, orgId, { name: 'Key', rateLimitRpm: 60 });
  const ring = buildKeyRing(
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    1,
  );
  await upsertOrgProviderKey(
    db,
    orgId,
    { provider: 'openai', label: 'OpenAI', apiKey: 'sk-test-123456' },
    ring,
  );
  await upsertCustomerBudget(db, orgId, {
    customerId: 'cust_1',
    monthlyLimitMicroUsd: 1_000_000,
    hardLimitMicroUsd: 2_000_000,
  });
  await db.insert(routingRules).values({
    id: `rule_${orgId}`,
    orgId,
    name: 'Rule',
    routeKey: 'default',
    sourceModel: 'mock-pro',
    targetProvider: 'mock',
    targetModel: 'mock-mini',
    shadowEnabled: false,
    shadowSampleRatePct: 10,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(requestLogs).values({
    id: `req_${orgId}`,
    orgId,
    virtualKeyId: vk.id,
    customerId: 'cust_1',
    sessionId: 'sess_1',
    routeKey: 'default',
    requestedModel: 'mock-pro',
    actualModel: 'mock-mini',
    provider: 'mock',
    statusCode: 200,
    status: 'ok',
    latencyMs: 25,
    promptTokens: 10,
    completionTokens: 10,
    costMicroUsd: 10,
    originalCostMicroUsd: 200,
    savedMicroUsd: 190,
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
  await db.insert(shadowEvals).values({
    id: `ev_${orgId}`,
    orgId,
    routingRuleId: `rule_${orgId}`,
    requestLogId: `req_${orgId}`,
    routeKey: 'default',
    primaryModel: 'mock-pro',
    candidateModel: 'mock-mini',
    judgeModel: 'mock-judge',
    parityScore: 95,
    primaryCostMicroUsd: 200,
    candidateCostMicroUsd: 10,
    primaryLatencyMs: 50,
    candidateLatencyMs: 20,
    judgeReason: 'Good',
    createdAt: now,
  });
  await db.insert(loopEvents).values({
    id: `loop_${orgId}`,
    orgId,
    virtualKeyId: vk.id,
    customerId: 'cust_1',
    sessionId: 'sess_1',
    reason: 'repeat_threshold',
    repeatCount: 6,
    sessionSpendMicroUsd: 500,
    requestHash: 'abc',
    model: 'mock-pro',
    estimatedSavedMicroUsd: 200,
    createdAt: now,
  });
}

describe('Organization Hard Deletion & CSRF Protection', () => {
  let db: GateSaveDb;
  let client: Client;

  beforeEach(async () => {
    const conn = createDbConnection({ url: ':memory:' });
    await migrate(conn.db, { migrationsFolder: MIGRATIONS_DIR });
    db = conn.db;
    client = conn.client;
  });

  afterEach(() => {
    client.close();
  });

  it('refuses demo org, non-owner/admin roles, and wrong confirmation name', async () => {
    await seedDemoOrg(db);
    await seedFullOrg(db, 'org_real', 'Real Startup');

    const demoAttempt = await deleteOrganizationHard(db, {
      orgId: DEMO_ORG_ID,
      actorRole: 'owner',
      confirmOrgName: 'Acme AI (Live Demo)',
    });
    expect(demoAttempt).toMatchObject({ ok: false, status: 403 });

    const memberAttempt = await deleteOrganizationHard(db, {
      orgId: 'org_real',
      actorRole: 'member',
      confirmOrgName: 'Real Startup',
    });
    expect(memberAttempt).toMatchObject({ ok: false, status: 403 });

    const mismatchAttempt = await deleteOrganizationHard(db, {
      orgId: 'org_real',
      actorRole: 'owner',
      confirmOrgName: 'Wrong Name',
    });
    expect(mismatchAttempt).toMatchObject({ ok: false, status: 400 });
  });

  it('hard-deletes all 9 org-scoped tables in one transaction without relying on CASCADE', async () => {
    // Explicitly test with PRAGMA foreign_keys = OFF to prove explicit deletes work
    await client.execute('PRAGMA foreign_keys = OFF');
    await seedFullOrg(db, 'org_target', 'Delete Me Inc');
    await seedFullOrg(db, 'org_keep', 'Keep Me Inc');

    const res = await deleteOrganizationHard(db, {
      orgId: 'org_target',
      actorRole: 'owner',
      confirmOrgName: 'Delete Me Inc',
    });
    expect(res).toEqual({ ok: true, orgId: 'org_target' });

    // Every table for org_target must be completely empty
    expect(await db.select().from(organizations).where(eq(organizations.id, 'org_target'))).toHaveLength(0);
    expect(await db.select().from(users).where(eq(users.orgId, 'org_target'))).toHaveLength(0);
    expect(await db.select().from(virtualKeys).where(eq(virtualKeys.orgId, 'org_target'))).toHaveLength(0);
    expect(await db.select().from(providerKeys).where(eq(providerKeys.orgId, 'org_target'))).toHaveLength(0);
    expect(await db.select().from(customerBudgets).where(eq(customerBudgets.orgId, 'org_target'))).toHaveLength(0);
    expect(await db.select().from(routingRules).where(eq(routingRules.orgId, 'org_target'))).toHaveLength(0);
    expect(await db.select().from(requestLogs).where(eq(requestLogs.orgId, 'org_target'))).toHaveLength(0);
    expect(await db.select().from(shadowEvals).where(eq(shadowEvals.orgId, 'org_target'))).toHaveLength(0);
    expect(await db.select().from(loopEvents).where(eq(loopEvents.orgId, 'org_target'))).toHaveLength(0);

    // Also verify with PRAGMA foreign_keys = ON that org_keep remains 100% intact
    await client.execute('PRAGMA foreign_keys = ON');
    expect(await db.select().from(organizations).where(eq(organizations.id, 'org_keep'))).toHaveLength(1);
    expect(await db.select().from(users).where(eq(users.orgId, 'org_keep'))).toHaveLength(2);
    expect(await db.select().from(requestLogs).where(eq(requestLogs.orgId, 'org_keep'))).toHaveLength(1);
  });

  it('enforces same-origin and custom CSRF header checks', () => {
    const missingHeader = new Request('https://gatesave.vercel.app/api/dashboard/organization', {
      method: 'DELETE',
      headers: { host: 'gatesave.vercel.app', origin: 'https://gatesave.vercel.app' },
    });
    expect(verifySameOriginCsrf(missingHeader)).toBe(false);

    const crossOrigin = new Request('https://gatesave.vercel.app/api/dashboard/organization', {
      method: 'DELETE',
      headers: {
        host: 'gatesave.vercel.app',
        origin: 'https://evil.example',
        'x-gatesave-csrf': '1',
      },
    });
    expect(verifySameOriginCsrf(crossOrigin)).toBe(false);

    const valid = new Request('https://gatesave.vercel.app/api/dashboard/organization', {
      method: 'DELETE',
      headers: {
        host: 'gatesave.vercel.app',
        origin: 'https://gatesave.vercel.app',
        'x-gatesave-csrf': '1',
      },
    });
    expect(verifySameOriginCsrf(valid)).toBe(true);
  });
});
