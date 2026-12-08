import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { buildKeyRing, getDb, organizations, providerKeys } from '@gatesave/db';
import {
  createVirtualKeySchema,
  updateOrgSettingsSchema,
  upsertProviderKeySchema,
} from '@gatesave/shared';
import { z } from 'zod';
import { getWebEnv } from '@/env';
import { forbidDemoOrg, requireOwnerOrAdmin } from '@/lib/authz';
import { verifySameOriginCsrf } from '@/lib/csrf';
import {
  createOrgVirtualKey,
  getKeysAndSettings,
  revokeOrgVirtualKey,
  upsertOrgProviderKey,
} from '@/lib/dashboard-data';
import { getAuthSession, setPlaygroundKeyCookie } from '@/lib/session';

const postKeyUnionSchema = z.discriminatedUnion('kind', [
  createVirtualKeySchema.extend({ kind: z.literal('virtual_key') }),
  upsertProviderKeySchema.extend({ kind: z.literal('provider_key') }),
]);

export async function GET() {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const env = getWebEnv();
  const { db } = getDb();
  const data = await getKeysAndSettings(db, session.org.id);
  return NextResponse.json({
    ...data,
    proxyBaseUrl: `${env.PROXY_URL.replace(/\/+$/, '')}/v1`,
  });
}

export async function POST(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const demoGuard = forbidDemoOrg(session, 'Creating virtual or provider keys');
  if (demoGuard) return demoGuard;

  const roleGuard = requireOwnerOrAdmin(session);
  if (roleGuard) return roleGuard;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = postKeyUnionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  const { db } = getDb();

  if (parsed.data.kind === 'virtual_key') {
    const created = await createOrgVirtualKey(db, session.org.id, {
      name: parsed.data.name,
      rateLimitRpm: parsed.data.rateLimitRpm,
    });
    await setPlaygroundKeyCookie(created.rawKey);
    return NextResponse.json(created, { status: 201 });
  }

  const env = getWebEnv();
  const ring = buildKeyRing(
    env.ENCRYPTION_KEY,
    env.ENCRYPTION_KEY_VERSION,
    env.ENCRYPTION_PREVIOUS_KEYS,
  );
  const res = await upsertOrgProviderKey(
    db,
    session.org.id,
    {
      provider: parsed.data.provider,
      label: parsed.data.label,
      apiKey: parsed.data.apiKey,
    },
    ring,
  );
  if (!res.ok) {
    return NextResponse.json({ error: res.message }, { status: res.status });
  }
  return NextResponse.json({ ok: true, id: res.id }, { status: 201 });
}

export async function PATCH(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const demoGuard = forbidDemoOrg(session, 'Modifying organization privacy or guardrail settings');
  if (demoGuard) return demoGuard;

  const roleGuard = requireOwnerOrAdmin(session);
  if (roleGuard) return roleGuard;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = updateOrgSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  const { db } = getDb();
  const updates: Partial<typeof organizations.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (parsed.data.storeBodies !== undefined) updates.storeBodies = parsed.data.storeBodies;
  if (parsed.data.loopMaxRepeats !== undefined) {
    updates.loopMaxRepeats = parsed.data.loopMaxRepeats;
  }
  if (parsed.data.loopWindowSeconds !== undefined) {
    updates.loopWindowSeconds = parsed.data.loopWindowSeconds;
  }
  if (parsed.data.loopSessionCapMicroUsd !== undefined) {
    updates.loopSessionCapMicroUsd = parsed.data.loopSessionCapMicroUsd;
  }
  if (parsed.data.downgradeMap !== undefined) {
    updates.downgradeMapJson = JSON.stringify(parsed.data.downgradeMap);
  }

  await db.update(organizations).set(updates).where(eq(organizations.id, session.org.id));
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const demoGuard = forbidDemoOrg(session, 'Revoking or deleting keys');
  if (demoGuard) return demoGuard;

  const roleGuard = requireOwnerOrAdmin(session);
  if (roleGuard) return roleGuard;

  const url = new URL(req.url);
  const kind = url.searchParams.get('kind') ?? 'virtual_key';
  const id = url.searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Missing id query parameter' }, { status: 400 });
  }

  const { db } = getDb();
  if (kind === 'provider_key') {
    const del = await db
      .delete(providerKeys)
      .where(and(eq(providerKeys.id, id), eq(providerKeys.orgId, session.org.id)));
    if ((del.rowsAffected ?? 0) === 0) {
      return NextResponse.json({ error: 'Provider key not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  }

  const revoked = await revokeOrgVirtualKey(db, session.org.id, id);
  if (!revoked) {
    return NextResponse.json({ error: 'Virtual key not found' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
