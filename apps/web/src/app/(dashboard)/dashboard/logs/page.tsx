'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatMicroUsd, type ProviderId, type RequestStatus } from '@gatesave/shared';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState, ErrorState, SkeletonBlock } from '@/components/ui/States';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { DataTable } from '@/components/ui/Table';

export interface RequestLogRow {
  id: string;
  customerId: string | null;
  sessionId: string | null;
  routeKey: string | null;
  requestedModel: string;
  actualModel: string;
  provider: ProviderId;
  statusCode: number;
  status: RequestStatus;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  costMicroUsd: number;
  originalCostMicroUsd: number;
  savedMicroUsd: number;
  costEstimated: boolean;
  cacheHit: boolean;
  downgraded: boolean;
  failoverUsed: boolean;
  streamed: boolean;
  errorMessage: string | null;
  requestHash: string | null;
  promptBody: string | null;
  responseBody: string | null;
  createdAt: string;
}

interface LogsPayload {
  logs: RequestLogRow[];
}

export default function RequestLogsPage() {
  const [logs, setLogs] = useState<RequestLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [modelFilter, setModelFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [selected, setSelected] = useState<RequestLogRow | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (statusFilter !== 'all') params.set('status', statusFilter);
        if (modelFilter.trim()) params.set('model', modelFilter.trim());
        if (customerFilter.trim()) params.set('customerId', customerFilter.trim());
        const res = await fetch(`/api/dashboard/logs?${params.toString()}`, {
          cache: 'no-store',
          signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const json = (await res.json()) as LogsPayload;
        setLogs(json.logs);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load request logs');
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, modelFilter, customerFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void load(controller.signal);
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load]);

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-text-primary">
            Request Logs
          </h1>
          <p className="mt-1 text-xs text-text-muted">
            Click any row to inspect gateway routing, cost delta, and trace metadata.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-border-subtle bg-bg-surface p-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="h-9 rounded-lg border border-border-subtle bg-bg-base px-3 text-xs text-text-primary focus:border-accent focus:outline-none"
        >
          <option value="all">All statuses</option>
          <option value="ok">OK</option>
          <option value="cache_hit">Cache Hit</option>
          <option value="downgraded">Downgraded</option>
          <option value="failover">Failover</option>
          <option value="loop_halted">Loop Halted</option>
          <option value="budget_blocked">Budget Cap</option>
          <option value="error">Error</option>
        </select>

        <input
          type="text"
          value={modelFilter}
          onChange={(e) => setModelFilter(e.target.value)}
          placeholder="Filter by model (e.g. mock-mini)"
          aria-label="Filter by model"
          className="h-9 min-w-[200px] flex-1 rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary placeholder:text-text-muted/60 focus:border-accent focus:outline-none"
        />

        <input
          type="text"
          value={customerFilter}
          onChange={(e) => setCustomerFilter(e.target.value)}
          placeholder="Filter by x-customer-id"
          aria-label="Filter by customer ID"
          className="h-9 min-w-[180px] flex-1 rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary placeholder:text-text-muted/60 focus:border-accent focus:outline-none"
        />
      </div>

      {loading && <SkeletonBlock className="h-72" />}

      {!loading && error && <ErrorState message={error} onRetry={() => void load()} />}

      {!loading && !error && logs.length === 0 && (
        <EmptyState
          title="No matching request logs"
          description="Try clearing your filters or send a test completion from the Live Playground."
        />
      )}

      {!loading && !error && logs.length > 0 && (
        <DataTable
          ariaLabel="Gateway request logs"
          rows={logs}
          rowKey={(r) => r.id}
          onRowClick={(r) => setSelected(r)}
          columns={[
            {
              key: 'time',
              header: 'Time',
              render: (r) => (
                <span className="font-mono text-xs text-text-muted tabular-nums">
                  {new Date(r.createdAt).toLocaleTimeString()}
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (r) => <StatusBadge status={r.status} />,
            },
            {
              key: 'model',
              header: 'Model',
              render: (r) => (
                <div className="font-mono text-xs">
                  <span>{r.actualModel}</span>
                  {r.actualModel !== r.requestedModel && (
                    <span className="ml-1.5 text-[11px] text-warn-text">
                      (from {r.requestedModel})
                    </span>
                  )}
                </div>
              ),
            },
            {
              key: 'customer',
              header: 'Customer',
              render: (r) => (
                <span className="font-mono text-xs text-text-muted">
                  {r.customerId ?? '—'}
                </span>
              ),
            },
            {
              key: 'latency',
              header: 'Latency',
              align: 'right',
              render: (r) => (
                <span className="font-mono text-xs tabular-nums">{r.latencyMs} ms</span>
              ),
            },
            {
              key: 'cost',
              header: 'Cost',
              align: 'right',
              render: (r) => (
                <span className="font-mono text-xs tabular-nums">
                  {formatMicroUsd(r.costMicroUsd, 4)}
                </span>
              ),
            },
            {
              key: 'saved',
              header: 'Saved',
              align: 'right',
              render: (r) => (
                <span className="font-mono text-xs text-accent-text tabular-nums">
                  {r.savedMicroUsd > 0 ? formatMicroUsd(r.savedMicroUsd, 4) : '—'}
                </span>
              ),
            },
          ]}
        />
      )}

      <Drawer
        open={selected !== null}
        onClose={() => setSelected(null)}
        title="Request Trace Inspection"
        subtitle={selected?.id}
      >
        {selected && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selected.status} />
              <Badge tone="info">HTTP {selected.statusCode}</Badge>
              <Badge tone="neutral">{selected.provider}</Badge>
              {selected.streamed && <Badge tone="info">SSE Stream</Badge>}
              {selected.costEstimated && <Badge tone="warn">Estimated Usage</Badge>}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-border-subtle bg-bg-base/70 p-3.5 font-mono">
              <div>
                <div className="text-[11px] text-text-muted">Requested Model</div>
                <div className="mt-0.5 text-text-primary">{selected.requestedModel}</div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">Actual Model</div>
                <div className="mt-0.5 text-text-primary">{selected.actualModel}</div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">Tokens (In / Out)</div>
                <div className="mt-0.5 text-text-primary tabular-nums">
                  {selected.promptTokens} / {selected.completionTokens}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">Cost / Saved</div>
                <div className="mt-0.5 text-text-primary tabular-nums">
                  {formatMicroUsd(selected.costMicroUsd, 4)} /{' '}
                  <span className="text-accent-text">{formatMicroUsd(selected.savedMicroUsd, 4)}</span>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Structured Metadata JSON
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-border-subtle bg-bg-base p-3.5 font-mono text-[11px] leading-relaxed text-text-primary">
                {JSON.stringify(
                  {
                    id: selected.id,
                    routeKey: selected.routeKey,
                    customerId: selected.customerId,
                    sessionId: selected.sessionId,
                    provider: selected.provider,
                    requestedModel: selected.requestedModel,
                    actualModel: selected.actualModel,
                    status: selected.status,
                    statusCode: selected.statusCode,
                    latencyMs: selected.latencyMs,
                    cacheHit: selected.cacheHit,
                    downgraded: selected.downgraded,
                    failoverUsed: selected.failoverUsed,
                    costEstimated: selected.costEstimated,
                    errorMessage: selected.errorMessage,
                    requestHash: selected.requestHash,
                    bodiesStored: Boolean(selected.promptBody || selected.responseBody),
                  },
                  null,
                  2,
                )}
              </pre>
            </div>

            {(selected.promptBody || selected.responseBody) && (
              <div className="space-y-3">
                {selected.promptBody && (
                  <div>
                    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                      Stored Prompt (Opt-In)
                    </div>
                    <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-border-subtle bg-bg-base p-3 font-mono text-[11px] text-text-primary">
                      {selected.promptBody}
                    </pre>
                  </div>
                )}
                {selected.responseBody && (
                  <div>
                    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                      Stored Response (Opt-In)
                    </div>
                    <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-border-subtle bg-bg-base p-3 font-mono text-[11px] text-text-primary">
                      {selected.responseBody}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
