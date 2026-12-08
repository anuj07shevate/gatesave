'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, ShieldAlert, Sparkles, Zap } from 'lucide-react';
import { formatMicroUsd } from '@gatesave/shared';
import { LatencyChart, SpendSavingsChart, type DailySeriesPoint } from '@/components/charts/MetricsCharts';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { EmptyState, ErrorState, SkeletonBlock } from '@/components/ui/States';
import { DataTable } from '@/components/ui/Table';

interface OverviewPayload {
  totalRequests: number;
  totalSpendMicroUsd: number;
  savedTotalMicroUsd: number;
  savedCacheMicroUsd: number;
  savedDowngradeMicroUsd: number;
  savedLoopMicroUsd: number;
  avgLatencyMs: number;
  cacheHits: number;
  downgradedCount: number;
  preventedLoops: number;
  dailySeries: DailySeriesPoint[];
  modelBreakdown: Array<{
    model: string;
    requests: number;
    spendMicroUsd: number;
    savedMicroUsd: number;
  }>;
}

export default function DashboardOverviewPage() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState<7 | 14 | 30>(7);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/dashboard/overview?days=${days}`, { cache: 'no-store' });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setData((await res.json()) as OverviewPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const cacheRatePct =
    data && data.totalRequests > 0
      ? Math.round((data.cacheHits / data.totalRequests) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-primary">Overview</h1>
          <p className="mt-1 text-xs text-text-muted">
            Real-time gateway spend, cache/downgrade savings, latency, and halted agent loops.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {([7, 14, 30] as const).map((windowDays) => (
            <Button
              key={windowDays}
              size="sm"
              variant={days === windowDays ? 'secondary' : 'ghost'}
              onClick={() => setDays(windowDays)}
            >
              {windowDays}d
            </Button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SkeletonBlock className="h-28" />
            <SkeletonBlock className="h-28" />
            <SkeletonBlock className="h-28" />
            <SkeletonBlock className="h-28" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <SkeletonBlock className="h-80" />
            <SkeletonBlock className="h-80" />
          </div>
        </div>
      )}

      {!loading && error && <ErrorState message={error} onRetry={load} />}

      {!loading && !error && data && data.totalRequests === 0 && (
        <EmptyState
          title="No gateway requests recorded yet"
          description="Send your first completion through POST /v1/chat/completions or open the Live Playground to test caching, auto-downgrade, and loop protection."
          action={
            <Link href="/dashboard/playground">
              <Button size="sm">Open Live Playground</Button>
            </Link>
          }
        />
      )}

      {!loading && !error && data && data.totalRequests > 0 && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Net Gateway Spend"
              value={formatMicroUsd(data.totalSpendMicroUsd)}
              delta={`${data.totalRequests} reqs`}
              deltaTone="info"
              deltaDirection="flat"
              hint={`Last ${days} days across active keys`}
              icon={<Activity className="h-3.5 w-3.5" strokeWidth={1.6} />}
              iconTone="steel"
            />
            <StatCard
              label="Total Saved"
              value={formatMicroUsd(data.savedTotalMicroUsd)}
              delta={`${cacheRatePct}% cached`}
              deltaTone="success"
              deltaDirection="up"
              hint={`Cache ${formatMicroUsd(data.savedCacheMicroUsd)} · Downgrades ${formatMicroUsd(data.savedDowngradeMicroUsd)} · Loops ${formatMicroUsd(data.savedLoopMicroUsd)}`}
              icon={<Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} />}
              iconTone="sunset"
            />
            <StatCard
              label="Avg Latency"
              value={`${data.avgLatencyMs} ms`}
              delta={`${data.downgradedCount} downgraded`}
              deltaTone="warn"
              deltaDirection="down"
              hint="Includes <20ms exact cache hits"
              icon={<Zap className="h-3.5 w-3.5" strokeWidth={1.6} />}
              iconTone="steel"
            />
            <StatCard
              label="Prevented Loops"
              value={String(data.preventedLoops)}
              delta={data.preventedLoops > 0 ? 'Active guard' : 'Clean'}
              deltaTone={data.preventedLoops > 0 ? 'danger' : 'neutral'}
              deltaDirection="flat"
              hint="Halted via repeat & session cap"
              icon={<ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.6} />}
              iconTone="sunset"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Daily Spend vs. Savings</CardTitle>
                  <CardDescription>
                    Sunset orange shows dollars saved; steel blue shows billed upstream spend.
                  </CardDescription>
                </div>
                <Badge tone="success">USD</Badge>
              </CardHeader>
              <SpendSavingsChart data={data.dailySeries} />
            </Card>

            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Average Gateway Latency</CardTitle>
                  <CardDescription>
                    End-to-end proxy response time including cache hits.
                  </CardDescription>
                </div>
                <Badge tone="info">ms</Badge>
              </CardHeader>
              <LatencyChart data={data.dailySeries} />
            </Card>
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-text-primary">Model Breakdown</h2>
            <DataTable
              ariaLabel="Model breakdown"
              rows={data.modelBreakdown}
              rowKey={(row) => row.model}
              columns={[
                {
                  key: 'model',
                  header: 'Model',
                  render: (row) => <span className="font-mono text-xs">{row.model}</span>,
                },
                {
                  key: 'requests',
                  header: 'Requests',
                  align: 'right',
                  render: (row) => (
                    <span className="font-mono tabular-nums">{row.requests.toLocaleString()}</span>
                  ),
                },
                {
                  key: 'spend',
                  header: 'Spend',
                  align: 'right',
                  render: (row) => (
                    <span className="font-mono tabular-nums">
                      {formatMicroUsd(row.spendMicroUsd, 4)}
                    </span>
                  ),
                },
                {
                  key: 'saved',
                  header: 'Saved',
                  align: 'right',
                  render: (row) => (
                    <span className="font-mono text-accent-text tabular-nums">
                      {formatMicroUsd(row.savedMicroUsd, 4)}
                    </span>
                  ),
                },
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}
