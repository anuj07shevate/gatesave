import { NextResponse } from 'next/server';
import { getAuthSession } from '@/lib/session';

export async function GET() {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({
    user: session.user,
    org: {
      id: session.org.id,
      name: session.org.name,
      slug: session.org.slug,
      isDemo: session.org.isDemo,
      storeBodies: session.org.storeBodies,
      loopMaxRepeats: session.org.loopMaxRepeats,
      loopWindowSeconds: session.org.loopWindowSeconds,
      loopSessionCapMicroUsd: session.org.loopSessionCapMicroUsd,
    },
  });
}
