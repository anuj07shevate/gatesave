import { NextResponse } from 'next/server';
import type { AuthSession } from './session';

interface RateBucket {
  count: number;
  resetAt: number;
}

const authBuckets = new Map<string, RateBucket>();

export function getRequestIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return req.headers.get('x-real-ip')?.trim().slice(0, 64) || 'local';
}

export function checkAuthRateLimit(
  bucketKey: string,
  limitPerMinute: number,
): boolean {
  const now = Date.now();
  if (authBuckets.size > 5000) {
    authBuckets.clear();
  }
  const existing = authBuckets.get(bucketKey);
  if (!existing || now >= existing.resetAt) {
    authBuckets.set(bucketKey, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (existing.count >= limitPerMinute) {
    return false;
  }
  existing.count += 1;
  return true;
}

export function requireOwnerOrAdmin(session: AuthSession): NextResponse | null {
  if (session.user.role !== 'owner' && session.user.role !== 'admin') {
    return NextResponse.json(
      { error: 'Forbidden: owner or admin role required for this action.' },
      { status: 403 },
    );
  }
  return null;
}

export function forbidDemoOrg(session: AuthSession, actionLabel: string): NextResponse | null {
  if (session.org.isDemo) {
    return NextResponse.json(
      { error: `${actionLabel} is disabled in Demo Mode.` },
      { status: 403 },
    );
  }
  return null;
}
