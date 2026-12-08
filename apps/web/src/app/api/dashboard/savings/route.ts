import { NextResponse } from 'next/server';
import { getDb } from '@gatesave/db';
import { getSavingsData } from '@/lib/dashboard-data';
import { getAuthSession } from '@/lib/session';

export async function GET() {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { db } = getDb();
  const data = await getSavingsData(db, session.org.id);
  return NextResponse.json(data);
}
