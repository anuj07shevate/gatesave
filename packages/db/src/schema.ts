import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const organizations = sqliteTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  isDemo: integer('is_demo', { mode: 'boolean' }).notNull().default(false),
  storeBodies: integer('store_bodies', { mode: 'boolean' }).notNull().default(false),
  loopMaxRepeats: integer('loop_max_repeats').notNull().default(5),
  loopWindowSeconds: integer('loop_window_seconds').notNull().default(60),
  loopSessionCapMicroUsd: integer('loop_session_cap_micro_usd').notNull().default(250000),
  downgradeMapJson: text('downgrade_map_json'),
  failoverConfigJson: text('failover_config_json'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    email: text('email').notNull().unique(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ['owner', 'admin', 'member', 'demo'] })
      .notNull()
      .default('owner'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('users_org_idx').on(table.orgId)],
);

export const virtualKeys = sqliteTable(
  'virtual_keys',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    rateLimitRpm: integer('rate_limit_rpm').notNull().default(60),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('virtual_keys_org_idx').on(table.orgId)],
);

export const providerKeys = sqliteTable(
  'provider_keys',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['openai', 'anthropic', 'gemini', 'mock'] }).notNull(),
    label: text('label').notNull(),
    encryptedKey: text('encrypted_key').notNull(),
    keyVersion: integer('key_version').notNull().default(1),
    keyLast4: text('key_last4').notNull(),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('provider_keys_org_provider_idx').on(table.orgId, table.provider)],
);

export const customerBudgets = sqliteTable(
  'customer_budgets',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    customerId: text('customer_id').notNull(),
    monthlyLimitMicroUsd: integer('monthly_limit_micro_usd').notNull(),
    hardLimitMicroUsd: integer('hard_limit_micro_usd').notNull(),
    downgradeModel: text('downgrade_model'),
    currentMonthSpendMicroUsd: integer('current_month_spend_micro_usd').notNull().default(0),
    budgetMonth: text('budget_month').notNull(),
    downgradedCount: integer('downgraded_count').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    uniqueIndex('customer_budgets_org_customer_uidx').on(table.orgId, table.customerId),
  ],
);

export const routingRules = sqliteTable(
  'routing_rules',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    routeKey: text('route_key').notNull(),
    sourceModel: text('source_model').notNull(),
    targetProvider: text('target_provider', {
      enum: ['openai', 'anthropic', 'gemini', 'mock'],
    }).notNull(),
    targetModel: text('target_model').notNull(),
    shadowEnabled: integer('shadow_enabled', { mode: 'boolean' }).notNull().default(false),
    shadowSampleRatePct: integer('shadow_sample_rate_pct').notNull().default(10),
    shadowCandidateProvider: text('shadow_candidate_provider', {
      enum: ['openai', 'anthropic', 'gemini', 'mock'],
    }),
    shadowCandidateModel: text('shadow_candidate_model'),
    judgeModel: text('judge_model'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    appliedAt: integer('applied_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('routing_rules_org_source_idx').on(table.orgId, table.sourceModel),
    index('routing_rules_org_route_idx').on(table.orgId, table.routeKey),
  ],
);

export const requestLogs = sqliteTable(
  'request_logs',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    virtualKeyId: text('virtual_key_id').references(() => virtualKeys.id, {
      onDelete: 'set null',
    }),
    customerId: text('customer_id'),
    sessionId: text('session_id'),
    routeKey: text('route_key'),
    requestedModel: text('requested_model').notNull(),
    actualModel: text('actual_model').notNull(),
    provider: text('provider', { enum: ['openai', 'anthropic', 'gemini', 'mock'] }).notNull(),
    statusCode: integer('status_code').notNull(),
    status: text('status', {
      enum: [
        'ok',
        'cache_hit',
        'downgraded',
        'failover',
        'loop_halted',
        'budget_blocked',
        'error',
      ],
    }).notNull(),
    latencyMs: integer('latency_ms').notNull(),
    promptTokens: integer('prompt_tokens').notNull().default(0),
    completionTokens: integer('completion_tokens').notNull().default(0),
    costMicroUsd: integer('cost_micro_usd').notNull().default(0),
    originalCostMicroUsd: integer('original_cost_micro_usd').notNull().default(0),
    savedMicroUsd: integer('saved_micro_usd').notNull().default(0),
    costEstimated: integer('cost_estimated', { mode: 'boolean' }).notNull().default(false),
    cacheHit: integer('cache_hit', { mode: 'boolean' }).notNull().default(false),
    downgraded: integer('downgraded', { mode: 'boolean' }).notNull().default(false),
    failoverUsed: integer('failover_used', { mode: 'boolean' }).notNull().default(false),
    streamed: integer('streamed', { mode: 'boolean' }).notNull().default(false),
    errorMessage: text('error_message'),
    requestHash: text('request_hash'),
    promptBody: text('prompt_body'),
    responseBody: text('response_body'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('request_logs_org_created_idx').on(table.orgId, table.createdAt),
    index('request_logs_org_customer_idx').on(table.orgId, table.customerId),
    index('request_logs_org_status_idx').on(table.orgId, table.status),
  ],
);

export const shadowEvals = sqliteTable(
  'shadow_evals',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    routingRuleId: text('routing_rule_id').references(() => routingRules.id, {
      onDelete: 'set null',
    }),
    requestLogId: text('request_log_id').references(() => requestLogs.id, {
      onDelete: 'set null',
    }),
    routeKey: text('route_key').notNull(),
    primaryModel: text('primary_model').notNull(),
    candidateModel: text('candidate_model').notNull(),
    judgeModel: text('judge_model').notNull(),
    parityScore: integer('parity_score').notNull(),
    primaryCostMicroUsd: integer('primary_cost_micro_usd').notNull(),
    candidateCostMicroUsd: integer('candidate_cost_micro_usd').notNull(),
    primaryLatencyMs: integer('primary_latency_ms').notNull(),
    candidateLatencyMs: integer('candidate_latency_ms').notNull(),
    judgeReason: text('judge_reason'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('shadow_evals_org_route_models_idx').on(
      table.orgId,
      table.routeKey,
      table.primaryModel,
      table.candidateModel,
    ),
  ],
);

export const loopEvents = sqliteTable(
  'loop_events',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    virtualKeyId: text('virtual_key_id').references(() => virtualKeys.id, {
      onDelete: 'set null',
    }),
    customerId: text('customer_id'),
    sessionId: text('session_id').notNull(),
    reason: text('reason', { enum: ['repeat_threshold', 'session_spend_cap'] }).notNull(),
    repeatCount: integer('repeat_count').notNull().default(0),
    sessionSpendMicroUsd: integer('session_spend_micro_usd').notNull().default(0),
    requestHash: text('request_hash').notNull(),
    model: text('model').notNull(),
    estimatedSavedMicroUsd: integer('estimated_saved_micro_usd').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('loop_events_org_created_idx').on(table.orgId, table.createdAt),
    index('loop_events_org_session_idx').on(table.orgId, table.sessionId),
  ],
);

export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
export type User = typeof users.$inferSelect;
export type VirtualKey = typeof virtualKeys.$inferSelect;
export type ProviderKey = typeof providerKeys.$inferSelect;
export type CustomerBudget = typeof customerBudgets.$inferSelect;
export type RoutingRule = typeof routingRules.$inferSelect;
export type RequestLog = typeof requestLogs.$inferSelect;
export type ShadowEval = typeof shadowEvals.$inferSelect;
export type LoopEvent = typeof loopEvents.$inferSelect;
