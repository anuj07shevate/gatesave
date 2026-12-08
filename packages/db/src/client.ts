import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { config as loadDotenv } from 'dotenv';
import * as schema from './schema.js';

function findRepoRoot(startDir: string): string {
  let current = path.resolve(startDir);
  for (let i = 0; i < 8; i += 1) {
    const pkgPath = path.join(current, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const raw = fs.readFileSync(pkgPath, 'utf8');
        const parsed = JSON.parse(raw) as { workspaces?: unknown };
        if (Array.isArray(parsed.workspaces)) {
          return current;
        }
      } catch {
        // Ignore invalid package.json during upward traversal
      }
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return startDir;
}

let envLoaded = false;
export function loadRootEnv(): void {
  if (envLoaded) return;
  envLoaded = true;
  const root = findRepoRoot(process.cwd());
  const envPath = path.join(root, '.env');
  if (fs.existsSync(envPath)) {
    loadDotenv({ path: envPath, quiet: true });
  }
}

export function resolveDatabaseUrl(rawUrl?: string): string {
  loadRootEnv();
  const url = (rawUrl || process.env.DATABASE_URL || 'file:./dev.db').trim();
  if (url === ':memory:' || url === 'file::memory:') {
    return url;
  }
  if (url.startsWith('file:')) {
    const filePart = url.slice('file:'.length);
    if (!path.isAbsolute(filePart)) {
      const root = findRepoRoot(process.cwd());
      const resolved = path.resolve(root, filePart);
      return pathToFileURL(resolved).href;
    }
  }
  return url;
}

export interface DbConnection {
  client: Client;
  db: LibSQLDatabase<typeof schema>;
}

let singleton: DbConnection | null = null;

export function createDbConnection(options?: {
  url?: string;
  authToken?: string;
}): DbConnection {
  loadRootEnv();
  const url = resolveDatabaseUrl(options?.url);
  const authToken = options?.authToken ?? process.env.DATABASE_AUTH_TOKEN;

  const client = createClient({
    url,
    authToken: authToken || undefined,
  });

  const db = drizzle(client, { schema });
  return { client, db };
}

export function getDb(): DbConnection {
  if (!singleton) {
    singleton = createDbConnection();
  }
  return singleton;
}

export type GateSaveDb = LibSQLDatabase<typeof schema>;
