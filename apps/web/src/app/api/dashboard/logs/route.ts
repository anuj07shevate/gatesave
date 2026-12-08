import { NextResponse } from 'next/server';
import { getDb } from '@gatesave/db';
import type { RequestStatus } from '@gatesave/shared';
import { getOrgLogs } from '@/lib/dashboard-data';
import { getAuthSession } from '@/lib/session';

const VALID_STATUSES = new Set<string>([
  'all',
  'ok',
  'cache_hit',
  'downgraded',
  'failover',
  'loop_halted',
  'budget_blocked',
  'error',
]);

export async function GET(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const rawStatus = url.searchParams.get('status') ?? 'all';
  const status = (VALID_STATUSES.has(rawStatus) ? rawStatus : 'all') as RequestStatus | 'all';
  const model = url.searchParams.get('model') ?? undefined;
  const customerId = url.searchParams.get('customerId') ?? undefined;
  const limitRaw = Number.parseInt(url.searchParams.get('limit') ?? '60', 10);
  const limit = Number.isFinite(limitRaw) ? limitRaw : 60;

  const { db } = getDb();
  const data = await getOrgLogs(db, session.org.id, { status, model, customerId, limit });
  const sanitizedLogs = session.org.isDemo
    ? data.logs.map((l) => ({ ...l, promptBody: null, responseBody: null }))
    : data.logs;

  return NextResponse.json({ logs: sanitizedLogs, loops: data.loops });
}
