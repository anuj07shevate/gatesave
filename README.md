# GateSave

Production-grade, multi-tenant **LLM Cost, Latency & Eval Gateway** for AI startups.
Runs locally with **zero paid services** and **zero Docker**, and deploys on **$0 free tiers** (Vercel + Render + Turso).

## Architecture

```text
+-----------------------+        +-----------------------------------------------+
|  Client App / SDK     |        |  Browser (Dashboard / Playground / Marketing) |
|  baseURL -> :4000/v1  |        |  http://localhost:3000                        |
+-----------+-----------+        +-----------------------+-----------------------+
            |                                            |
            | Authorization: Bearer gs_live_...          | HTTP-only signed cookie
            | x-customer-id / x-session-id               | (Playground forwards via
            v                                            |  Next.js server route)
+---------------------------------------+                v
|  apps/proxy (Hono on Node, :4000)     |    +-----------------------------------+
|  ONLY /v1/* and /health               |    |  apps/web (Next.js App Router)    |
|                                       |    |  - Marketing & Docs               |
|  1. Virtual key auth + RPM limit      |    |  - Auth (scrypt + signed cookies) |
|  2. Loop breaker (session repeat/cap) |    |  - Dashboard APIs (org-scoped)    |
|  3. Exact cache (Redis or LRU)        |    |  - Playground server forwarder    |
|  4. Budget check & auto-downgrade     |    +-----------------+-----------------+
|  5. Provider adapters + failover      |                      |
|  6. Bounded async shadow eval queue   |                      |
+-------------------+-------------------+                      |
                    |                                          |
                    | Drizzle ORM + @libsql/client             |
                    +--------------------+---------------------+
                                         |
                                         v
                    +------------------------------------------+
                    |  packages/db + packages/shared           |
                    |  - SQLite (file:./dev.db) / Turso        |
                    |  - Single pricing registry (micro-USD)   |
                    |  - Zod schemas & AES-256-GCM key crypto  |
                    +------------------------------------------+
```

## Workspace Layout

- `apps/proxy`: Hono TypeScript proxy server (`:4000`), serving only `/v1/*` and `/health`.
- `apps/web`: Next.js App Router (`:3000`) with marketing site, auth, dashboard UI/APIs, and Playground forwarder.
- `packages/db`: Drizzle ORM schema, `@libsql/client` singleton, migrations, and deterministic seed helpers.
- `packages/shared`: Zod validation schemas, shared TypeScript types, and `pricing.ts` (single source of truth for model pricing in integer micro-dollars).

## Quick Local Setup (Windows / macOS / Linux)

1. Ensure Node `24.x` is active (see `.nvmrc`).
2. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Install dependencies, migrate, and seed the 7-day demo org:
   ```powershell
   npm install
   npm run db:migrate
   npm run db:seed
   ```
4. Start both apps (`proxy` on `:4000`, `web` on `:3000`):
   ```powershell
   npm run dev
   ```
5. Run verification checks:
   ```powershell
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```

## Manual QA Checklist

- [ ] **Startup**: `npm run dev` boots proxy (`:4000`) and web (`:3000`) cleanly without Docker or paid services.
- [ ] **Health check**: `GET http://localhost:4000/health` returns `{"status":"ok","db":"connected"}`.
- [ ] **Proxy JSON & SSE**: `POST http://localhost:4000/v1/chat/completions` with `Authorization: Bearer gs_live_demo000000000000000000000000` and `"model": "mock-pro"` returns 200 JSON (and `data: [DONE]` when `"stream": true`).
- [ ] **Exact Cache**: Repeat a `temperature: 0` request twice; verify second response has `x-gatesave-cache: HIT`, `<20ms` latency, and `$0.00` cost in Request Logs.
- [ ] **1-Click Demo Login**: Click `"Try Live Demo"` on `/login` (or landing hero); verify redirect to `/dashboard` with `"Demo Mode"` badge, populated Overview charts, 2 prevented loops, 3 auto-downgraded customers, and 2 ready 1-Click Savings cards.
- [ ] **1-Click Savings**: Open `/dashboard/savings`, click `"View evidence"` to inspect judge parity scores, then click `"Apply route switch"` and verify `routing_rules` updates cleanly.
- [ ] **Live Playground**: On `/dashboard/playground`, test **Failover**, **Budget-Cap Downgrade**, and **Loop-Breaker (6x burst)** simulations and observe live trace entries.
- [ ] **Multi-Tenant Isolation**: Sign up a second org on `/signup`, confirm zero demo logs/keys/budgets appear, and verify Demo Org blocks storing external provider keys.
