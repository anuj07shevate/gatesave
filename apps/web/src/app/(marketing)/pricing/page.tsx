import type { Metadata } from 'next';
import Link from 'next/link';
import {
  DemoLoginButton,
  MarketingFooter,
  MarketingNav,
} from '@/components/marketing/MarketingChrome';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

export const metadata: Metadata = {
  title: 'Pricing',
  description: 'GateSave placeholder pricing tiers for Free, Pro, and Team AI startups.',
};

const TIERS = [
  {
    name: 'Free',
    price: '$0/mo',
    summary: 'Self-host or run hobby projects with core guardrails.',
    highlight: false,
    features: [
      'Up to 100,000 requests/mo',
      'OpenAI, Anthropic, Gemini & Mock adapters',
      'In-memory exact caching & loop breaker',
      '1 virtual key & metadata-only logs',
    ],
  },
  {
    name: 'Pro',
    price: '$49/mo',
    summary: 'For startups cutting inference spend across active customers.',
    highlight: true,
    features: [
      'Up to 2,000,000 requests/mo',
      'Per-customer UTC monthly auto-downgrades',
      'Shadow testing & 1-Click Savings (30+ sample gate)',
      'Up to 25 virtual keys & AES-256-GCM rotation',
    ],
  },
  {
    name: 'Team',
    price: '$199/mo',
    summary: 'High-throughput routing with Redis caching and multi-org controls.',
    highlight: false,
    features: [
      '10,000,000+ requests/mo',
      'Distributed Redis exact cache',
      'Custom downgrade & failover matrices',
      'Priority support & audit exports',
    ],
  },
];

const MATRIX_ROWS = [
  { feature: 'Monthly proxied requests', free: '100k', pro: '2M', team: '10M+' },
  { feature: 'OpenAI / Anthropic / Gemini / Mock', free: 'Included', pro: 'Included', team: 'Included' },
  { feature: 'Exact caching (LRU / Redis)', free: 'LRU', pro: 'LRU', team: 'LRU + Redis' },
  { feature: 'Loop circuit breaker', free: 'Included', pro: 'Configurable', team: 'Configurable' },
  { feature: 'Per-customer auto-downgrades', free: '1 customer', pro: 'Unlimited', team: 'Unlimited' },
  { feature: 'Shadow testing & 1-Click Savings', free: '—', pro: 'Included', team: 'Included' },
  { feature: 'Virtual keys', free: '1', pro: '25', team: 'Unlimited' },
];

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-bg-base text-text-primary">
      <MarketingNav />
      <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="max-w-2xl">
          <Badge tone="warn">Placeholder Pricing — Open Beta</Badge>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-text-primary sm:text-[40px]">
            Transparent gateway pricing
          </h1>
          <p className="mt-3 text-base text-text-muted">
            All listed prices are placeholder beta tiers. You can also self-host GateSave locally
            with zero paid services.
          </p>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {TIERS.map((tier) => (
            <Card
              key={tier.name}
              hero={tier.highlight}
              className="flex flex-col justify-between gap-6"
            >
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-text-primary">{tier.name}</h2>
                  <Badge tone={tier.highlight ? 'success' : 'neutral'}>Placeholder</Badge>
                </div>
                <div className="mt-3 font-mono text-3xl font-semibold text-text-primary tabular-nums">
                  {tier.price}
                </div>
                <p className="mt-2 text-xs text-text-muted">{tier.summary}</p>
                <ul className="mt-5 space-y-2.5 text-sm text-text-primary">
                  {tier.features.map((f) => (
                    <li key={f} className="text-xs text-text-muted">
                      · {f}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <Link href="/signup" className="block">
                  <Button
                    variant={tier.highlight ? 'primary' : 'secondary'}
                    size="lg"
                    className="w-full"
                  >
                    Start with {tier.name}
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>

        {/* Plan Comparison Matrix */}
        <section className="mt-14 space-y-4">
          <h2 className="text-xl font-semibold tracking-tight text-text-primary">
            Plan Comparison Matrix
          </h2>
          <div className="overflow-x-auto rounded-xl border border-border-subtle bg-bg-surface">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border-subtle bg-bg-raised/40 text-text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Capability</th>
                  <th className="px-4 py-3 font-semibold">Free</th>
                  <th className="px-4 py-3 font-semibold text-accent-text">Pro</th>
                  <th className="px-4 py-3 font-semibold">Team</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {MATRIX_ROWS.map((row) => (
                  <tr key={row.feature} className="hover:bg-bg-raised/30">
                    <td className="px-4 py-3 font-medium text-text-primary">{row.feature}</td>
                    <td className="px-4 py-3 font-mono text-text-muted">{row.free}</td>
                    <td className="px-4 py-3 font-mono text-text-primary">{row.pro}</td>
                    <td className="px-4 py-3 font-mono text-text-muted">{row.team}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <Card className="mt-12 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-text-primary">
              Want to inspect the gateway first?
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              Launch the seeded 7-day demo workspace with zero account setup.
            </p>
          </div>
          <DemoLoginButton size="md" />
        </Card>
      </main>
      <MarketingFooter />
    </div>
  );
}
