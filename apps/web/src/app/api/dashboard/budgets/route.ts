import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { customerBudgets, getDb } from '@gatesave/db';
import { upsertCustomerBudgetSchema } from '@gatesave/shared';
import { forbidDemoOrg, requireOwnerOrAdmin } from '@/lib/authz';
import { verifySameOriginCsrf } from '@/lib/csrf';
import { getCustomerBudgets, upsertCustomerBudget } from '@/lib/dashboard-data';
import { getAuthSession } from '@/lib/session';

export async function GET() {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { db } = getDb();
  const budgets = await getCustomerBudgets(db, session.org.id);
  return NextResponse.json({ budgets });
}

export async function POST(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const demoGuard = forbidDemoOrg(session, 'Modifying customer budgets');
  if (demoGuard) return demoGuard;

  const roleGuard = requireOwnerOrAdmin(session);
  if (roleGuard) return roleGuard;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = upsertCustomerBudgetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  const { db } = getDb();
  const id = await upsertCustomerBudget(db, session.org.id, parsed.data);
  return NextResponse.json({ ok: true, id }, { status: 201 });
}

export async function DELETE(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const demoGuard = forbidDemoOrg(session, 'Deleting customer budgets');
  if (demoGuard) return demoGuard;

  const roleGuard = requireOwnerOrAdmin(session);
  if (roleGuard) return roleGuard;

  const id = new URL(req.url).searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Missing budget id' }, { status: 400 });
  }

  const { db } = getDb();
  await db
    .delete(customerBudgets)
    .where(and(eq(customerBudgets.id, id), eq(customerBudgets.orgId, session.org.id)));
  return NextResponse.json({ ok: true });
}
