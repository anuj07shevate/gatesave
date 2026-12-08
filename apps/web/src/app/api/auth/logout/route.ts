import { NextResponse } from 'next/server';
import { verifySameOriginCsrf } from '@/lib/csrf';
import { clearSessionCookies } from '@/lib/session';

export async function POST(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }
  await clearSessionCookies();
  return NextResponse.json({ ok: true });
}
