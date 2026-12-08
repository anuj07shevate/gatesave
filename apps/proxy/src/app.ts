import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { getDb } from '@gatesave/db';
import { sql } from 'drizzle-orm';
import type { ProxyEnv } from '@gatesave/shared';

export function createProxyApp(env: ProxyEnv): Hono {
  const app = new Hono();

  app.use(
    '/v1/*',
    cors({
      origin: env.ALLOWED_ORIGIN,
      allowMethods: ['POST', 'OPTIONS'],
      allowHeaders: [
        'Authorization',
        'Content-Type',
        'x-customer-id',
        'x-session-id',
        'x-gatesave-route',
      ],
      exposeHeaders: [
        'x-gatesave-downgraded',
        'x-gatesave-original-model',
        'x-gatesave-cache',
        'x-gatesave-request-id',
      ],
    }),
  );

  app.get('/health', async (c) => {
    try {
      const { db } = getDb();
      await db.run(sql`SELECT 1`);
      return c.json({ status: 'ok', service: 'gatesave-proxy', db: 'connected' });
    } catch (error) {
      return c.json(
        {
          status: 'degraded',
          service: 'gatesave-proxy',
          db: 'error',
          error: error instanceof Error ? error.message : 'Database check failed',
        },
        503,
      );
    }
  });

  app.post('/v1/chat/completions', (c) => {
    return c.json(
      {
        error: {
          message: 'Proxy completion pipeline is scheduled for Phase 2.',
          type: 'not_implemented',
        },
      },
      501,
    );
  });

  app.notFound((c) => {
    return c.json(
      {
        error: {
          message: 'Not found. Proxy only serves /v1/* and /health.',
          type: 'not_found',
        },
      },
      404,
    );
  });

  return app;
}
