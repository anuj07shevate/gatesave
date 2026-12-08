import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { createDbConnection } from './client.js';

export async function runMigrations(options?: { url?: string; authToken?: string }): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const migrationsFolder = path.resolve(__dirname, '../drizzle');
  const { client, db } = createDbConnection(options);
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    client.close();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  runMigrations()
    .then(() => {
      console.log('[db:migrate] Migrations applied successfully.');
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error('[db:migrate] Failed:', err);
      process.exit(1);
    });
}
