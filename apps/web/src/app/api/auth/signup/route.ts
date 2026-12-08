import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import {
  generateVirtualKey,
  getDb,
  hashPasswordAsync,
  organizations,
  users,
  virtualKeys,
} from '@gatesave/db';
import { signupSchema } from '@gatesave/shared';
import { checkAuthRateLimit, getRequestIp } from '@/lib/authz';
import { verifyOptionalSameOrigin } from '@/lib/csrf';
import { setPlaygroundKeyCookie, setSessionCookie } from '@/lib/session';

export async function POST(req: Request) {
  if (!verifyOptionalSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const ip = getRequestIp(req);
  if (!checkAuthRateLimit(`signup:${ip}`, 10)) {
    return NextResponse.json(
      { error: 'Too many signup requests. Please wait a minute.' },
      { status: 429 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  const email = parsed.data.email.toLowerCase();
  const { db } = getDb();

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing[0]) {
    return NextResponse.json({ error: 'An account with this email already exists' }, { status: 409 });
  }

  const now = new Date();
  const orgId = `org_${crypto.randomBytes(8).toString('hex')}`;
  const userId = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const slugBase = parsed.data.orgName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const slug = `${slugBase || 'workspace'}-${crypto.randomBytes(3).toString('hex')}`;

  const vk = generateVirtualKey();
  const passwordHash = await hashPasswordAsync(parsed.data.password);

  try {
    await db.transaction(async (tx) => {
      await tx.insert(organizations).values({
        id: orgId,
        name: parsed.data.orgName,
        slug,
        isDemo: false,
        storeBodies: false,
        loopMaxRepeats: 5,
        loopWindowSeconds: 60,
        loopSessionCapMicroUsd: 250_000,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(users).values({
        id: userId,
        orgId,
        email,
        name: parsed.data.name,
        passwordHash,
        role: 'owner',
        createdAt: now,
      });

      await tx.insert(virtualKeys).values({
        id: `vk_${crypto.randomBytes(8).toString('hex')}`,
        orgId,
        name: 'Default Key',
        keyPrefix: vk.keyPrefix,
        keyHash: vk.keyHash,
        rateLimitRpm: 60,
        isActive: true,
        createdAt: now,
      });
    });
  } catch {
    return NextResponse.json({ error: 'An account with this email already exists' }, { status: 409 });
  }

  await setSessionCookie({ userId, orgId, email, role: 'owner' });
  await setPlaygroundKeyCookie(vk.rawKey);

  return NextResponse.json(
    {
      user: { id: userId, email, name: parsed.data.name, orgId, role: 'owner' },
      initialVirtualKey: vk.rawKey,
    },
    { status: 201 },
  );
}
