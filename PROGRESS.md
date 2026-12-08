# GateSave Progress

## Phase 4: Design System Components & Dashboard — COMPLETE
**Date:** 2026-12-08

### Done
- Implemented dark-first design tokens and reduced-motion utilities in `apps/web/src/app/globals.css`.
- Built reusable shared UI primitives in `apps/web/src/components/ui/`:
  - `Button`, `Card` (with hero savings glow variant), `Badge`, `StatusBadge`, `StatCard`, `DataTable` (sticky header, keyboard row navigation), `Drawer` (accessible escape/backdrop dismiss), `EmptyState`, `ErrorState`, and `SkeletonBlock`.
- Built Recharts wrappers in `apps/web/src/components/charts/MetricsCharts.tsx`: `SpendSavingsChart` and `LatencyChart` using CSS variable tokens, 2px strokes, soft area gradients, faint horizontal gridlines, and custom dark tooltips.
- Implemented session cookie auth (`apps/web/src/lib/session.ts` with HMAC-SHA256 HTTP-only cookies + encrypted Playground virtual key cookie) and auth endpoints (`/api/auth/login`, `/api/auth/signup`, `/api/auth/logout`, `/api/auth/me`) plus `/login` and `/signup` pages.
- Built strictly org-scoped data access layer (`apps/web/src/lib/dashboard-data.ts`) and dashboard APIs (`/api/dashboard/overview`, `/api/dashboard/savings`, `/api/dashboard/savings/apply`, `/api/dashboard/keys`, `/api/dashboard/budgets`, `/api/dashboard/logs`, `/api/dashboard/playground`).
- Built collapsible `DashboardShell` and all 5 dashboard views:
  - `/dashboard`: Overview (spend, saved total/cache/downgrade, avg latency, prevented loops, time-series charts, model breakdown)
  - `/dashboard/savings`: 1-Click Savings hero cards (projected $/mo saved, parity score, sample count, confidence, Apply route switch, View evidence drawer, pending routes `< 30` samples)
  - `/dashboard/keys`: Virtual Keys (create, one-time copy, revoke), Customer Budgets (soft/hard UTC caps), BYOK Provider Keys (AES-256-GCM, Demo restriction), and Org Guardrails
  - `/dashboard/logs`: Request Logs with status/model/customer filters and JSON inspection drawer
  - `/dashboard/playground`: Live Playground forwarding server-side to proxy with Failover, Budget-Cap, and Loop-Breaker simulation toggles + live trace polling.
- Verified `npm run typecheck`, `npm run lint`, `npm test` (17/17), and `npm run build` all pass cleanly.

### Key Decisions
- **Server-side Playground key handling**: `POST /api/dashboard/playground` resolves either `DEMO_VIRTUAL_KEY` (for demo org) or an AES-256-GCM encrypted `HttpOnly` cookie key (`gatesave_pg_key`, auto-provisioned if absent), ensuring raw virtual keys never touch browser JavaScript.
- **Zero hardcoded hex in components**: All UI and Recharts components consume CSS variables (`var(--accent)`, `var(--info)`, etc.) or Tailwind theme tokens.

### Known Issues / Deferred Scope
- `/api/auth/demo` endpoint and full deterministic 7-day seed dataset will be implemented in Phase 5.
- Public marketing pages (`/`, `/pricing`, `/docs`, `404`) will be built in Phase 5b.

### Next Steps
- **Phase 5**: Implement deterministic, idempotent 7-day seed (`packages/db/src/seed.ts`), `/api/auth/demo` (resetting demo org on demo login), multi-tenant isolation Vitest tests proving Tenant A cannot read Tenant B, verify `npm run dev` starts both `:4000` and `:3000` cleanly, and add manual QA checklist to `README.md`.

---

## Phase 3: Shadow Testing & Eval Worker — COMPLETE
- Completed `packages/shared/src/savings.ts`, bounded-concurrency `ShadowEvaluator`, `MockAdapter` judge rubric support, and 3 shadow eval tests.

## Phase 2: Core Proxy, Adapters, Caching, Budgets & Loop Breaker — COMPLETE
- Completed OpenAI, Anthropic, Gemini, and Mock adapters, exact cache, failover-before-first-byte, budgets, loop breaker, and 8 proxy tests.

## Phase 1: Foundation & Monorepo Scaffold — COMPLETE
- Completed monorepo setup, 9-table Drizzle schema, `@gatesave/shared` pricing & Zod schemas, `@gatesave/db` migrations, and `apps/proxy` + `apps/web` skeletons.
