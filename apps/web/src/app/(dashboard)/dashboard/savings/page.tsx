'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, Plus, RotateCcw, Sparkles } from 'lucide-react';
import {
  formatMicroUsd,
  inferProviderFromModel,
  MODEL_PRICING,
  type SavingsRecommendation,
} from '@gatesave/shared';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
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
  const [isDemo, setIsDemo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedPair, setSelectedPair] = useState<{
    key: string;
    rec: SavingsRecommendation;
  } | null>(null);

  // Create shadow rule form (for non-demo orgs)
  const [ruleName, setRuleName] = useState('');
  const [ruleRouteKey, setRuleRouteKey] = useState('support-triage');
  const [sourceModel, setSourceModel] = useState('gpt-4o');
  const [candidateModel, setCandidateModel] = useState('gpt-4o-mini');
  const [samplePct, setSamplePct] = useState('10');
  const [creatingRule, setCreatingRule] = useState(false);
  const [ruleSuccess, setRuleSuccess] = useState<string | null>(null);

  const load = useCallback(async (background = false) => {
    if (!background) setLoading(true);
    setError(null);
    try {
      const [savRes, meRes] = await Promise.all([
        fetch('/api/dashboard/savings', { cache: 'no-store' }),
        fetch('/api/auth/me', { cache: 'no-store' }),
      ]);
      if (!savRes.ok) {
        const body = (await savRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${savRes.status}`);
      }
      setData((await savRes.json()) as SavingsPayload);
      if (meRes.ok) {
        const me = (await meRes.json()) as { org?: { isDemo?: boolean } };
        setIsDemo(Boolean(me.org?.isDemo));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load savings recommendations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  async function handleApply(rec: SavingsRecommendation) {
    const key = `${rec.routeKey}::${rec.primaryModel}::${rec.candidateModel}`;
    setApplyingKey(key);
    setActionError(null);
    try {
      const res = await fetch('/api/dashboard/savings/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-gatesave-csrf': '1' },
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
      await load(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to apply route switch');
    } finally {
      setApplyingKey(null);
    }
  }

  async function handleRevert(rec: SavingsRecommendation) {
    const key = `${rec.routeKey}::${rec.primaryModel}::${rec.candidateModel}`;
    setApplyingKey(key);
    setActionError(null);
    try {
      const res = await fetch('/api/dashboard/savings/revert', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-gatesave-csrf': '1' },
        body: JSON.stringify({
          routeKey: rec.routeKey,
          primaryModel: rec.primaryModel,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      await load(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to revert route switch');
    } finally {
      setApplyingKey(null);
    }
  }

  async function handleCreateRule(e: FormEvent) {
    e.preventDefault();
    if (!ruleName.trim() || isDemo) return;
    setCreatingRule(true);
    setActionError(null);
    setRuleSuccess(null);
    try {
      const res = await fetch('/api/dashboard/routing', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-gatesave-csrf': '1' },
        body: JSON.stringify({
          name: ruleName.trim(),
          routeKey: ruleRouteKey.trim() || 'default',
          sourceModel,
          targetProvider: inferProviderFromModel(sourceModel),
          targetModel: sourceModel,
          shadowEnabled: true,
          shadowSampleRatePct: Number.parseInt(samplePct, 10) || 10,
          shadowCandidateProvider: inferProviderFromModel(candidateModel),
          shadowCandidateModel: candidateModel,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setRuleName('');
      setRuleSuccess(
        `Shadow sampling enabled on route "${ruleRouteKey.trim() || 'default'}". Send 30+ requests with x-gatesave-route to generate a recommendation.`,
      );
      await load(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create shadow rule');
    } finally {
      setCreatingRule(false);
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

      {actionError && <ErrorState title="Action failed" message={actionError} />}

      {loading && (
        <div className="space-y-4">
          <SkeletonBlock className="h-44" />
          <SkeletonBlock className="h-44" />
        </div>
      )}

      {!loading && error && <ErrorState message={error} onRetry={() => void load(false)} />}

      {!loading && !error && data && data.recommendations.length === 0 && (
        <EmptyState
          title="No ready 1-Click Savings recommendations yet"
          description="Create a shadow sampling rule below and send requests with x-gatesave-route. Once a route accumulates 30+ judge-scored evaluations, verified switch recommendations appear here."
        />
      )}

      {!loading && !error && data && data.recommendations.length > 0 && (
        <div className="space-y-4">
          {data.recommendations.map((rec) => {
            const pairKey = `${rec.routeKey}::${rec.primaryModel}::${rec.candidateModel}`;
            const isApplying = applyingKey === pairKey;
            return (
              <Card
                key={pairKey}
                hero
                className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between"
              >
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
                    <span className="font-mono text-3xl font-semibold tracking-tight text-accent-text tabular-nums">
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
                      <strong className="font-mono text-accent-text tabular-nums">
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
                  {rec.alreadyApplied ? (
                    <Button
                      variant="secondary"
                      size="md"
                      loading={isApplying}
                      onClick={() => void handleRevert(rec)}
                    >
                      <RotateCcw className="h-4 w-4" strokeWidth={1.5} />
                      Revert route
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      size="md"
                      loading={isApplying}
                      onClick={() => void handleApply(rec)}
                    >
                      <Sparkles className="h-4 w-4" strokeWidth={1.5} />
                      Apply route switch
                    </Button>
                  )}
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

      {/* Shadow Sampling Rule Builder */}
      {!loading && !error && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Configure Shadow Sampling Rule</CardTitle>
              <CardDescription>
                Sample live traffic on a route key and replay asynchronously against a cheaper
                candidate model.
              </CardDescription>
            </div>
          </CardHeader>

          {isDemo ? (
            <p className="rounded-lg border border-warn/30 bg-warn/10 p-3 text-xs text-warn-text">
              Creating new routing rules is disabled in Demo Mode. Sign up for a workspace to
              configure custom shadow rules.
            </p>
          ) : (
            <form onSubmit={handleCreateRule} className="space-y-3">
              {ruleSuccess && (
                <div className="rounded-lg border border-accent/40 bg-accent/10 p-3 text-xs text-accent-text">
                  {ruleSuccess}
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-5">
                <div>
                  <label className="mb-1 block text-[11px] text-text-muted">Rule Name</label>
                  <input
                    type="text"
                    required
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder="Support Triage"
                    className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-3 text-xs text-text-primary focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-text-muted">x-gatesave-route</label>
                  <input
                    type="text"
                    required
                    value={ruleRouteKey}
                    onChange={(e) => setRuleRouteKey(e.target.value)}
                    className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-text-muted">Primary Model</label>
                  <select
                    value={sourceModel}
                    onChange={(e) => setSourceModel(e.target.value)}
                    className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-2.5 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
                  >
                    {Object.keys(MODEL_PRICING).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-text-muted">Candidate Model</label>
                  <select
                    value={candidateModel}
                    onChange={(e) => setCandidateModel(e.target.value)}
                    className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-2.5 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
                  >
                    {Object.keys(MODEL_PRICING).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-text-muted">Sample %</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={samplePct}
                      onChange={(e) => setSamplePct(e.target.value)}
                      className="h-9 w-20 rounded-lg border border-border-subtle bg-bg-base px-2.5 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
                    />
                    <Button type="submit" size="md" loading={creatingRule} className="flex-1">
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Add
                    </Button>
                  </div>
                </div>
              </div>
            </form>
          )}
        </Card>
      )}

      <Drawer
        open={selectedPair !== null}
        onClose={() => setSelectedPair(null)}
        title="Shadow Eval Evidence"
        subtitle={
          selectedPair
            ? `${selectedPair.rec.routeKey} | ${selectedPair.rec.primaryModel} -> ${selectedPair.rec.candidateModel} (Showing latest ${evidenceRows.length} of ${selectedPair.rec.sampleCount} samples)`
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
                <div className="flex items-center gap-2">
                  <Badge tone={ev.parityScore >= 85 ? 'success' : 'warn'}>
                    Parity {ev.parityScore}/100
                  </Badge>
                  <span className="font-mono text-[10px] text-text-muted">{ev.id}</span>
                </div>
                <span className="font-mono text-[11px] text-text-muted">
                  judge: {ev.judgeModel}
                </span>
              </div>
              {ev.judgeReason && <p className="mt-2 text-text-primary">{ev.judgeReason}</p>}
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
