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

export default function PlaygroundPage() {
  const [model, setModel] = useState('mock-pro');
  const [prompt, setPrompt] = useState(
    'Draft a concise incident summary for a 503 upstream spike mitigated by failover.',
  );
  const [temperature, setTemperature] = useState(0);
  const [customerId, setCustomerId] = useState('cust_acme');
  const [sessionId, setSessionId] = useState('sess_playground_1');
  const [simulateFailover, setSimulateFailover] = useState(false);
  const [simulateBudgetCap, setSimulateBudgetCap] = useState(false);
  const [simulateLoop, setSimulateLoop] = useState(false);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PlaygroundResponse | null>(null);
  const [recentTrace, setRecentTrace] = useState<RequestLogRow[]>([]);

  const fetchTrace = useCallback(async () => {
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
    }, 2500);
    return () => clearInterval(timer);
  }, [fetchTrace]);

  async function sendOnce(overrides?: { sessionId?: string }) {
    const res = await fetch('/api/dashboard/playground', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt,
        temperature,
        customerId,
        sessionId: overrides?.sessionId ?? sessionId,
        routeKey: 'support-triage',
        simulateFailover,
        simulateBudgetCap,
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
      if (simulateLoop) {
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
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-text-primary">
          Live Playground
        </h1>
        <p className="mt-1 text-xs text-text-muted">
          Requests are forwarded server-side through the Hono proxy using a server-managed virtual
          key. Toggle simulations below and watch the live request trace update.
        </p>
      </div>

      {error && <ErrorState title="Playground request error" message={error} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Request Builder</CardTitle>
              <CardDescription>
                Set temperature to 0 to test &lt;20ms exact cache hits on repeat sends.
              </CardDescription>
            </div>
          </CardHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Model</label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="h-9 w-full truncate rounded-lg border border-border-subtle bg-bg-base px-2.5 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
                >
                  <option value="mock-pro">mock-pro ($5 / $15 per 1M)</option>
                  <option value="mock-standard">mock-standard ($2.50 / $10)</option>
                  <option value="mock-mini">mock-mini ($0.15 / $0.60)</option>
                </select>
              </div>
              <div>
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
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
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
              <div className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Gateway Simulations
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={simulateFailover ? 'primary' : 'secondary'}
                  onClick={() => setSimulateFailover((v) => !v)}
                >
                  <Zap className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Failover (503 -&gt; backup)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={simulateBudgetCap ? 'primary' : 'secondary'}
                  onClick={() => setSimulateBudgetCap((v) => !v)}
                >
                  <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Budget-Cap Downgrade
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={simulateLoop ? 'danger' : 'secondary'}
                  onClick={() => setSimulateLoop((v) => !v)}
                >
                  <Repeat className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Loop-Breaker (6x burst)
                </Button>
              </div>
            </div>

            <Button type="submit" size="lg" loading={running} className="w-full">
              <Play className="h-4 w-4" strokeWidth={1.75} />
              {simulateLoop ? 'Run 6x Loop Burst' : 'Send Through GateSave Proxy'}
            </Button>
          </form>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Proxy Response</CardTitle>
                <CardDescription>
                  Status, gateway response headers, and OpenAI-compatible JSON payload.
                </CardDescription>
              </div>
              {result && (
                <div className="flex items-center gap-2">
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
              <div className="space-y-3">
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
                <pre className="max-h-64 overflow-auto rounded-lg border border-border-subtle bg-bg-base p-3 font-mono text-[11px] leading-relaxed text-text-primary">
                  {JSON.stringify(result.body, null, 2)}
                </pre>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Live Request Trace</CardTitle>
                <CardDescription>Polls recent proxy telemetry every 2.5s.</CardDescription>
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
                    <div className="flex items-center gap-2.5 min-w-0">
                      <StatusBadge status={row.status} />
                      <span className="truncate font-mono text-text-primary">
                        {row.actualModel}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[11px] text-text-muted tabular-nums shrink-0">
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
