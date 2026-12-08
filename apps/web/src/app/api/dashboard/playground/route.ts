import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@gatesave/db';
import { getWebEnv } from '@/env';
import { verifySameOriginCsrf } from '@/lib/csrf';
import { createOrgVirtualKey, upsertCustomerBudget } from '@/lib/dashboard-data';
import {
  getAuthSession,
  getPlaygroundKeyCookie,
  setPlaygroundKeyCookie,
} from '@/lib/session';

const playgroundRequestSchema = z.object({
  model: z.string().min(1).max(128).default('mock-pro'),
  prompt: z.string().min(1).max(4000),
  temperature: z.number().min(0).max(2).default(0),
  customerId: z.string().max(128).optional(),
  sessionId: z.string().max(128).optional(),
  routeKey: z.string().max(80).optional(),
  simulateFailover: z.boolean().default(false),
  simulateBudgetCap: z.boolean().default(false),
});

// Strict in-memory rate limit for demo playground calls (25 req / 60s per org+user)
const demoRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkDemoPlaygroundLimit(key: string): boolean {
  const now = Date.now();
  if (demoRateBuckets.size > 5000) demoRateBuckets.clear();
  const existing = demoRateBuckets.get(key);
  if (!existing || now >= existing.resetAt) {
    demoRateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (existing.count >= 25) return false;
  existing.count += 1;
  return true;
}

export async function POST(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = playgroundRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  if (session.org.isDemo && !checkDemoPlaygroundLimit(`${session.org.id}:${session.user.id}`)) {
    return NextResponse.json(
      { error: 'Demo playground rate limit reached (25 requests/minute). Please wait a moment.' },
      { status: 429 },
    );
  }

  const env = getWebEnv();
  const { db } = getDb();

  let virtualKey = session.org.isDemo ? env.DEMO_VIRTUAL_KEY ?? null : await getPlaygroundKeyCookie();

  if (!virtualKey) {
    const created = await createOrgVirtualKey(db, session.org.id, {
      name: 'Playground Server Key',
      rateLimitRpm: 60,
    });
    virtualKey = created.rawKey;
    await setPlaygroundKeyCookie(virtualKey);
  }

  const model =
    session.org.isDemo && !parsed.data.model.startsWith('mock-')
      ? 'mock-pro'
      : parsed.data.model;

  // Use dedicated isolated customer ID for Budget-Cap simulation so real/demo customers are never clobbered
  let effectiveCustomerId = parsed.data.customerId?.trim();
  if (parsed.data.simulateBudgetCap) {
    effectiveCustomerId = 'cust_playground_cap';
    await upsertCustomerBudget(db, session.org.id, {
      customerId: effectiveCustomerId,
      monthlyLimitMicroUsd: 1_000, // $0.001 soft cap -> triggers downgrade on mock-pro / mock-standard
      hardLimitMicroUsd: 2_000_000,
      downgradeModel: 'mock-mini',
    });
  }

  const effectiveRouteKey = parsed.data.routeKey?.trim() || 'playground';

  const headers: Record<string, string> = {
    Authorization: `Bearer ${virtualKey}`,
    'Content-Type': 'application/json',
  };
  if (effectiveCustomerId) {
    headers['x-customer-id'] = effectiveCustomerId;
  }
  if (parsed.data.sessionId?.trim()) {
    headers['x-session-id'] = parsed.data.sessionId.trim();
  }
  headers['x-gatesave-route'] = effectiveRouteKey;

  const proxyPayload = {
    model,
    temperature: parsed.data.temperature,
    max_tokens: 256,
    messages: [{ role: 'user', content: parsed.data.prompt }],
    gatesave: {
      cache: parsed.data.temperature === 0,
      route_key: effectiveRouteKey,
      mock_latency_ms: 20,
      mock_failover_test: parsed.data.simulateFailover,
    },
  };

  try {
    const startedAt = Date.now();
    const proxyRes = await fetch(`${env.PROXY_URL}/v1/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(proxyPayload),
    });
    const elapsedMs = Date.now() - startedAt;
    const responseJson = (await proxyRes.json().catch(() => ({}))) as Record<string, unknown>;

    return NextResponse.json(
      {
        statusCode: proxyRes.status,
        latencyMs: elapsedMs,
        headers: {
          cache: proxyRes.headers.get('x-gatesave-cache'),
          downgraded: proxyRes.headers.get('x-gatesave-downgraded'),
          originalModel: proxyRes.headers.get('x-gatesave-original-model'),
          failover: proxyRes.headers.get('x-gatesave-failover'),
          requestId: proxyRes.headers.get('x-gatesave-request-id'),
        },
        body: responseJson,
      },
      { status: 200 },
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Failed to reach proxy at ${env.PROXY_URL}: ${err.message}`
            : 'Failed to reach proxy',
      },
      { status: 502 },
    );
  }
}
