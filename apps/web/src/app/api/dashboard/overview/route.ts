import { NextResponse } from 'next/server';
import { getDb } from '@gatesave/db';
import { getOverviewMetrics } from '@/lib/dashboard-data';
import { getAuthSession } from '@/lib/session';

export async function GET(req: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const daysParam = Number.parseInt(url.searchParams.get('days') ?? '7', 10);
  const days = Number.isFinite(daysParam) ? daysParam : 7;

  const { db } = getDb();
  const data = await getOverviewMetrics(db, session.org.id, days);
  return NextResponse.json(data);
}
