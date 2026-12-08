import { and, eq } from 'drizzle-orm';
import {
  decryptSecret,
  hashVirtualKey,
  organizations,
  providerKeys,
  virtualKeys,
  type GateSaveDb,
  type KeyRing,
  type Organization,
  type VirtualKey,
} from '@gatesave/db';
import type { ProviderId } from '@gatesave/shared';

export interface AuthenticatedContext {
  virtualKey: VirtualKey;
  org: Organization;
}

export async function authenticateVirtualKey(
  db: GateSaveDb,
  authHeader: string | undefined,
): Promise<AuthenticatedContext | null> {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const rawToken = match?.[1]?.trim();
  if (!rawToken || !rawToken.startsWith('gs_live_')) {
    return null;
  }

  const keyHash = hashVirtualKey(rawToken);
  const rows = await db
    .select({
      virtualKey: virtualKeys,
      org: organizations,
    })
    .from(virtualKeys)
    .innerJoin(organizations, eq(virtualKeys.orgId, organizations.id))
    .where(and(eq(virtualKeys.keyHash, keyHash), eq(virtualKeys.isActive, true)))
    .limit(1);

  return rows[0] ?? null;
}

export async function resolveProviderApiKey(params: {
  db: GateSaveDb;
  org: Organization;
  provider: ProviderId;
  keyRing: KeyRing;
}): Promise<{ ok: true; apiKey: string } | { ok: false; status: number; message: string }> {
  const { db, org, provider, keyRing } = params;

  if (provider === 'mock') {
    return { ok: true, apiKey: 'mock-internal-key' };
  }

  if (org.isDemo) {
    return {
      ok: false,
      status: 403,
      message: 'Demo organization is restricted to the built-in Mock Provider.',
    };
  }

  const rows = await db
    .select()
    .from(providerKeys)
    .where(
      and(
        eq(providerKeys.orgId, org.id),
        eq(providerKeys.provider, provider),
        eq(providerKeys.isActive, true),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return {
      ok: false,
      status: 400,
      message: `No active API key configured for provider "${provider}". Add one in Settings -> Provider Keys.`,
    };
  }

  try {
    const apiKey = decryptSecret(row.encryptedKey, keyRing);
    return { ok: true, apiKey };
  } catch {
    return {
      ok: false,
      status: 500,
      message: `Failed to decrypt provider key for "${provider}". Check ENCRYPTION_KEY configuration.`,
    };
  }
}
