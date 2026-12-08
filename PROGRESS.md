# GateSave Progress

## Phase 1: Foundation & Monorepo Scaffold — COMPLETE
**Date:** 2026-12-08

### Done
- Initialized npm workspaces monorepo (`apps/proxy`, `apps/web`, `packages/db`, `packages/shared`) with pinned dependency versions and Node `24.x` (`.nvmrc` + `engines`).
- Defined the full 9-table Drizzle SQLite/Turso schema in `packages/db/src/schema.ts` (`organizations`, `users`, `virtual_keys`, `provider_keys`, `customer_budgets`, `routing_rules`, `request_logs`, `shadow_evals`, `loop_events`).
- Built `@gatesave/db` using `@libsql/client` (`file:./dev.db` locally resolved to monorepo root, Turso URL + token in production), generated Drizzle migration `0000_numerous_deathstrike.sql`, and verified `npm run db:migrate`.
- Built `@gatesave/shared` with:
  - `pricing.ts`: single source of truth for OpenAI, Anthropic, Gemini, and Mock model names, per-1M-token integer micro-dollar pricing (`Last verified: 2026-12-08`), default downgrade/failover maps, token estimator (`~chars/4`), and `BigInt`-backed micro-dollar cost math and formatting (zero float money).
  - `schemas.ts`: Zod v4 schemas for OpenAI-compatible chat completions, auth, virtual/provider keys, budgets, routing rules, and org settings.
  - `env.ts`: Zod startup environment validation (`proxyEnvSchema`, `webEnvSchema`, `parseEnv`).
- Scaffolded `apps/proxy` (Hono on Node `:4000`, serving `/health` with DB connectivity check and `/v1/*` stub) and `apps/web` (Next.js 16 App Router `:3000`, Tailwind v4, design tokens in `globals.css`, Inter + JetBrains Mono via `next/font`).
- Added `.env.example`, `README.md` with ASCII architecture diagram, and Vitest unit tests (`packages/shared/src/__tests__/pricing.test.ts`).
- Verified `npm run typecheck`, `npm run lint`, `npm test` (6/6), and `npm run build` all pass cleanly.

### Key Decisions
- **Integer micro-dollars with BigInt intermediate math**: All prices and costs are stored as integer micro-dollars (`1 USD = 1,000,000`) and computed via `BigInt` rounding in `calculateCostMicroUsd` to eliminate floating-point money drift.
- **Monorepo-root relative DB URL resolution**: `packages/db/src/client.ts` resolves relative `file:./dev.db` against the monorepo root (located via workspace `package.json`) so `apps/proxy`, `apps/web`, and `packages/db` scripts always access the same local SQLite database regardless of workspace `cwd`.
- **TypeScript 6.0 `types: ["node"]`**: TypeScript 6.0 requires explicit `"types": ["node"]` in Node package `tsconfig.json` files (`packages/db`, `apps/proxy`).
- **Windows-compatible scripts**: Root `dev` uses `concurrently`; migrations and seeds run via `tsx` without POSIX-only shell syntax.

### Known Issues / Deferred Scope
- `apps/proxy` `/v1/chat/completions` currently returns `501` placeholder (implemented in Phase 2).
- `packages/db/src/seed.ts` is a placeholder stub (7-day realistic demo seed implemented in Phase 5).
- Next.js `eslint-config-next` was deferred from root `eslint.config.mjs` to Phase 4 when dashboard/React components are built, to keep ESLint flat config clean across Node and Next.js workspaces.

### Next Steps
- **Phase 2**: Implement core proxy in `apps/proxy`:
  - Virtual key auth (SHA-256) & per-key RPM rate limiting
  - AES-256-GCM provider key decryption (with rotation support)
  - Provider adapters (OpenAI, Anthropic, Gemini, Mock) with JSON & SSE streaming + lightweight token fallback
  - Exact cache (Redis when `REDIS_URL` is set, else in-memory LRU)
  - Failover before first byte on `429`/`500`/`503`/timeout
  - Per-customer UTC monthly budget pre-flight estimate + auto-downgrade (`x-gatesave-downgraded`, `x-gatesave-original-model`) + hard cap `402`/`429`
  - Agent loop circuit breaker (`x-session-id`, repeat hash >5 in 60s or session spend cap, logging to `loop_events`)
  - Unit tests for budget downgrade, loop detection, failover-before-first-byte, micro-dollar cost calculation, and cache hit/miss.
