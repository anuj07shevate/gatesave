CREATE TABLE `customer_budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`monthly_limit_micro_usd` integer NOT NULL,
	`hard_limit_micro_usd` integer NOT NULL,
	`downgrade_model` text,
	`current_month_spend_micro_usd` integer DEFAULT 0 NOT NULL,
	`budget_month` text NOT NULL,
	`downgraded_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customer_budgets_org_customer_uidx` ON `customer_budgets` (`org_id`,`customer_id`);--> statement-breakpoint
CREATE TABLE `loop_events` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`virtual_key_id` text,
	`customer_id` text,
	`session_id` text NOT NULL,
	`reason` text NOT NULL,
	`repeat_count` integer DEFAULT 0 NOT NULL,
	`session_spend_micro_usd` integer DEFAULT 0 NOT NULL,
	`request_hash` text NOT NULL,
	`model` text NOT NULL,
	`estimated_saved_micro_usd` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`virtual_key_id`) REFERENCES `virtual_keys`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `loop_events_org_created_idx` ON `loop_events` (`org_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `loop_events_org_session_idx` ON `loop_events` (`org_id`,`session_id`);--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`store_bodies` integer DEFAULT false NOT NULL,
	`loop_max_repeats` integer DEFAULT 5 NOT NULL,
	`loop_window_seconds` integer DEFAULT 60 NOT NULL,
	`loop_session_cap_micro_usd` integer DEFAULT 250000 NOT NULL,
	`downgrade_map_json` text,
	`failover_config_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `organizations_slug_unique` ON `organizations` (`slug`);--> statement-breakpoint
CREATE TABLE `provider_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`provider` text NOT NULL,
	`label` text NOT NULL,
	`encrypted_key` text NOT NULL,
	`key_version` integer DEFAULT 1 NOT NULL,
	`key_last4` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `provider_keys_org_provider_idx` ON `provider_keys` (`org_id`,`provider`);--> statement-breakpoint
CREATE TABLE `request_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`virtual_key_id` text,
	`customer_id` text,
	`session_id` text,
	`route_key` text,
	`requested_model` text NOT NULL,
	`actual_model` text NOT NULL,
	`provider` text NOT NULL,
	`status_code` integer NOT NULL,
	`status` text NOT NULL,
	`latency_ms` integer NOT NULL,
	`prompt_tokens` integer DEFAULT 0 NOT NULL,
	`completion_tokens` integer DEFAULT 0 NOT NULL,
	`cost_micro_usd` integer DEFAULT 0 NOT NULL,
	`original_cost_micro_usd` integer DEFAULT 0 NOT NULL,
	`saved_micro_usd` integer DEFAULT 0 NOT NULL,
	`cost_estimated` integer DEFAULT false NOT NULL,
	`cache_hit` integer DEFAULT false NOT NULL,
	`downgraded` integer DEFAULT false NOT NULL,
	`failover_used` integer DEFAULT false NOT NULL,
	`streamed` integer DEFAULT false NOT NULL,
	`error_message` text,
	`request_hash` text,
	`prompt_body` text,
	`response_body` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`virtual_key_id`) REFERENCES `virtual_keys`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `request_logs_org_created_idx` ON `request_logs` (`org_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `request_logs_org_customer_idx` ON `request_logs` (`org_id`,`customer_id`);--> statement-breakpoint
CREATE INDEX `request_logs_org_status_idx` ON `request_logs` (`org_id`,`status`);--> statement-breakpoint
CREATE TABLE `routing_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`name` text NOT NULL,
	`route_key` text NOT NULL,
	`source_model` text NOT NULL,
	`target_provider` text NOT NULL,
	`target_model` text NOT NULL,
	`shadow_enabled` integer DEFAULT false NOT NULL,
	`shadow_sample_rate_pct` integer DEFAULT 10 NOT NULL,
	`shadow_candidate_provider` text,
	`shadow_candidate_model` text,
	`judge_model` text,
	`is_active` integer DEFAULT true NOT NULL,
	`applied_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `routing_rules_org_source_idx` ON `routing_rules` (`org_id`,`source_model`);--> statement-breakpoint
CREATE INDEX `routing_rules_org_route_idx` ON `routing_rules` (`org_id`,`route_key`);--> statement-breakpoint
CREATE TABLE `shadow_evals` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`routing_rule_id` text,
	`request_log_id` text,
	`route_key` text NOT NULL,
	`primary_model` text NOT NULL,
	`candidate_model` text NOT NULL,
	`judge_model` text NOT NULL,
	`parity_score` integer NOT NULL,
	`primary_cost_micro_usd` integer NOT NULL,
	`candidate_cost_micro_usd` integer NOT NULL,
	`primary_latency_ms` integer NOT NULL,
	`candidate_latency_ms` integer NOT NULL,
	`judge_reason` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`routing_rule_id`) REFERENCES `routing_rules`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`request_log_id`) REFERENCES `request_logs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `shadow_evals_org_route_models_idx` ON `shadow_evals` (`org_id`,`route_key`,`primary_model`,`candidate_model`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text DEFAULT 'owner' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_org_idx` ON `users` (`org_id`);--> statement-breakpoint
CREATE TABLE `virtual_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`name` text NOT NULL,
	`key_prefix` text NOT NULL,
	`key_hash` text NOT NULL,
	`rate_limit_rpm` integer DEFAULT 60 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`last_used_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `virtual_keys_key_hash_unique` ON `virtual_keys` (`key_hash`);--> statement-breakpoint
CREATE INDEX `virtual_keys_org_idx` ON `virtual_keys` (`org_id`);