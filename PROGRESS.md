# GateSave Progress

## Phase 2: Core Proxy, Adapters, Caching, Budgets & Loop Breaker — COMPLETE
**Date:** 2026-12-08

### Done
- Added cryptographic utilities in `packages/db/src/crypto.ts`: AES-256-GCM provider key encryption/decryption with `keyVersion` rotation (`ENCRYPTION_PREVIOUS_KEYS`), SHA-256 virtual key hashing, and `node:crypto` scrypt password hashing/verification.
- Built OpenAI-format provider adapters in `apps/proxy/src/adapters/`:
  - `OpenAiAdapter` (`openai.ts`)
  - `AnthropicAdapter` (`anthropic.ts`, translating system/messages/tool_use/tool_result & SSE events)
  - `GeminiAdapter` (`gemini.ts`, translating systemInstruction/contents/functionDeclarations/usageMetadata & SSE)
  - `MockAdapter` (`mock.ts`, deterministic zero-cost provider with configurable latency and injectable 429/500/503 & failover simulation)
  - Shared SSE parser and `pullFirstChunk` helper (`sse.ts`).
- Built proxy middleware and services in `apps/proxy/src/services/`:
  - `auth.ts`: virtual key auth (`Authorization: Bearer gs_live_...`) and AES-256-GCM provider key lookup/decryption, enforcing demo org Mock-only isolation.
  - `rateLimit.ts`: per-virtual-key fixed-window (60s) RPM limiter.
  - `cache.ts`: exact caching (`temperature === 0` or `gatesave.cache === true`), Redis via `ioredis` when `REDIS_URL` is set, else `lru-cache`, returning cached hits in `<20ms` at `$0`.
  - `budgets.ts`: UTC calendar-month per-customer budgets (`x-customer-id`, scoped to `orgId`), pre-flight estimate (input tokens + `max_tokens`), auto-downgrade with `x-gatesave-downgraded: true` & `x-gatesave-original-model`, and clean `402` JSON when hard cap is exceeded.
  - `loopBreaker.ts`: agent loop circuit breaker (`x-session-id`), halting with `429` JSON when `> loopMaxRepeats` (default `5`) normalized requests occur in `loopWindowSeconds` (default `60s`) or session spend exceeds `loopSessionCapMicroUsd` (default `$0.25`), logging to `loop_events`.
  - `routing.ts`: active routing rule lookup and failover target resolution.
  - `telemetry.ts`: non-blocking async request/loop logging with `storeBodies: false` by default and `flush()` for tests.
- Wired `POST /v1/chat/completions` in `apps/proxy/src/app.ts` with JSON and SSE streaming, failover-before-first-byte (and clean SSE error event without failover if mid-stream failure occurs after first byte), and stream usage fallback (`~chars/4` + `costEstimated = true`).
- Added 8 comprehensive integration/unit tests in `apps/proxy/src/__tests__/proxy.test.ts` covering encryption/rotation, Mock JSON/SSE + zero body storage, exact cache hit/miss & tenant isolation, budget auto-downgrade & hard-cap `402`, loop detection (repeat & spend cap), failover-before-first-byte vs mid-stream error, Anthropic/Gemini adapter translation, and demo org non-mock rejection.
- Verified `npm run typecheck`, `npm run lint`, `npm test` (14/14), and `npm run build` all pass cleanly.

### Key Decisions
- **First-chunk pre-pull for streaming failover**: `ProviderAdapter.stream()` awaits `pullFirstChunk` before returning `200 text/event-stream` headers to the client, guaranteeing failover only occurs before the first byte is committed; mid-stream errors after first byte emit a structured SSE `error` event + `[DONE]` without failing over.
- **In-memory MVP state**: `LoopBreaker` and `InMemoryRateLimiter` hold per-process state (explicitly documented as single-instance MVP limitation).

### Known Issues / Deferred Scope
- Shadow testing & LLM-as-judge eval worker (`onCompleted` hook already wired in `apps/proxy/src/app.ts`) will be implemented in Phase 3.
- Dashboard UI, auth session cookies, and Playground forwarder will be implemented in Phase 4.

### Next Steps
- **Phase 3**: Implement shadow testing and eval worker:
  - Bounded-concurrency replay queue (`SHADOW_CONCURRENCY`) firing after live response is sent
  - Per-route sampling % (`shadowSampleRatePct`, default 10%)
  - LLM-as-judge parity scoring (0–100) with fixed rubric ensuring `judgeModel !== candidateModel`
  - Projected monthly savings calculation from real traffic volume + `>= 30` sample threshold + confidence calculation
  - Unit/integration tests using Mock Provider.

---

## Phase 1: Foundation & Monorepo Scaffold — COMPLETE
**Date:** 2026-12-08
- Completed monorepo setup, 9-table Drizzle schema, `@gatesave/shared` pricing & Zod schemas, `@gatesave/db` migrations, and `apps/proxy` + `apps/web` skeletons.
