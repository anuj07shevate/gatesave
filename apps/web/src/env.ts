import { loadRootEnv } from '@gatesave/db';
import { parseEnv, webEnvSchema, type WebEnv } from '@gatesave/shared';

let cachedEnv: WebEnv | null = null;

export function getWebEnv(): WebEnv {
  if (!cachedEnv) {
    loadRootEnv();
    cachedEnv = parseEnv(webEnvSchema, process.env, 'web');
  }
  return cachedEnv;
}
