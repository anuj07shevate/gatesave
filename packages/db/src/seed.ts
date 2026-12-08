import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, type GateSaveDb } from './client.js';

export const DEMO_ORG_ID = 'org_demo_gatesave';

/**
 * Deterministic, idempotent seed entrypoint.
 * Full 7-day realistic demo dataset is implemented in Phase 5.
 */
export async function seedDemoOrg(_db?: GateSaveDb): Promise<void> {
  // Placeholder verified in Phase 1; populated in Phase 5.
  const conn = _db ? { db: _db } : getDb();
  void conn;
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  seedDemoOrg()
    .then(() => {
      console.log('[db:seed] Seed helper ready (full 7-day seed added in Phase 5).');
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error('[db:seed] Failed:', err);
      process.exit(1);
    });
}
