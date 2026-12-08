import { and, eq } from 'drizzle-orm';
import { routingRules, type GateSaveDb, type Organization, type RoutingRule } from '@gatesave/db';
import {
  DEFAULT_FAILOVER_MAP,
  inferProviderFromModel,
  type FailoverTarget,
  type ProviderId,
} from '@gatesave/shared';

export interface ResolvedRoute {
  provider: ProviderId;
  model: string;
  routeKey: string;
  rule: RoutingRule | null;
}

export async function resolveRoute(params: {
  db: GateSaveDb;
  org: Organization;
  requestedModel: string;
  routeKey?: string;
}): Promise<ResolvedRoute> {
  const { db, org, requestedModel, routeKey } = params;
  const effectiveRouteKey = routeKey?.trim() || 'default';

  const rules = await db
    .select()
    .from(routingRules)
    .where(
      and(
        eq(routingRules.orgId, org.id),
        eq(routingRules.sourceModel, requestedModel),
        eq(routingRules.isActive, true),
      ),
    );

  const exactRule =
    rules.find((r) => r.routeKey === effectiveRouteKey) ??
    rules.find((r) => r.routeKey === 'default') ??
    rules[0] ??
    null;

  if (exactRule) {
    return {
      provider: exactRule.targetProvider,
      model: exactRule.targetModel,
      routeKey: exactRule.routeKey,
      rule: exactRule,
    };
  }

  return {
    provider: inferProviderFromModel(requestedModel),
    model: requestedModel,
    routeKey: effectiveRouteKey,
    rule: null,
  };
}

export function resolveFailoverTarget(
  org: Organization,
  currentModel: string,
): FailoverTarget | null {
  if (org.failoverConfigJson) {
    try {
      const parsed = JSON.parse(org.failoverConfigJson) as Record<string, FailoverTarget>;
      const custom = parsed[currentModel];
      if (custom && custom.model && custom.provider) {
        return custom;
      }
    } catch {
      // Ignore malformed failoverConfigJson
    }
  }

  return DEFAULT_FAILOVER_MAP[currentModel] ?? null;
}
