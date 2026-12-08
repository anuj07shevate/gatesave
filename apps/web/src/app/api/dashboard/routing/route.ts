import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { getDb, routingRules } from '@gatesave/db';
import { createRoutingRuleSchema, inferProviderFromModel } from '@gatesave/shared';
import { forbidDemoOrg, requireOwnerOrAdmin } from '@/lib/authz';
import { verifySameOriginCsrf } from '@/lib/csrf';
import { createOrgRoutingRule } from '@/lib/dashboard-data';
import { getAuthSession } from '@/lib/session';

export async function GET() {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { db } = getDb();
  const rules = await db
    .select()
    .from(routingRules)
    .where(eq(routingRules.orgId, session.org.id));
  return NextResponse.json({ rules });
}

export async function POST(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const demoGuard = forbidDemoOrg(session, 'Creating custom routing rules');
  if (demoGuard) return demoGuard;

  const roleGuard = requireOwnerOrAdmin(session);
  if (roleGuard) return roleGuard;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = createRoutingRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join('; ') },
      { status: 400 },
    );
  }

  const { db } = getDb();
  const candidateModel = parsed.data.shadowCandidateModel ?? null;
  const id = await createOrgRoutingRule(db, session.org.id, {
    ...parsed.data,
    targetProvider: inferProviderFromModel(parsed.data.targetModel),
    shadowCandidateProvider: candidateModel ? inferProviderFromModel(candidateModel) : null,
    shadowCandidateModel: candidateModel,
  });

  return NextResponse.json({ ok: true, id }, { status: 201 });
}

export async function DELETE(req: Request) {
  if (!verifySameOriginCsrf(req)) {
    return NextResponse.json({ error: 'Invalid CSRF or cross-origin request' }, { status: 403 });
  }

  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const demoGuard = forbidDemoOrg(session, 'Deleting routing rules');
  if (demoGuard) return demoGuard;

  const roleGuard = requireOwnerOrAdmin(session);
  if (roleGuard) return roleGuard;

  const id = new URL(req.url).searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Missing rule id' }, { status: 400 });
  }

  const { db } = getDb();
  await db
    .delete(routingRules)
    .where(and(eq(routingRules.id, id), eq(routingRules.orgId, session.org.id)));
  return NextResponse.json({ ok: true });
}
