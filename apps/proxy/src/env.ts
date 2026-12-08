import { loadRootEnv } from '@gatesave/db';
import { parseEnv, proxyEnvSchema, type ProxyEnv } from '@gatesave/shared';

let cachedEnv: ProxyEnv | null = null;

export function getProxyEnv(): ProxyEnv {
  if (!cachedEnv) {
    loadRootEnv();
    cachedEnv = parseEnv(proxyEnvSchema, process.env, 'proxy');
  }
  return cachedEnv;
}
