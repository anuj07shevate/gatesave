import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb, users, verifyPassword } from '@gatesave/db';
import { loginSchema } from '@gatesave/shared';
import { setSessionCookie } from '@/lib/session';

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  const { db } = getDb();
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, parsed.data.email.toLowerCase()))
    .limit(1);

  const user = rows[0];
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
  }

  await setSessionCookie({
    userId: user.id,
    orgId: user.orgId,
    email: user.email,
    role: user.role,
  });

  return NextResponse.json({
    user: { id: user.id, email: user.email, name: user.name, orgId: user.orgId, role: user.role },
  });
}
