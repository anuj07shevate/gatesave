import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@gatesave/db';
import { verifySameOriginCsrf } from '@/lib/csrf';
import { revertRouteSwitch } from '@/lib/dashboard-data';
import { getAuthSession } from '@/lib/session';

const revertSchema = z.object({
  routeKey: z.string().min(1).max(80),
  primaryModel: z.string().min(1).max(80),
});

export async function POST(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (session.user.role === 'member') {
    return NextResponse.json(
      { error: 'Forbidden: owner, admin, or demo role required.' },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = revertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  const { db } = getDb();
  const ok = await revertRouteSwitch(db, session.org.id, parsed.data);
  if (!ok) {
    return NextResponse.json({ error: 'Matching routing rule not found' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
