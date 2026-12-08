# GateSave Progress

## Legal & Compliance Polish + Production Deployment — COMPLETE
**Date:** 2026-12-08

### Done
- Added `/privacy` (`apps/web/src/app/(marketing)/privacy/page.tsx`) and `/terms` (`apps/web/src/app/(marketing)/terms/page.tsx`) using the dark design system tokens, `"Last updated: December 8, 2026"` badge, `"Draft - not legal advice - pending legal review"` banner, and bracketed placeholders (`[COMPANY LEGAL NAME]`, `[ADDRESS]`, `[CONTACT EMAIL]`, `[JURISDICTION]`, `[PLACEHOLDER]`, `[Vercel, Render, Turso]`).
- Linked `/privacy` and `/terms` in `MarketingFooter`, `/login`, and `/signup`.
- Implemented **Delete Organization** danger zone (`apps/web/src/components/dashboard/DeleteOrgDangerZone.tsx`) on `/dashboard/keys`:
  - Red danger-bordered card, confirmation dialog listing all deleted tables, exact org-name typing requirement, loading/error states, and keyboard-focus accessible `"Disabled in demo mode"` tooltip when `isDemo` is true.
  - Server-side `DELETE /api/dashboard/organization` enforcing authenticated session, `owner`/`admin` role, session-derived `orgId`, same-origin + `x-gatesave-csrf: 1` CSRF verification (`apps/web/src/lib/csrf.ts`), `403` refusal for Demo Org, single-transaction explicit hard-delete across all 9 tables (`deleteOrganizationHard`), session invalidation, proxy org cache/loop-breaker purge (`POST /v1/internal/org-cache-purge`), metadata-only audit log, and redirect to `/?notice=org-deleted`.
- Added 5 new tests (`apps/web/src/__tests__/org-deletion.test.ts` + proxy cache purge test in `apps/proxy/src/__tests__/proxy.test.ts`); 24/24 tests passing.
- Deployed and verified live on **Turso** + **Render** (`https://gatesave-proxy.onrender.com`) + **Vercel** (`https://gatesave.vercel.app`).

---

## Phase 6: Deployment Prep ($0 Free Tiers) — COMPLETE
**Date:** 2026-12-08

### Done
- Verified `GET /health` DB connectivity check and added multi-origin `ALLOWED_ORIGIN` CORS matching (comma-separated origins) in `apps/proxy/src/app.ts` with unit tests (`apps/proxy/src/__tests__/proxy.test.ts` — 9 tests).
- Updated `apps/proxy/src/env.ts` to bind `PROXY_PORT || PORT || 4000` so Render's injected `PORT` works automatically in production while preserving `:4000` locally.
- Added `apps/web/vercel.json` configured for monorepo root directory (`apps/web`) and `render.yaml` Blueprint for `apps/proxy` on Render Free tier (`healthCheckPath: /health`).
- Created `/DEPLOY.md` with exact step-by-step deployment instructions for GitHub, Turso (`db:migrate` + `db:seed`), Render (`apps/proxy`), Vercel (`apps/web`), end-to-end verification, and Render free-tier ~15 min idle sleep mitigation via a free uptime pinger hitting `/health`.
- Verified `npm run typecheck`, `npm run lint`, `npm test` (20/20 across 4 test files), and `npm run build` all pass across the entire monorepo.

### Key Decisions
- **`PORT` fallback in `apps/proxy/src/env.ts`**: Ensures Render's runtime `PORT` environment variable takes effect without conflicting with local `PROXY_PORT=4000`.
- **Optional Phase 7 (Semantic Cache)**: Deferred per optional scope (`ENABLE_SEMANTIC_CACHE` flag is already parsed and validated in `proxyEnvSchema`).

### Known Issues / Deferred Scope
- Optional Phase 7 semantic cache behind `ENABLE_SEMANTIC_CACHE` is not implemented (exact caching via Redis or in-memory LRU is active and verified).
- In-memory rate limiter and loop circuit breaker state are single-instance MVP (documented in code and `PROGRESS.md`).

---

## Phase 5b: Marketing Site, Lighthouse & Browser Visual QA — COMPLETE
- Built landing page, `/pricing`, `/docs`, `not-found.tsx`, SEO/OpenGraph metadata, and favicon; ran Lighthouse (100 A11Y, 99 Docs Perf, 84 Home Perf) and real browser QA fixes.

## Phase 5: Deterministic 7-Day Seed, Demo Login & Tenant Isolation — COMPLETE
- Implemented deterministic 7-day seed (`packages/db/src/seed.ts`), `/api/auth/demo`, tenant-isolation tests, and QA checklist in `README.md`.

## Phase 4: Design System Components & Dashboard — COMPLETE
- Built shared UI primitives, Recharts wrappers, HMAC session cookies, org-scoped dashboard APIs, and all 5 dashboard views + login/signup pages.

## Phase 3: Shadow Testing & Eval Worker — COMPLETE
- Completed `packages/shared/src/savings.ts`, bounded-concurrency `ShadowEvaluator`, `MockAdapter` judge rubric support, and 3 shadow eval tests.

## Phase 2: Core Proxy, Adapters, Caching, Budgets & Loop Breaker — COMPLETE
- Completed OpenAI, Anthropic, Gemini, and Mock adapters, exact cache, failover-before-first-byte, budgets, loop breaker, and 8 proxy tests.

## Phase 1: Foundation & Monorepo Scaffold — COMPLETE
- Completed monorepo setup, 9-table Drizzle schema, `@gatesave/shared` pricing & Zod schemas, `@gatesave/db` migrations, and `apps/proxy` + `apps/web` skeletons.
