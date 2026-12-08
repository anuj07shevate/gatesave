import { serve } from '@hono/node-server';
import { getProxyEnv } from './env.js';
import { createProxyApp } from './app.js';

const env = getProxyEnv();
const { app } = createProxyApp(env);

serve(
  {
    fetch: app.fetch,
    port: env.PROXY_PORT,
  },
  (info) => {
    console.log(`[gatesave-proxy] listening on http://localhost:${info.port}`);
  },
);
