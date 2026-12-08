import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb, users, verifyPasswordAsync } from '@gatesave/db';
import { loginSchema } from '@gatesave/shared';
import { checkAuthRateLimit, getRequestIp } from '@/lib/authz';
import { verifyOptionalSameOrigin } from '@/lib/csrf';
import { setSessionCookie } from '@/lib/session';

// Precomputed dummy scrypt hash so unknown emails execute constant-time work
const DUMMY_SCRYPT_HASH =
  'scrypt$0123456789abcdef0123456789abcdef$' + '0'.repeat(128);

export async function POST(req: Request) {
  if (!verifyOptionalSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const ip = getRequestIp(req);
  if (!checkAuthRateLimit(`login:${ip}`, 15)) {
    return NextResponse.json(
      { error: 'Too many login attempts. Please wait a minute and try again.' },
      { status: 429 },
    );
  }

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
  const valid = await verifyPasswordAsync(
    parsed.data.password,
    user ? user.passwordHash : DUMMY_SCRYPT_HASH,
  );
  if (!user || !valid) {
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
