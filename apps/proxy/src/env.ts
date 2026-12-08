import { loadRootEnv } from '@gatesave/db';
import { parseEnv, proxyEnvSchema, type ProxyEnv } from '@gatesave/shared';

let cachedEnv: ProxyEnv | null = null;

export function getProxyEnv(): ProxyEnv {
  if (!cachedEnv) {
    loadRootEnv();
    const merged = {
      ...process.env,
      PROXY_PORT: process.env.PROXY_PORT || process.env.PORT || '4000',
    };
    cachedEnv = parseEnv(proxyEnvSchema, merged, 'proxy');
  }
  return cachedEnv;
}
