'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Play, Repeat, ShieldAlert, Zap } from 'lucide-react';
import { formatMicroUsd } from '@gatesave/shared';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/States';
import { StatusBadge } from '@/components/ui/StatusBadge';
import type { RequestLogRow } from '../logs/page';

interface PlaygroundResponse {
  statusCode: number;
  latencyMs: number;
  headers: {
    cache: string | null;
    downgraded: string | null;
    originalModel: string | null;
    failover: string | null;
    requestId: string | null;
  };
  body: Record<string, unknown>;
}

type SimulationMode = 'none' | 'failover' | 'budget' | 'loop';

export default function PlaygroundPage() {
  const [isDemo, setIsDemo] = useState(true);
  const [model, setModel] = useState('mock-pro');
  const [prompt, setPrompt] = useState(
    'Draft a concise incident summary for a 503 upstream spike mitigated by failover.',
  );
  const [temperature, setTemperature] = useState(0);
  const [customerId, setCustomerId] = useState('cust_acme');
  const [sessionId, setSessionId] = useState('sess_playground_1');
  const [simMode, setSimMode] = useState<SimulationMode>('none');

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PlaygroundResponse | null>(null);
  const [recentTrace, setRecentTrace] = useState<RequestLogRow[]>([]);

  useEffect(() => {
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((me: { org?: { isDemo?: boolean } } | null) => {
        if (me?.org) setIsDemo(Boolean(me.org.isDemo));
      })
      .catch(() => {});
  }, []);

  const fetchTrace = useCallback(async () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      const res = await fetch('/api/dashboard/logs?limit=8', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as { logs?: RequestLogRow[] };
      if (json.logs) setRecentTrace(json.logs);
    } catch {
      // Non-blocking poll
    }
  }, []);

  useEffect(() => {
    void fetchTrace();
    const timer = setInterval(() => {
      void fetchTrace();
    }, 3000);
    return () => clearInterval(timer);
  }, [fetchTrace]);

  async function sendOnce(overrides?: { sessionId?: string }) {
    const res = await fetch('/api/dashboard/playground', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gatesave-csrf': '1' },
      body: JSON.stringify({
        model,
        prompt,
        temperature,
        customerId,
        sessionId: overrides?.sessionId ?? sessionId,
        routeKey: 'playground',
        simulateFailover: simMode === 'failover',
        simulateBudgetCap: simMode === 'budget',
      }),
    });
    const json = (await res.json()) as PlaygroundResponse & { error?: string };
    if (!res.ok) {
      throw new Error(json.error ?? `HTTP ${res.status}`);
    }
    return json;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setRunning(true);
    setError(null);
    try {
      if (simMode === 'loop') {
        const burstSession = `loop_demo_${Date.now()}`;
        let lastRes: PlaygroundResponse | null = null;
        for (let i = 0; i < 6; i += 1) {
          lastRes = await sendOnce({ sessionId: burstSession });
        }
        setResult(lastRes);
      } else {
        const res = await sendOnce();
        setResult(res);
      }
      await fetchTrace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Playground request failed');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-text-primary">
          Live Playground
        </h1>
        <p className="mt-1 text-xs text-text-muted">
          Requests are forwarded server-side through the GateSave proxy using a server-managed
          virtual key. Select a simulation mode below and watch the live request trace update.
        </p>
      </div>

      {error && <ErrorState title="Playground request error" message={error} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <div>
              <CardTitle>Request Builder</CardTitle>
              <CardDescription>
                Send the same prompt twice at temperature 0 to verify $0 exact cache hits.
              </CardDescription>
            </div>
          </CardHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-text-muted">Model</label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-2.5 pr-7 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
                >
                  <option value="mock-pro">mock-pro · $5 / $15</option>
                  <option value="mock-standard">mock-standard · $2.50 / $10</option>
                  <option value="mock-mini">mock-mini · $0.15 / $0.60</option>
                  {!isDemo && (
                    <>
                      <option value="gpt-4o">gpt-4o · BYOK</option>
                      <option value="gpt-4o-mini">gpt-4o-mini · BYOK</option>
                      <option value="claude-sonnet-4-5">claude-sonnet-4-5 · BYOK</option>
                      <option value="gemini-2.5-flash">gemini-2.5-flash · BYOK</option>
                    </>
                  )}
                </select>
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-text-muted">
                  Temperature
                </label>
                <select
                  value={String(temperature)}
                  onChange={(e) => setTemperature(Number(e.target.value))}
                  className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-2.5 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
                >
                  <option value="0">0 (Exact cache enabled)</option>
                  <option value="0.7">0.7 (Uncached)</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">
                  x-customer-id
                </label>
                <input
                  type="text"
                  value={simMode === 'budget' ? 'cust_playground_cap' : customerId}
                  disabled={simMode === 'budget'}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary focus:border-accent focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">
                  x-session-id
                </label>
                <input
                  type="text"
                  value={sessionId}
                  onChange={(e) => setSessionId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Prompt</label>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="w-full rounded-lg border border-border-subtle bg-bg-base p-3 text-xs text-text-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div className="space-y-2 rounded-lg border border-border-subtle bg-bg-base/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Gateway Simulation Mode
                </span>
                {simMode !== 'none' && (
                  <button
                    type="button"
                    onClick={() => setSimMode('none')}
                    className="text-[11px] text-text-muted hover:text-text-primary"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={simMode === 'failover' ? 'primary' : 'secondary'}
                  onClick={() => setSimMode((m) => (m === 'failover' ? 'none' : 'failover'))}
                  className="group"
                >
                  <span className="icon-pop-glow-aqua inline-flex h-5 w-5 items-center justify-center">
                    <Zap className="h-3 w-3" strokeWidth={1.6} />
                  </span>
                  Failover (503 -&gt; backup)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={simMode === 'budget' ? 'primary' : 'secondary'}
                  onClick={() => setSimMode((m) => (m === 'budget' ? 'none' : 'budget'))}
                  className="group"
                >
                  <span className="icon-pop-glow inline-flex h-5 w-5 items-center justify-center">
                    <ShieldAlert className="h-3 w-3" strokeWidth={1.6} />
                  </span>
                  Budget-Cap Downgrade
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={simMode === 'loop' ? 'danger' : 'secondary'}
                  onClick={() => setSimMode((m) => (m === 'loop' ? 'none' : 'loop'))}
                  className="group"
                >
                  <span className="icon-pop-glow inline-flex h-5 w-5 items-center justify-center">
                    <Repeat className="h-3 w-3" strokeWidth={1.6} />
                  </span>
                  Loop-Breaker (6x burst)
                </Button>
              </div>
            </div>

            <Button type="submit" size="lg" loading={running} className="w-full">
              <Play className="h-4 w-4" strokeWidth={1.75} />
              {simMode === 'loop' ? 'Run 6x Loop Burst' : 'Send Through GateSave Proxy'}
            </Button>
          </form>
        </Card>

        <div className="min-w-0 space-y-4">
          <Card className="min-w-0">
            <CardHeader>
              <div>
                <CardTitle>Proxy Response</CardTitle>
                <CardDescription>
                  Status, gateway response headers, and OpenAI-compatible JSON payload.
                </CardDescription>
              </div>
              {result && (
                <div className="flex items-center gap-2 shrink-0">
                  <Badge tone={result.statusCode < 400 ? 'success' : 'danger'}>
                    HTTP {result.statusCode}
                  </Badge>
                  <span className="font-mono text-xs text-text-muted tabular-nums">
                    {result.latencyMs} ms
                  </span>
                </div>
              )}
            </CardHeader>

            {!result ? (
              <p className="py-6 text-center text-xs text-text-muted">
                Send a prompt on the left to inspect gateway headers and response payload.
              </p>
            ) : (
              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap gap-2">
                  {result.headers.cache && (
                    <Badge tone={result.headers.cache === 'HIT' ? 'success' : 'neutral'}>
                      cache: {result.headers.cache}
                    </Badge>
                  )}
                  {result.headers.downgraded === 'true' && (
                    <Badge tone="warn">
                      downgraded from {result.headers.originalModel}
                    </Badge>
                  )}
                  {result.headers.failover === 'true' && (
                    <Badge tone="info">failover triggered</Badge>
                  )}
                </div>
                <pre className="max-h-64 w-full overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border-subtle bg-bg-base p-3 font-mono text-[11px] leading-relaxed text-text-primary">
                  {JSON.stringify(result.body, null, 2)}
                </pre>
              </div>
            )}
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <div>
                <CardTitle>Live Request Trace</CardTitle>
                <CardDescription>Polls recent proxy telemetry every 3s.</CardDescription>
              </div>
            </CardHeader>
            {recentTrace.length === 0 ? (
              <p className="text-xs text-text-muted">No recent trace events yet.</p>
            ) : (
              <div className="space-y-2">
                {recentTrace.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-base/70 px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <StatusBadge status={row.status} />
                      <span className="truncate font-mono text-text-primary">
                        {row.actualModel}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] text-text-muted tabular-nums">
                      <span>{row.latencyMs}ms</span>
                      <span>{formatMicroUsd(row.costMicroUsd, 4)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
