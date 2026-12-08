import { NextResponse } from 'next/server';
import { getDb } from '@gatesave/db';
import { upsertCustomerBudgetSchema } from '@gatesave/shared';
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
