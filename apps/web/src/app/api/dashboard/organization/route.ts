import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@gatesave/db';
import { getWebEnv } from '@/env';
import { verifySameOriginCsrf } from '@/lib/csrf';
import { deleteOrganizationHard } from '@/lib/dashboard-data';
import { clearSessionCookies, getAuthSession } from '@/lib/session';

const deleteOrgSchema = z.object({
  confirmOrgName: z.string().min(1).max(160),
});

async function purgeProxyOrgCache(orgId: string): Promise<void> {
  const env = getWebEnv();
  const timestamp = Math.floor(Date.now() / 1000);
  const sig = crypto
    .createHmac('sha256', env.ENCRYPTION_KEY)
    .update(`purge:${orgId}:${timestamp}`)
    .digest('hex');

  try {
    await fetch(`${env.PROXY_URL}/v1/internal/org-cache-purge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gatesave-internal-auth': sig,
      },
      body: JSON.stringify({ orgId, timestamp }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Best-effort purge when proxy is unreachable
  }
}

export async function DELETE(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (session.org.isDemo) {
    return NextResponse.json({ error: 'Demo organization cannot be deleted.' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = deleteOrgSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  const { db } = getDb();
  // Take orgId strictly from session, never from client input
  const res = await deleteOrganizationHard(db, {
    orgId: session.org.id,
    actorRole: session.user.role,
    confirmOrgName: parsed.data.confirmOrgName,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }

  await clearSessionCookies();
  await purgeProxyOrgCache(res.orgId);

  // Log metadata only (never email, org name, keys, or prompts)
  console.info(
    JSON.stringify({
      event: 'organization_deleted',
      orgId: res.orgId,
      actorUserId: session.user.id,
      timestamp: new Date().toISOString(),
    }),
  );

  return NextResponse.json({ ok: true, redirectTo: '/?notice=org-deleted' });
}
