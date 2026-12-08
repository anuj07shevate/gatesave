import Link from 'next/link';
import {
  ArrowRight,
  DatabaseZap,
  GitBranch,
  Repeat,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { DEMO_ORG_ID, getDb } from '@gatesave/db';
import { formatMicroUsd } from '@gatesave/shared';
import {
  HeroDashboardPreview,
  type PreviewData,
} from '@/components/marketing/HeroDashboardPreview';
import { CopyCodeBlock } from '@/components/marketing/CopyCodeBlock';
import {
  DemoLoginButton,
  MarketingFooter,
  MarketingNav,
} from '@/components/marketing/MarketingChrome';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { getWebEnv } from '@/env';
import { getOverviewMetrics } from '@/lib/dashboard-data';

export const dynamic = 'force-dynamic';

const FALLBACK_PREVIEW: PreviewData = {
  totalRequests: 176,
  totalSpendMicroUsd: 1_240_000,
  savedTotalMicroUsd: 2_680_000,
  avgLatencyMs: 285,
  preventedLoops: 2,
  cacheRatePct: 25,
  dailySeries: [
    { date: '12-02', spendUsd: 0.21, savedUsd: 0.34, avgLatencyMs: 310, requests: 24 },
    { date: '12-03', spendUsd: 0.19, savedUsd: 0.41, avgLatencyMs: 295, requests: 25 },
    { date: '12-04', spendUsd: 0.18, savedUsd: 0.39, avgLatencyMs: 280, requests: 26 },
    { date: '12-05', spendUsd: 0.17, savedUsd: 0.38, avgLatencyMs: 274, requests: 25 },
    { date: '12-06', spendUsd: 0.16, savedUsd: 0.42, avgLatencyMs: 268, requests: 24 },
    { date: '12-07', spendUsd: 0.17, savedUsd: 0.37, avgLatencyMs: 288, requests: 27 },
    { date: '12-08', spendUsd: 0.16, savedUsd: 0.37, avgLatencyMs: 279, requests: 25 },
  ],
};

async function loadDemoPreview(): Promise<PreviewData> {
  try {
    const { db } = getDb();
    const overview = await getOverviewMetrics(db, DEMO_ORG_ID, 7);
    if (overview.totalRequests === 0) return FALLBACK_PREVIEW;
    return {
      totalRequests: overview.totalRequests,
      totalSpendMicroUsd: overview.totalSpendMicroUsd,
      savedTotalMicroUsd: overview.savedTotalMicroUsd,
      avgLatencyMs: overview.avgLatencyMs,
      preventedLoops: overview.preventedLoops,
      cacheRatePct: Math.round((overview.cacheHits / overview.totalRequests) * 100),
      dailySeries: overview.dailySeries,
    };
  } catch {
    return FALLBACK_PREVIEW;
  }
}

const BEFORE_CODE = `import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const res = await client.chat.completions.create({
  model: "gpt-4o",
  messages: [{ role: "user", content: prompt }],
});`;

const AFTER_CODE = `import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.GATESAVE_VIRTUAL_KEY,
  baseURL: "https://proxy.your-gatesave.com/v1", // 1-line change
});

const res = await client.chat.completions.create({
  model: "gpt-4o",
  messages: [{ role: "user", content: prompt }],
}, {
  headers: { "x-customer-id": tenantId, "x-session-id": runId },
});`;

const FEATURES = [
  {
    icon: ShieldAlert,
    title: 'Auto-downgrade budgets',
    description:
      'Set UTC monthly soft and hard caps per x-customer-id. Exceeding the soft cap downgrades to a cheaper model with response headers instead of breaking production.',
  },
  {
    icon: Repeat,
    title: 'Loop circuit breaker',
    description:
      'Halts runaway agent sessions with HTTP 429 when identical/near-identical tool calls exceed 5 in 60s or session spend crosses your configured cap.',
  },
  {
    icon: Sparkles,
    title: '1-Click Savings',
    description:
      'Samples live routes asynchronously against cheaper candidates, scores parity 0-100 with an independent LLM judge, and surfaces switches only after 30+ samples.',
  },
  {
    icon: DatabaseZap,
    title: 'Exact caching',
    description:
      'Caches deterministic temperature=0 requests in Redis or in-memory LRU, returning hits in under 20ms at $0 upstream cost.',
  },
  {
    icon: GitBranch,
    title: 'Provider failover',
    description:
      'Translates OpenAI format across OpenAI, Anthropic, Gemini, and Mock. Fails over on 429/500/503/timeout strictly before the first stream byte.',
  },
];

const FAQS = [
  {
    q: 'Does GateSave store our prompts or responses?',
    a: 'No by default. Request logs persist metadata (token counts, latency, micro-dollar costs, status) only. Prompt/response storage is strictly opt-in per organization.',
  },
  {
    q: 'How does streaming failover avoid corrupted responses?',
    a: 'Adapters wait for the first chunk before committing HTTP 200 SSE headers. If upstream returns 429/500/503 before byte 1, GateSave retries your backup model. Once streaming starts, mid-stream failures emit a clean SSE error event.',
  },
  {
    q: 'How are provider API keys protected?',
    a: 'BYOK keys are encrypted with AES-256-GCM supporting key rotation via ENCRYPTION_KEY_VERSION. Virtual keys are SHA-256 hashed at rest and never exposed to browser clients.',
  },
  {
    q: 'Can we run GateSave locally with zero paid APIs?',
    a: 'Yes. The built-in Mock Provider simulates realistic latency tiers, pricing, 503 failover tests, and shadow judge scoring locally against SQLite with zero external services.',
  },
];

export default async function LandingPage({
  searchParams,
}: {
  searchParams?: Promise<{ notice?: string }>;
}) {
  const preview = await loadDemoPreview();
  const proxyBaseUrl = `${getWebEnv().PROXY_URL.replace(/\/+$/, '')}/v1`;
  const afterCode = AFTER_CODE.replace('https://proxy.your-gatesave.com/v1', proxyBaseUrl);
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const orgDeletedNotice = resolvedSearchParams?.notice === 'org-deleted';

  return (
    <div className="min-h-screen bg-bg-base text-text-primary">
      <MarketingNav />

      {orgDeletedNotice && (
        <div
          role="status"
          className="border-b border-border-subtle bg-bg-surface px-4 py-3 text-center text-xs text-text-primary"
        >
          Your organization and all associated data have been permanently deleted.
        </div>
      )}

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-14 pb-16 sm:px-6 sm:pt-20">
          <div className="mx-auto max-w-3xl text-center">
            <Badge tone="success">OpenAI-Compatible Gateway · Zero Code Rewrite</Badge>
            <h1 className="mt-4 text-4xl font-semibold tracking-tight text-text-primary sm:text-[40px] sm:leading-[1.12]">
              Cut LLM spend without changing application code.
            </h1>
            <p className="mt-4 text-base text-text-muted sm:text-lg">
              Multi-tenant cost, latency, and eval gateway with per-customer auto-downgrades,
              agent loop circuit breakers, exact caching, and shadow-verified route switches.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <DemoLoginButton label="Try Live Demo" size="lg" />
              <Link href="/docs">
                <Button variant="secondary" size="lg">
                  Read the docs
                  <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                </Button>
              </Link>
            </div>
          </div>

          <div className="mt-12">
            <HeroDashboardPreview data={preview} />
          </div>
        </section>

        {/* Live Savings Counter Strip */}
        <section className="border-y border-border-subtle bg-bg-surface/60 py-6">
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 sm:grid-cols-4 sm:px-6">
            <div>
              <div className="text-xs text-text-muted">7-Day Demo Saved</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-accent tabular-nums">
                {formatMicroUsd(preview.savedTotalMicroUsd)}
              </div>
            </div>
            <div>
              <div className="text-xs text-text-muted">Cache Hit Rate</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-text-primary tabular-nums">
                {preview.cacheRatePct}%
              </div>
            </div>
            <div>
              <div className="text-xs text-text-muted">Prevented Agent Loops</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-danger-text tabular-nums">
                {preview.preventedLoops}
              </div>
            </div>
            <div>
              <div className="text-xs text-text-muted">Cache Hit Latency</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-info-text tabular-nums">
                &lt;20 ms
              </div>
            </div>
          </div>
        </section>

        {/* One Line Change */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="mb-8 max-w-2xl">
            <h2 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-[28px]">
              One line change in your OpenAI SDK
            </h2>
            <p className="mt-2 text-sm text-text-muted">
              Point <code className="font-mono text-text-primary">baseURL</code> to GateSave and
              pass your virtual key. Route across OpenAI, Anthropic, Gemini, or the Mock Provider
              with optional <code className="font-mono text-text-primary">x-customer-id</code> and{' '}
              <code className="font-mono text-text-primary">x-session-id</code> headers.
            </p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <CopyCodeBlock title="Before — Direct SDK" code={BEFORE_CODE} />
            <CopyCodeBlock title="After — GateSave" badge="1-line swap" code={afterCode} />
          </div>
        </section>

        {/* Five Feature Cards */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="mb-8 max-w-2xl">
            <h2 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-[28px]">
              Five guardrails built for production AI startups
            </h2>
          </div>
          <div className="grid gap-4 md:grid-cols-6">
            {FEATURES.map((feat, idx) => {
              const Icon = feat.icon;
              const spanClass = idx < 2 ? 'md:col-span-3' : 'md:col-span-2';
              const isAqua = idx === 2 || idx === 3;
              return (
                <Card key={feat.title} className={`group flex flex-col gap-3 ${spanClass}`}>
                  <div
                    className={`flex h-9 w-9 items-center justify-center bg-bg-raised ${
                      isAqua
                        ? 'icon-pop-glow-aqua text-info-text'
                        : 'icon-pop-glow text-accent'
                    }`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-semibold text-text-primary">{feat.title}</h3>
                  <p className="text-sm leading-relaxed text-text-muted">{feat.description}</p>
                </Card>
              );
            })}
          </div>
        </section>

        {/* How it works */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="mb-8 text-2xl font-semibold tracking-tight text-text-primary sm:text-[28px]">
            How it works
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                step: '01',
                title: 'Swap baseURL & issue virtual keys',
                body: 'Encrypt your OpenAI, Anthropic, or Gemini keys with AES-256-GCM and issue SHA-256 hashed virtual keys per service.',
              },
              {
                step: '02',
                title: 'Enforce budgets & loop breakers',
                body: 'GateSave estimates pre-flight token cost in integer micro-dollars, auto-downgrades capped customers, and halts runaway loops.',
              },
              {
                step: '03',
                title: 'Apply shadow-verified switches',
                body: 'After 30+ judge-scored shadow replays prove parity on a route, apply a permanent cheaper route in one click.',
              },
            ].map((item) => (
              <Card key={item.step}>
                <span className="font-mono text-xs font-semibold text-accent">{item.step}</span>
                <h3 className="mt-2 text-base font-semibold text-text-primary">{item.title}</h3>
                <p className="mt-2 text-sm text-text-muted">{item.body}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* Placeholder Pricing Preview */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-[28px]">
                Simple, predictable tiers
              </h2>
              <p className="mt-1 text-sm text-text-muted">
                Placeholder pricing during open beta. Self-host locally for $0 with zero paid
                services.
              </p>
            </div>
            <Link href="/pricing" className="text-xs font-medium text-accent hover:underline">
              Compare full plan matrix -&gt;
            </Link>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                tier: 'Free',
                price: '$0/mo',
                badge: 'Placeholder',
                items: ['100k proxied requests/mo', 'Exact LRU cache & Mock Provider', 'Loop circuit breaker'],
              },
              {
                tier: 'Pro',
                price: '$49/mo',
                badge: 'Placeholder',
                items: ['2M proxied requests/mo', 'Shadow testing & 1-Click Savings', 'Per-customer auto-downgrades'],
              },
              {
                tier: 'Team',
                price: '$199/mo',
                badge: 'Placeholder',
                items: ['10M+ requests/mo', 'Redis distributed exact cache', 'Key rotation & multi-org RBAC'],
              },
            ].map((plan, idx) => (
              <Card key={plan.tier} hero={idx === 1} className="flex flex-col justify-between gap-5">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-base font-semibold text-text-primary">{plan.tier}</span>
                    <Badge tone={idx === 1 ? 'success' : 'neutral'}>{plan.badge}</Badge>
                  </div>
                  <div className="mt-3 font-mono text-3xl font-semibold text-text-primary tabular-nums">
                    {plan.price}
                  </div>
                  <ul className="mt-4 space-y-2 text-xs text-text-muted">
                    {plan.items.map((it) => (
                      <li key={it}>· {it}</li>
                    ))}
                  </ul>
                </div>
                <Link href="/signup">
                  <Button variant={idx === 1 ? 'primary' : 'secondary'} size="md" className="w-full">
                    Get started
                  </Button>
                </Link>
              </Card>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
          <h2 className="mb-8 text-2xl font-semibold tracking-tight text-text-primary sm:text-[28px]">
            Frequently asked questions
          </h2>
          <div className="space-y-3">
            {FAQS.map((item) => (
              <Card key={item.q}>
                <h3 className="text-sm font-semibold text-text-primary">{item.q}</h3>
                <p className="mt-2 text-sm text-text-muted">{item.a}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6">
          <Card hero className="flex flex-col items-start justify-between gap-6 p-8 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-xl font-semibold text-text-primary sm:text-2xl">
                Explore the 7-day seeded gateway in 1 click
              </h2>
              <p className="mt-1 text-sm text-text-muted">
                Inspect real cache hits, prevented loops, and shadow-verified route switches with
                zero signup friction.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <DemoLoginButton label="Try Live Demo" size="lg" />
              <Link href="/docs">
                <Button variant="secondary" size="lg">
                  Quickstart Docs
                </Button>
              </Link>
            </div>
          </Card>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
