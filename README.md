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
3. Install dependencies and run migrations:
   ```powershell
   npm install
   npm run db:migrate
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
