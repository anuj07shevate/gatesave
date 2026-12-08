# GateSave Progress

## Phase 3: Shadow Testing & Eval Worker — COMPLETE
**Date:** 2026-12-08

### Done
- Added shared savings and confidence math in `packages/shared/src/savings.ts`:
  - `MIN_SHADOW_SAMPLES = 30` threshold enforced before surfacing 1-Click Savings recommendations.
  - `computeShadowConfidencePct` using sample coverage and score standard deviation.
  - `projectMonthlySpendMicroUsd` and `buildSavingsRecommendation` using integer micro-dollar arithmetic.
- Built `ShadowEvaluator` in `apps/proxy/src/services/shadow.ts`:
  - Bounded-concurrency async replay queue (`SHADOW_CONCURRENCY`, max queue depth 200) executing fire-and-forget after live responses without slowing or failing live requests.
  - Per-route sampling % (`shadowSampleRatePct`, default 10%), fixed 100-point rubric (`SHADOW_JUDGE_RUBRIC_PROMPT`), strict `judgeModel !== candidateModel` enforcement (`selectJudgeModel`), and robust JSON/numeric judge output parsing (`parseJudgeResult`).
- Extended `MockAdapter` to deterministically evaluate `GATESAVE_SHADOW_JUDGE_V1` prompts so shadow evals run end-to-end with zero paid APIs.
- Wired `ShadowEvaluator` into both JSON and SSE streaming paths in `apps/proxy/src/app.ts` when `routing_rules.shadowEnabled` is true (excluding cache hits and budget-downgraded requests).
- Added unit/integration tests in `apps/proxy/src/__tests__/shadow.test.ts` (3 tests) verifying sampling, judge-differs-from-candidate invariant, async replay + DB logging with Mock Provider, and `>= 30` sample threshold + projected monthly savings calculation.
- Verified `npm run typecheck`, `npm run lint`, `npm test` (17/17), and `npm run build` all pass cleanly.

### Key Decisions
- **Mock judge rubric marker**: Using `GATESAVE_SHADOW_JUDGE_V1` in the judge system prompt allows `MockAdapter` to execute the entire candidate-replay -> judge-call -> JSON-parse -> `shadow_evals` persistence pipeline without special-casing `ShadowEvaluator`.
- **Fallback to `mock-judge` when external judge key is unavailable**: If an org (e.g. demo org) lacks a key for an external judge model, `ShadowEvaluator` falls back to `mock-judge` (or `mock-standard` if candidate is `mock-judge`), preserving `judgeModel !== candidateModel`.

### Known Issues / Deferred Scope
- Dashboard UI, auth session cookies, 1-Click Savings "Apply route switch" UI/API, and Live Playground will be built in Phase 4.

### Next Steps
- **Phase 4**: Build design system components (`Button`, `Card`, `Badge`, `Table`, `Drawer`, `StatCard`, Recharts wrappers) and the full dark-mode dashboard in `apps/web` (auth, Overview, 1-Click Savings, Virtual Keys & Customer Budgets, Provider Keys & Org Settings, Request Logs + inspect drawer, Live Playground).

---

## Phase 2: Core Proxy, Adapters, Caching, Budgets & Loop Breaker — COMPLETE
- Completed OpenAI, Anthropic, Gemini, and Mock adapters (JSON + SSE), exact cache (Redis/LRU), failover-before-first-byte, UTC monthly customer budgets with auto-downgrade, loop circuit breaker, and 8 proxy tests.

## Phase 1: Foundation & Monorepo Scaffold — COMPLETE
- Completed monorepo setup, 9-table Drizzle schema, `@gatesave/shared` pricing & Zod schemas, `@gatesave/db` migrations, and `apps/proxy` + `apps/web` skeletons.
