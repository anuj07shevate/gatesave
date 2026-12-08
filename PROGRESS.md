# GateSave Progress

## Phase 5b: Marketing Site, Lighthouse & Browser Visual QA — COMPLETE
**Date:** 2026-12-08

### Done
- Built the complete public marketing site in `apps/web/src/app/(marketing)/` using the shared dark-first design system:
  - `/` (`page.tsx`): sticky nav (`MarketingNav`), hero with live seeded `HeroDashboardPreview` (real `StatCard`, `StatusBadge`, and Recharts charts), live 7-day savings strip, side-by-side "One line change" SDK snippets with `CopyCodeBlock`, 5 feature cards in a balanced 2+3 Bento grid, "How it works" 3-step section, placeholder pricing cards, FAQ, final CTA, and footer.
  - `/pricing`: full Free / Pro / Team comparison clearly marked Placeholder Pricing — Open Beta.
  - `/docs`: copyable `curl`, Node (`openai` SDK), and Python (`openai` SDK) quickstart snippets + gateway headers reference (`x-customer-id`, `x-session-id`, `x-gatesave-route`).
  - `not-found.tsx` (custom 404), `icon.svg` favicon, and SEO/OpenGraph metadata in `layout.tsx`.
- Ran Lighthouse performance & accessibility audits against the production build:
  - Accessibility: **100/100** across `/` and `/docs`.
  - Performance: **99/100** on `/docs`, **84/100** on `/` (FCP 0.8s, LCP 0.8s, CLS 0).
- Ran real browser visual QA across desktop (`1280x800`) and mobile (`390x844`) viewports and fixed every reported visual/spacing detail:
  - Added `color-scheme: dark` to `globals.css` so native code block scrollbars render dark on mobile.
  - Switched 5 feature cards to a balanced 2+3 Bento grid (`md:col-span-3` / `md:col-span-2`) eliminating orphan slots.
  - Aligned `StatCard` header/value/delta layout (`justify-start` with value + non-wrapping delta pill) so all 4 KPI values share exact horizontal baselines with zero label truncation.
  - Shortened mobile header demo badge (`Demo · Mock Only`), matched Playground `<select>` heights, and framed the Drawer close button.
- Verified `npm run typecheck` (including `next typegen`), `npm run lint`, `npm test` (19/19), and `npm run build` all pass cleanly.

### Key Decisions
- **Direct Recharts render with `isAnimationActive={false}`**: Avoids secondary dynamic-chunk TBT penalty and partial-draw animation frames on initial paint while keeping real UI chart components in the Hero preview.
- **`next typegen && tsc --noEmit`**: Added `next typegen` into `apps/web` `typecheck` so route type definitions never go stale when pages move.

### Known Issues / Deferred Scope
- Deployment manifests (`vercel.json`, `render.yaml`), production CORS verification, and `/DEPLOY.md` are scheduled for Phase 6.

### Next Steps
- **Phase 6**: Deployment prep for $0 free tiers (Vercel + Render + Turso):
  - Verify `GET /health` DB check and multi-origin `ALLOWED_ORIGIN` CORS handling on `apps/proxy`
  - Add `apps/web/vercel.json` and root `render.yaml`
  - Verify full monorepo `npm run build`
  - Write `/DEPLOY.md` with exact step-by-step instructions and Render free-tier sleep/uptime pinger notes.

---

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
