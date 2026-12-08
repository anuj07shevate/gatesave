import { NextResponse } from 'next/server';
import { DEMO_USER_EMAIL, getDb, seedDemoOrg } from '@gatesave/db';
import { setPlaygroundKeyCookie, setSessionCookie } from '@/lib/session';

export async function POST() {
  const { db } = getDb();
  const seeded = await seedDemoOrg(db);

  await setSessionCookie({
    userId: seeded.userId,
    orgId: seeded.orgId,
    email: DEMO_USER_EMAIL,
    role: 'demo',
  });
  await setPlaygroundKeyCookie(seeded.demoVirtualKey);

  return NextResponse.json({
    ok: true,
    orgId: seeded.orgId,
    email: DEMO_USER_EMAIL,
  });
}
