import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import {
  DEFAULT_DEMO_VIRTUAL_KEY,
  DEMO_ORG_ID,
  DEMO_USER_EMAIL,
  DEMO_USER_ID,
  getDb,
  organizations,
  seedDemoOrg,
} from '@gatesave/db';
import { checkAuthRateLimit, getRequestIp } from '@/lib/authz';
import { verifyOptionalSameOrigin } from '@/lib/csrf';
import { setPlaygroundKeyCookie, setSessionCookie } from '@/lib/session';

let lastSeedAtMs = 0;
let inflightSeed: Promise<{ orgId: string; userId: string; demoVirtualKey: string }> | null = null;
const RESEED_COOLDOWN_MS = 30_000;

export async function POST(req: Request) {
  if (!verifyOptionalSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  }

  const ip = getRequestIp(req);
  if (!checkAuthRateLimit(`demo:${ip}`, 15)) {
    return NextResponse.json(
      { error: 'Demo login rate limit exceeded. Please wait a moment.' },
      { status: 429 },
    );
  }

  const { db } = getDb();
  const demoVirtualKey = process.env.DEMO_VIRTUAL_KEY?.trim() || DEFAULT_DEMO_VIRTUAL_KEY;
  const nowMs = Date.now();

  const existing = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, DEMO_ORG_ID))
    .limit(1);

  if (!existing[0] || nowMs - lastSeedAtMs > RESEED_COOLDOWN_MS) {
    if (!inflightSeed) {
      inflightSeed = seedDemoOrg(db)
        .then((res) => {
          lastSeedAtMs = Date.now();
          return res;
        })
        .finally(() => {
          inflightSeed = null;
        });
    }
    await inflightSeed;
  }

  await setSessionCookie({
    userId: DEMO_USER_ID,
    orgId: DEMO_ORG_ID,
    email: DEMO_USER_EMAIL,
    role: 'demo',
  });
  await setPlaygroundKeyCookie(demoVirtualKey);

  return NextResponse.json({
    ok: true,
    orgId: DEMO_ORG_ID,
    email: DEMO_USER_EMAIL,
  });
}
