import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import {
  buildKeyRing,
  createDbConnection,
  customerBudgets,
  decryptSecret,
  encryptSecret,
  generateVirtualKey,
  loopEvents,
  organizations,
  requestLogs,
  virtualKeys,
  type GateSaveDb,
} from '@gatesave/db';
import {
  calculateCostMicroUsd,
  parseEnv,
  proxyEnvSchema,
  type OpenAiStreamChunk,
  type ProxyEnv,
} from '@gatesave/shared';
import {
  AnthropicAdapter,
  createDefaultAdapters,
  GeminiAdapter,
  ProviderHttpError,
  type ProviderAdapter,
} from '../adapters/index.js';
import { createProxyApp } from '../app.js';
import { getCurrentUtcMonth } from '../services/budgets.js';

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
      ENCRYPTION_KEY_VERSION: '2',
      ENCRYPTION_PREVIOUS_KEYS:
        '1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      ENABLE_SEMANTIC_CACHE: 'false',
      SHADOW_CONCURRENCY: '2',
    },
    'proxy-test',
  );
}

async function setupInMemoryDb() {
  const conn = createDbConnection({ url: ':memory:' });
  await migrate(conn.db, { migrationsFolder: MIGRATIONS_DIR });
  return conn;
}

async function seedOrgAndKey(
  db: GateSaveDb,
  overrides?: Partial<typeof organizations.$inferInsert>,
) {
  const now = new Date();
  const orgId = overrides?.id ?? 'org_test_1';
  await db.insert(organizations).values({
    id: orgId,
    name: 'Test Startup',
    slug: overrides?.slug ?? `slug_${orgId}`,
    isDemo: overrides?.isDemo ?? false,
    storeBodies: overrides?.storeBodies ?? false,
    loopMaxRepeats: overrides?.loopMaxRepeats ?? 5,
    loopWindowSeconds: overrides?.loopWindowSeconds ?? 60,
    loopSessionCapMicroUsd: overrides?.loopSessionCapMicroUsd ?? 250_000,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  });

  const vk = generateVirtualKey();
  await db.insert(virtualKeys).values({
    id: `vk_${orgId}`,
    orgId,
    name: 'Default Key',
    keyPrefix: vk.keyPrefix,
    keyHash: vk.keyHash,
    rateLimitRpm: 120,
    isActive: true,
    createdAt: now,
  });

  return { orgId, rawKey: vk.rawKey };
}

describe('GateSave Proxy Core (Phase 2)', () => {
  let db: GateSaveDb;
  let closeDb: () => void;

  beforeEach(async () => {
    const conn = await setupInMemoryDb();
    db = conn.db;
    closeDb = () => conn.client.close();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    closeDb();
  });

  it('encrypts and decrypts provider keys with AES-256-GCM key rotation', () => {
    const oldRing = buildKeyRing(
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      1,
    );
    const envelopeV1 = encryptSecret('sk-test-secret-1234', oldRing);
    expect(envelopeV1.startsWith('v1:1:')).toBe(true);

    const rotatedRing = buildKeyRing(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      2,
      '1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    );
    expect(decryptSecret(envelopeV1, rotatedRing)).toBe('sk-test-secret-1234');
  });

  it('authenticates virtual key, executes Mock Provider JSON & SSE, and never stores bodies by default', async () => {
    const { orgId, rawKey } = await seedOrgAndKey(db);
    const { app, telemetry } = createProxyApp(makeTestEnv(), { db });

    // Unauthenticated rejected
    const unauth = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'mock-pro', messages: [{ role: 'user', content: 'hi' }] }),
    });
    expect(unauth.status).toBe(401);

    // JSON completion
    const res = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rawKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'mock-pro',
        messages: [{ role: 'user', content: 'Explain micro-dollar billing' }],
        gatesave: { mock_latency_ms: 0 },
      }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      model: string;
      usage: { prompt_tokens: number; completion_tokens: number };
      choices: Array<{ message: { content: string } }>;
    };
    expect(json.model).toBe('mock-pro');
    expect(json.choices[0]?.message.content).toContain('mock-pro');

    // SSE completion
    const sseRes = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rawKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'mock-mini',
        stream: true,
        messages: [{ role: 'user', content: 'Stream this response' }],
        gatesave: { mock_latency_ms: 0 },
      }),
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    const sseText = await sseRes.text();
    expect(sseText).toContain('data: [DONE]');

    await telemetry.flush();
    const logs = await db.select().from(requestLogs).where(eq(requestLogs.orgId, orgId));
    expect(logs.length).toBe(2);
    for (const log of logs) {
      expect(log.promptBody).toBeNull();
      expect(log.responseBody).toBeNull();
      expect(Number.isInteger(log.costMicroUsd)).toBe(true);
    }
  });

  it('performs exact cache hit in <20ms with $0 cost and tenant isolation', async () => {
    const { rawKey: keyA } = await seedOrgAndKey(db, { id: 'org_a', slug: 'org-a' });
    const { rawKey: keyB } = await seedOrgAndKey(db, { id: 'org_b', slug: 'org-b' });
    const { app, telemetry } = createProxyApp(makeTestEnv(), { db });

    const payload = {
      model: 'mock-pro',
      temperature: 0,
      messages: [{ role: 'user', content: 'Deterministic cache prompt' }],
      gatesave: { mock_latency_ms: 25 },
    };

    const miss = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${keyA}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(miss.status).toBe(200);
    expect(miss.headers.get('x-gatesave-cache')).toBe('MISS');

    const hitStart = Date.now();
    const hit = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${keyA}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const hitElapsed = Date.now() - hitStart;
    expect(hit.status).toBe(200);
    expect(hit.headers.get('x-gatesave-cache')).toBe('HIT');
    expect(hitElapsed).toBeLessThan(20);

    // Tenant B must NOT hit Tenant A's cache
    const tenantBMiss = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${keyB}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(tenantBMiss.headers.get('x-gatesave-cache')).toBe('MISS');

    await telemetry.flush();
    const orgALogs = await db.select().from(requestLogs).where(eq(requestLogs.orgId, 'org_a'));
    const cacheLog = orgALogs.find((l) => l.cacheHit);
    expect(cacheLog).toBeDefined();
    expect(cacheLog?.costMicroUsd).toBe(0);
    expect(cacheLog?.savedMicroUsd).toBeGreaterThan(0);
    expect(cacheLog?.status).toBe('cache_hit');
  });

  it('auto-downgrades when customer exceeds soft monthly cap and blocks at hard cap', async () => {
    const { orgId, rawKey } = await seedOrgAndKey(db);
    const now = new Date();
    const month = getCurrentUtcMonth(now);

    // mock-pro pre-flight with max_tokens=512 is >= 7,680 micro-USD
    // Set monthlyLimit = 5,000 micro-USD, hardLimit = 10,000 micro-USD
    // mock-mini pre-flight with max_tokens=512 is ~308 micro-USD -> allowed!
    await db.insert(customerBudgets).values({
      id: 'bud_1',
      orgId,
      customerId: 'cust_acme',
      monthlyLimitMicroUsd: 5_000,
      hardLimitMicroUsd: 10_000,
      currentMonthSpendMicroUsd: 0,
      budgetMonth: month,
      downgradedCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    const { app, telemetry } = createProxyApp(makeTestEnv(), { db });

    const downgradedRes = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rawKey}`,
        'content-type': 'application/json',
        'x-customer-id': 'cust_acme',
      },
      body: JSON.stringify({
        model: 'mock-pro',
        max_tokens: 512,
        messages: [{ role: 'user', content: 'Summarize quarterly metrics' }],
        gatesave: { mock_latency_ms: 0 },
      }),
    });

    expect(downgradedRes.status).toBe(200);
    expect(downgradedRes.headers.get('x-gatesave-downgraded')).toBe('true');
    expect(downgradedRes.headers.get('x-gatesave-original-model')).toBe('mock-pro');
    const downgradedJson = (await downgradedRes.json()) as { model: string };
    expect(downgradedJson.model).toBe('mock-mini');

    // Push customer spend past hardLimitMicroUsd -> must return 402
    await telemetry.flush();
    await db
      .update(customerBudgets)
      .set({ currentMonthSpendMicroUsd: 10_000 })
      .where(eq(customerBudgets.id, 'bud_1'));

    const blockedRes = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rawKey}`,
        'content-type': 'application/json',
        'x-customer-id': 'cust_acme',
      },
      body: JSON.stringify({
        model: 'mock-pro',
        max_tokens: 512,
        messages: [{ role: 'user', content: 'Another expensive call' }],
      }),
    });
    expect(blockedRes.status).toBe(402);
    const blockedJson = (await blockedRes.json()) as { error: { code: string } };
    expect(blockedJson.error.code).toBe('hard_cap_exceeded');
  });

  it('halts agent loops after >5 near-identical requests or session spend cap', async () => {
    const { orgId, rawKey } = await seedOrgAndKey(db, {
      loopMaxRepeats: 5,
      loopWindowSeconds: 60,
      loopSessionCapMicroUsd: 500, // $0.0005
    });

    const { app, telemetry } = createProxyApp(makeTestEnv(), { db });

    // Session 1: repeat threshold (>5 identical/near-identical requests)
    for (let i = 1; i <= 5; i += 1) {
      const res = await app.request('/v1/chat/completions', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${rawKey}`,
          'content-type': 'application/json',
          'x-session-id': 'sess_repeat',
        },
        body: JSON.stringify({
          model: 'mock-mini',
          messages: [{ role: 'user', content: i % 2 === 0 ? 'Retry   tool  call' : 'Retry tool call' }],
          gatesave: { mock_latency_ms: 0 },
        }),
      });
      expect(res.status).toBe(200);
    }

    const haltedRepeat = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rawKey}`,
        'content-type': 'application/json',
        'x-session-id': 'sess_repeat',
      },
      body: JSON.stringify({
        model: 'mock-mini',
        messages: [{ role: 'user', content: 'Retry tool call' }],
      }),
    });
    expect(haltedRepeat.status).toBe(429);
    const repeatJson = (await haltedRepeat.json()) as { error: { code: string } };
    expect(repeatJson.error.code).toBe('repeat_threshold');

    // Session 2: session spend cap
    const firstExpensive = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rawKey}`,
        'content-type': 'application/json',
        'x-session-id': 'sess_spend',
      },
      body: JSON.stringify({
        model: 'mock-pro',
        messages: [{ role: 'user', content: 'Expensive step 1 '.repeat(40) }],
        gatesave: { mock_latency_ms: 0 },
      }),
    });
    expect(firstExpensive.status).toBe(200);

    const secondHalted = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rawKey}`,
        'content-type': 'application/json',
        'x-session-id': 'sess_spend',
      },
      body: JSON.stringify({
        model: 'mock-pro',
        messages: [{ role: 'user', content: 'Different prompt step 2' }],
      }),
    });
    expect(secondHalted.status).toBe(429);
    const spendJson = (await secondHalted.json()) as { error: { code: string } };
    expect(spendJson.error.code).toBe('session_spend_cap');

    await telemetry.flush();
    const events = await db.select().from(loopEvents).where(eq(loopEvents.orgId, orgId));
    expect(events.length).toBe(2);
  });

  it('fails over before first byte on 503/429 and does NOT fail over after first stream byte', async () => {
    const { rawKey } = await seedOrgAndKey(db);

    // 1. Failover before first byte on JSON and SSE via MockAdapter flag
    const { app, telemetry } = createProxyApp(makeTestEnv(), { db });
    const jsonFailover = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${rawKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'mock-pro',
        messages: [{ role: 'user', content: 'Trigger primary failure' }],
        gatesave: { mock_failover_test: true, mock_latency_ms: 0 },
      }),
    });
    expect(jsonFailover.status).toBe(200);
    expect(jsonFailover.headers.get('x-gatesave-failover')).toBe('true');
    const jsonBody = (await jsonFailover.json()) as { model: string };
    expect(jsonBody.model).toBe('mock-standard');

    const sseFailover = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${rawKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'mock-pro',
        stream: true,
        messages: [{ role: 'user', content: 'Trigger stream failover before byte 1' }],
        gatesave: { mock_failover_test: true, mock_latency_ms: 0 },
      }),
    });
    expect(sseFailover.status).toBe(200);
    expect(sseFailover.headers.get('x-gatesave-failover')).toBe('true');
    const sseFailoverBody = await sseFailover.text();
    expect(sseFailoverBody).toContain('mock-standard');
    expect(sseFailoverBody).toContain('data: [DONE]');

    // 2. Mid-stream error AFTER first byte MUST NOT failover and MUST emit error event + [DONE]
    // Also tests stream fallback usage estimation when usage is omitted!
    const adapters = createDefaultAdapters();
    let backupCalled = false;
    const midStreamFailMock: ProviderAdapter = {
      provider: 'mock',
      complete: adapters.mock.complete.bind(adapters.mock),
      async stream(opts) {
        if (opts.attemptIndex && opts.attemptIndex > 0) {
          backupCalled = true;
          return adapters.mock.stream(opts);
        }
        const firstChunk: OpenAiStreamChunk = {
          id: 'chunk_1',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: opts.model,
          choices: [{ index: 0, delta: { role: 'assistant', content: 'Partial ' }, finish_reason: null }],
        };
        async function* failingRest(): AsyncGenerator<OpenAiStreamChunk> {
          yield {
            id: 'chunk_1',
            object: 'chat.completion.chunk',
            created: 1700000000,
            model: opts.model,
            choices: [{ index: 0, delta: { content: 'output' }, finish_reason: null }],
          };
          throw new ProviderHttpError('mock', 500, 'Mid-stream socket reset');
        }
        return { firstChunk, stream: failingRest() };
      },
    };

    const { app: appMid, telemetry: telMid } = createProxyApp(makeTestEnv(), {
      db,
      adapters: { ...adapters, mock: midStreamFailMock },
    });

    const midRes = await appMid.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${rawKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'mock-pro',
        stream: true,
        messages: [{ role: 'user', content: 'Stream and crash mid-way' }],
      }),
    });
    expect(midRes.status).toBe(200);
    expect(midRes.headers.get('x-gatesave-failover')).toBeNull();
    const midText = await midRes.text();
    expect(backupCalled).toBe(false);
    expect(midText).toContain('upstream_stream_error');
    expect(midText).toContain('Mid-stream socket reset');
    expect(midText).toContain('data: [DONE]');

    await telemetry.flush();
    await telMid.flush();

    const logs = await db.select().from(requestLogs);
    const midErrLog = logs.find((l) => l.errorMessage === 'Mid-stream socket reset');
    expect(midErrLog).toBeDefined();
    expect(midErrLog?.costEstimated).toBe(true);
    expect(midErrLog?.costMicroUsd).toBe(
      calculateCostMicroUsd('mock-pro', midErrLog!.promptTokens, midErrLog!.completionTokens),
    );
  });

  it('translates OpenAI payloads cleanly in Anthropic and Gemini adapters', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Anthropic translation test
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'msg_123',
          model: 'claude-sonnet-4-5',
          content: [{ type: 'text', text: 'Hello from Claude' }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 12, output_tokens: 4 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const anthropic = new AnthropicAdapter();
    const claudeRes = await anthropic.complete({
      apiKey: 'sk-ant-test',
      model: 'claude-sonnet-4-5',
      request: {
        model: 'claude-sonnet-4-5',
        stream: false,
        messages: [
          { role: 'system', content: 'Be terse.' },
          { role: 'user', content: 'Hi' },
        ],
      },
    });
    expect(claudeRes.choices[0]?.message.content).toBe('Hello from Claude');
    expect(claudeRes.usage.total_tokens).toBe(16);

    // Gemini translation test
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Hello from Gemini' }] },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 5,
            totalTokenCount: 15,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const gemini = new GeminiAdapter();
    const gemRes = await gemini.complete({
      apiKey: 'AIzaTest',
      model: 'gemini-2.5-flash',
      request: {
        model: 'gemini-2.5-flash',
        stream: false,
        messages: [{ role: 'user', content: 'Hi' }],
      },
    });
    expect(gemRes.choices[0]?.message.content).toBe('Hello from Gemini');
    expect(gemRes.usage.total_tokens).toBe(15);
  });

  it('prevents demo organizations from calling non-mock providers', async () => {
    const { rawKey } = await seedOrgAndKey(db, {
      id: 'org_demo',
      slug: 'demo',
      isDemo: true,
    });
    const { app } = createProxyApp(makeTestEnv(), { db });

    const res = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${rawKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'Try real OpenAI in demo' }],
      }),
    });
    expect(res.status).toBe(403);
  });

  it('reports DB health on GET /health and enforces ALLOWED_ORIGIN CORS on /v1/*', async () => {
    const env = {
      ...makeTestEnv(),
      ALLOWED_ORIGIN: 'https://gatesave.vercel.app,http://localhost:3000',
    };
    const { app } = createProxyApp(env, { db });

    const healthRes = await app.request('/health');
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { status: string; db: string };
    expect(healthJson).toEqual({
      status: 'ok',
      service: 'gatesave-proxy',
      db: 'connected',
    });

    const allowedCors = await app.request('/v1/chat/completions', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://gatesave.vercel.app',
        'access-control-request-method': 'POST',
      },
    });
    expect(allowedCors.headers.get('access-control-allow-origin')).toBe(
      'https://gatesave.vercel.app',
    );

    const blockedCors = await app.request('/v1/chat/completions', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://evil.example.com',
        'access-control-request-method': 'POST',
      },
    });
    expect(blockedCors.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('purges org-scoped cache entries via authenticated internal endpoint', async () => {
    const { rawKey: keyA } = await seedOrgAndKey(db, { id: 'org_purge_a', slug: 'purge-a' });
    const { rawKey: keyB } = await seedOrgAndKey(db, { id: 'org_purge_b', slug: 'purge-b' });
    const env = makeTestEnv();
    const { app } = createProxyApp(env, { db });

    const payload = {
      model: 'mock-mini',
      temperature: 0,
      messages: [{ role: 'user', content: 'Cache before purge' }],
      gatesave: { mock_latency_ms: 0 },
    };

    await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${keyA}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${keyB}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const unauthPurge = await app.request('/v1/internal/org-cache-purge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orgId: 'org_purge_a' }),
    });
    expect(unauthPurge.status).toBe(401);

    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto
      .createHmac('sha256', env.ENCRYPTION_KEY)
      .update(`purge:org_purge_a:${ts}`)
      .digest('hex');
    const authPurge = await app.request('/v1/internal/org-cache-purge', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-gatesave-internal-auth': sig,
      },
      body: JSON.stringify({ orgId: 'org_purge_a', timestamp: ts }),
    });
    expect(authPurge.status).toBe(200);
    const purgeJson = (await authPurge.json()) as { ok: boolean; purgedCacheEntries: number };
    expect(purgeJson.purgedCacheEntries).toBe(1);

    // Org A must now MISS, while Org B still HITs
    const afterA = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${keyA}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(afterA.headers.get('x-gatesave-cache')).toBe('MISS');

    const afterB = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${keyB}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(afterB.headers.get('x-gatesave-cache')).toBe('HIT');
  });

  it('halts agent loops even when tool_call_id rotates on every retry turn', async () => {
    const { rawKey } = await seedOrgAndKey(db, {
      id: 'org_loop_tool_id',
      slug: 'loop-tool-id',
      loopMaxRepeats: 5,
    });
    const { app } = createProxyApp(makeTestEnv(), { db });

    for (let i = 1; i <= 5; i += 1) {
      const res = await app.request('/v1/chat/completions', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${rawKey}`,
          'content-type': 'application/json',
          'x-session-id': 'sess_rotating_ids',
        },
        body: JSON.stringify({
          model: 'mock-mini',
          messages: [
            { role: 'user', content: 'Fetch weather' },
            { role: 'tool', tool_call_id: `call_${i}`, content: '{"error":"timeout"}' },
          ],
          gatesave: { mock_latency_ms: 0 },
        }),
      });
      expect(res.status).toBe(200);
    }

    const halted = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rawKey}`,
        'content-type': 'application/json',
        'x-session-id': 'sess_rotating_ids',
      },
      body: JSON.stringify({
        model: 'mock-mini',
        messages: [
          { role: 'user', content: 'Fetch weather' },
          { role: 'tool', tool_call_id: 'call_6', content: '{"error":"timeout"}' },
        ],
      }),
    });
    expect(halted.status).toBe(429);
  });

  it('prevents concurrent requests from bypassing customer hard budget cap via atomic reservation', async () => {
    const { orgId, rawKey } = await seedOrgAndKey(db, {
      id: 'org_race',
      slug: 'org-race',
    });
    const now = new Date();
    const month = getCurrentUtcMonth(now);

    // Budget allows only ~1 mock-mini call (~200 micro-USD), hard cap 500 micro-USD
    await db.insert(customerBudgets).values({
      id: 'bud_race',
      orgId,
      customerId: 'cust_race',
      monthlyLimitMicroUsd: 350,
      hardLimitMicroUsd: 500,
      currentMonthSpendMicroUsd: 0,
      budgetMonth: month,
      downgradedCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    const { app } = createProxyApp(makeTestEnv(), { db });
    const reqInit = () => ({
      method: 'POST',
      headers: {
        authorization: `Bearer ${rawKey}`,
        'content-type': 'application/json',
        'x-customer-id': 'cust_race',
      },
      body: JSON.stringify({
        model: 'mock-mini',
        max_tokens: 512, // est cost ~308 micro-USD -> only 1 call fits under 500 hard cap
        messages: [{ role: 'user', content: 'Concurrent budget test' }],
        gatesave: { mock_latency_ms: 10 },
      }),
    });

    const [r1, r2, r3] = await Promise.all([
      app.request('/v1/chat/completions', reqInit()),
      app.request('/v1/chat/completions', reqInit()),
      app.request('/v1/chat/completions', reqInit()),
    ]);

    const statuses = [r1.status, r2.status, r3.status].sort();
    expect(statuses).toEqual([200, 402, 402]);
  });
});
