import { NextResponse } from 'next/server';
import { getDb } from '@gatesave/db';
import { applyRouteSwitchSchema } from '@gatesave/shared';
import { applyRouteSwitch } from '@/lib/dashboard-data';
import { getAuthSession } from '@/lib/session';

export async function POST(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = applyRouteSwitchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  const { db } = getDb();
  const res = await applyRouteSwitch(db, session.org.id, parsed.data);
  if (!res.ok) {
    return NextResponse.json({ error: res.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, ruleId: res.ruleId });
}
