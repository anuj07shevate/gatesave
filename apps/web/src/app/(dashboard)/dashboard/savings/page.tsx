'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Eye, Sparkles } from 'lucide-react';
import { formatMicroUsd, type SavingsRecommendation } from '@gatesave/shared';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState, ErrorState, SkeletonBlock } from '@/components/ui/States';

interface ShadowEvidenceRow {
  id: string;
  routeKey: string;
  primaryModel: string;
  candidateModel: string;
  judgeModel: string;
  parityScore: number;
  primaryCostMicroUsd: number;
  candidateCostMicroUsd: number;
  primaryLatencyMs: number;
  candidateLatencyMs: number;
  judgeReason: string | null;
  createdAt: string;
}

interface PendingRoute {
  routeKey: string;
  primaryModel: string;
  candidateModel: string;
  sampleCount: number;
  neededSamples: number;
}

interface SavingsPayload {
  recommendations: SavingsRecommendation[];
  pendingRoutes: PendingRoute[];
  evidenceByPair: Record<string, ShadowEvidenceRow[]>;
}

export default function SavingsPage() {
  const [data, setData] = useState<SavingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [selectedPair, setSelectedPair] = useState<{
    key: string;
    rec: SavingsRecommendation;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/dashboard/savings', { cache: 'no-store' });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setData((await res.json()) as SavingsPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load savings recommendations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleApply(rec: SavingsRecommendation) {
    const key = `${rec.routeKey}::${rec.primaryModel}::${rec.candidateModel}`;
    setApplyingKey(key);
    setApplyError(null);
    try {
      const res = await fetch('/api/dashboard/savings/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          routeKey: rec.routeKey,
          primaryModel: rec.primaryModel,
          candidateModel: rec.candidateModel,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      await load();
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Failed to apply route switch');
    } finally {
      setApplyingKey(null);
    }
  }

  const evidenceRows = selectedPair ? data?.evidenceByPair[selectedPair.key] ?? [] : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-text-primary">
          1-Click Savings
        </h1>
        <p className="mt-1 text-xs text-text-muted">
          Automated shadow-replay recommendations. Recommendations surface only after at least 30
          judge-scored samples confirm parity.
        </p>
      </div>

      {applyError && <ErrorState title="Route switch failed" message={applyError} />}

      {loading && (
        <div className="space-y-4">
          <SkeletonBlock className="h-44" />
          <SkeletonBlock className="h-44" />
        </div>
      )}

      {!loading && error && <ErrorState message={error} onRetry={load} />}

      {!loading && !error && data && data.recommendations.length === 0 && (
        <EmptyState
          title="No ready 1-Click Savings recommendations yet"
          description="Enable shadow sampling on a routing rule. Once a route accumulates at least 30 judge-scored shadow evaluations, verified switch recommendations appear here."
        />
      )}

      {!loading && !error && data && data.recommendations.length > 0 && (
        <div className="space-y-4">
          {data.recommendations.map((rec) => {
            const pairKey = `${rec.routeKey}::${rec.primaryModel}::${rec.candidateModel}`;
            const isApplying = applyingKey === pairKey;
            return (
              <Card key={pairKey} hero className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">route: {rec.routeKey}</Badge>
                    <span className="font-mono text-xs text-text-muted">
                      {rec.primaryModel} -&gt; {rec.candidateModel}
                    </span>
                    {rec.alreadyApplied && (
                      <Badge tone="success">
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                        Route switch active
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-baseline gap-4">
                    <span className="font-mono text-3xl font-semibold tracking-tight text-accent tabular-nums">
                      {formatMicroUsd(rec.projectedMonthlySavingsMicroUsd)}/mo saved
                    </span>
                    <span className="text-xs text-text-muted">
                      Projected from {formatMicroUsd(rec.primaryMonthlySpendMicroUsd)}/mo to{' '}
                      {formatMicroUsd(rec.candidateMonthlySpendMicroUsd)}/mo
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-text-muted">
                    <span>
                      Parity:{' '}
                      <strong className="font-mono text-text-primary tabular-nums">
                        {rec.avgParityScore}/100
                      </strong>
                    </span>
                    <span>
                      Samples:{' '}
                      <strong className="font-mono text-text-primary tabular-nums">
                        {rec.sampleCount}
                      </strong>
                    </span>
                    <span>
                      Confidence:{' '}
                      <strong className="font-mono text-accent tabular-nums">
                        {rec.confidencePct}%
                      </strong>
                    </span>
                    <span>
                      Avg latency:{' '}
                      <strong className="font-mono text-text-primary tabular-nums">
                        {rec.avgPrimaryLatencyMs}ms -&gt; {rec.avgCandidateLatencyMs}ms
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => setSelectedPair({ key: pairKey, rec })}
                  >
                    <Eye className="h-4 w-4" strokeWidth={1.5} />
                    View evidence
                  </Button>
                  <Button
                    variant={rec.alreadyApplied ? 'secondary' : 'primary'}
                    size="md"
                    disabled={rec.alreadyApplied}
                    loading={isApplying}
                    onClick={() => void handleApply(rec)}
                  >
                    <Sparkles className="h-4 w-4" strokeWidth={1.5} />
                    {rec.alreadyApplied ? 'Route Applied' : 'Apply route switch'}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {!loading && !error && data && data.pendingRoutes.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-text-primary">
            Collecting Shadow Samples (&lt; 30 minimum)
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            {data.pendingRoutes.map((route) => {
              const pct = Math.min(100, Math.round((route.sampleCount / route.neededSamples) * 100));
              return (
                <Card key={`${route.routeKey}:${route.primaryModel}:${route.candidateModel}`}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-text-primary">
                      {route.routeKey}: {route.primaryModel} -&gt; {route.candidateModel}
                    </span>
                    <span className="font-mono text-text-muted tabular-nums">
                      {route.sampleCount}/{route.neededSamples}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-bg-raised">
                    <div
                      className="h-full rounded-full bg-info transition-all duration-150"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      <Drawer
        open={selectedPair !== null}
        onClose={() => setSelectedPair(null)}
        title="Shadow Eval Evidence"
        subtitle={
          selectedPair
            ? `${selectedPair.rec.routeKey} | ${selectedPair.rec.primaryModel} -> ${selectedPair.rec.candidateModel}`
            : undefined
        }
      >
        <div className="space-y-3">
          {evidenceRows.map((ev) => (
            <div
              key={ev.id}
              className="rounded-lg border border-border-subtle bg-bg-base/70 p-3.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <Badge tone={ev.parityScore >= 85 ? 'success' : 'warn'}>
                  Parity {ev.parityScore}/100
                </Badge>
                <span className="font-mono text-[11px] text-text-muted">
                  judge: {ev.judgeModel}
                </span>
              </div>
              {ev.judgeReason && (
                <p className="mt-2 text-text-primary">{ev.judgeReason}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-4 font-mono text-[11px] text-text-muted tabular-nums">
                <span>
                  Cost: {formatMicroUsd(ev.primaryCostMicroUsd, 4)} -&gt;{' '}
                  {formatMicroUsd(ev.candidateCostMicroUsd, 4)}
                </span>
                <span>
                  Latency: {ev.primaryLatencyMs}ms -&gt; {ev.candidateLatencyMs}ms
                </span>
              </div>
            </div>
          ))}
        </div>
      </Drawer>
    </div>
  );
}
