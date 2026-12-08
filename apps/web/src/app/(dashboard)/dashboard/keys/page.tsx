'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, Check, Plus, Trash2 } from 'lucide-react';
import { formatMicroUsd, MODEL_PRICING, type ProviderId } from '@gatesave/shared';
import { DeleteOrgDangerZone } from '@/components/dashboard/DeleteOrgDangerZone';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState, ErrorState, SkeletonBlock } from '@/components/ui/States';
import { DataTable } from '@/components/ui/Table';

interface VirtualKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  rateLimitRpm: number;
  isActive: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

interface ProviderKeyItem {
  id: string;
  provider: ProviderId;
  label: string;
  keyLast4: string;
  keyVersion: number;
  isActive: boolean;
}

interface OrgSettings {
  id: string;
  name: string;
  isDemo: boolean;
  storeBodies: boolean;
  loopMaxRepeats: number;
  loopWindowSeconds: number;
  loopSessionCapMicroUsd: number;
}

interface CustomerBudgetItem {
  id: string;
  customerId: string;
  monthlyLimitMicroUsd: number;
  hardLimitMicroUsd: number;
  downgradeModel: string | null;
  currentMonthSpendMicroUsd: number;
  budgetMonth: string;
  downgradedCount: number;
}

export default function KeysAndBudgetsPage() {
  const [org, setOrg] = useState<OrgSettings | null>(null);
  const [vKeys, setVKeys] = useState<VirtualKeyItem[]>([]);
  const [pKeys, setPKeys] = useState<ProviderKeyItem[]>([]);
  const [budgets, setBudgets] = useState<CustomerBudgetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Forms
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyRpm, setNewKeyRpm] = useState('120');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [providerName, setProviderName] = useState<ProviderId>('openai');
  const [providerLabel, setProviderLabel] = useState('');
  const [providerApiKey, setProviderApiKey] = useState('');

  const [customerId, setCustomerId] = useState('');
  const [softLimitUsd, setSoftLimitUsd] = useState('5.00');
  const [hardLimitUsd, setHardLimitUsd] = useState('10.00');
  const [downgradeModel, setDowngradeModel] = useState('');

  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [keysRes, budRes] = await Promise.all([
        fetch('/api/dashboard/keys', { cache: 'no-store' }),
        fetch('/api/dashboard/budgets', { cache: 'no-store' }),
      ]);
      if (!keysRes.ok) throw new Error(`Keys API error: HTTP ${keysRes.status}`);
      if (!budRes.ok) throw new Error(`Budgets API error: HTTP ${budRes.status}`);

      const keysJson = (await keysRes.json()) as {
        org: OrgSettings | null;
        virtualKeys: VirtualKeyItem[];
        providerKeys: ProviderKeyItem[];
      };
      const budJson = (await budRes.json()) as { budgets: CustomerBudgetItem[] };

      setOrg(keysJson.org);
      setVKeys(keysJson.virtualKeys);
      setPKeys(keysJson.providerKeys);
      setBudgets(budJson.budgets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load keys and budgets');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreateVirtualKey(e: FormEvent) {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const res = await fetch('/api/dashboard/keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'virtual_key',
          name: newKeyName.trim(),
          rateLimitRpm: Number.parseInt(newKeyRpm, 10) || 60,
        }),
      });
      const json = (await res.json()) as { rawKey?: string; error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setCreatedRawKey(json.rawKey ?? null);
      setNewKeyName('');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create key');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevokeVirtualKey(id: string) {
    setActionError(null);
    const res = await fetch(`/api/dashboard/keys?kind=virtual_key&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      setActionError('Unable to revoke virtual key.');
      return;
    }
    await load();
  }

  async function handleSaveProviderKey(e: FormEvent) {
    e.preventDefault();
    if (!providerLabel.trim() || !providerApiKey.trim()) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const res = await fetch('/api/dashboard/keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'provider_key',
          provider: providerName,
          label: providerLabel.trim(),
          apiKey: providerApiKey.trim(),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setProviderLabel('');
      setProviderApiKey('');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save provider key');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpsertBudget(e: FormEvent) {
    e.preventDefault();
    if (!customerId.trim()) return;
    const softMicro = Math.max(0, Math.round(Number.parseFloat(softLimitUsd || '0') * 1_000_000));
    const hardMicro = Math.max(
      softMicro,
      Math.round(Number.parseFloat(hardLimitUsd || '0') * 1_000_000),
    );
    setSubmitting(true);
    setActionError(null);
    try {
      const res = await fetch('/api/dashboard/budgets', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          customerId: customerId.trim(),
          monthlyLimitMicroUsd: softMicro,
          hardLimitMicroUsd: hardMicro,
          downgradeModel: downgradeModel.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setCustomerId('');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save customer budget');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStoreBodies() {
    if (!org) return;
    setActionError(null);
    const res = await fetch('/api/dashboard/keys', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ storeBodies: !org.storeBodies }),
    });
    if (res.ok) {
      await load();
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-text-primary">
          Virtual Keys &amp; Customer Budgets
        </h1>
        <p className="mt-1 text-xs text-text-muted">
          Manage proxy virtual keys, encrypted BYOK provider credentials, and UTC monthly customer
          caps.
        </p>
      </div>

      {actionError && <ErrorState title="Action failed" message={actionError} />}

      {loading && (
        <div className="space-y-4">
          <SkeletonBlock className="h-52" />
          <SkeletonBlock className="h-52" />
        </div>
      )}

      {!loading && error && <ErrorState message={error} onRetry={load} />}

      {!loading && !error && (
        <>
          {/* Virtual Keys */}
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Proxy Virtual Keys</CardTitle>
                <CardDescription>
                  SHA-256 hashed at rest. Send as Authorization: Bearer gs_live_...
                </CardDescription>
              </div>
            </CardHeader>

            {createdRawKey && (
              <div className="mb-4 flex flex-col justify-between gap-3 rounded-lg border border-accent/40 bg-accent/10 p-3 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-accent">
                    Copy your new virtual key now — it will not be shown again:
                  </p>
                  <p className="mt-1 truncate font-mono text-xs text-text-primary">
                    {createdRawKey}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard.writeText(createdRawKey);
                    setCopiedKey(true);
                    setTimeout(() => setCopiedKey(false), 1800);
                  }}
                >
                  {copiedKey ? (
                    <Check className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                  )}
                  {copiedKey ? 'Copied' : 'Copy'}
                </Button>
              </div>
            )}

            <form onSubmit={handleCreateVirtualKey} className="mb-4 flex flex-wrap gap-2">
              <input
                type="text"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="Key name (e.g. prod-backend)"
                aria-label="New virtual key name"
                className="h-9 flex-1 min-w-[180px] rounded-lg border border-border-subtle bg-bg-base px-3 text-xs text-text-primary placeholder:text-text-faint focus:border-accent focus:outline-none"
              />
              <input
                type="number"
                value={newKeyRpm}
                onChange={(e) => setNewKeyRpm(e.target.value)}
                min={1}
                max={10000}
                aria-label="Rate limit RPM"
                className="h-9 w-28 rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
              />
              <Button type="submit" size="md" loading={submitting}>
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                Create Key
              </Button>
            </form>

            {vKeys.length === 0 ? (
              <EmptyState
                title="No virtual keys"
                description="Create a virtual key to authenticate requests to POST /v1/chat/completions."
              />
            ) : (
              <DataTable
                ariaLabel="Virtual keys"
                rows={vKeys}
                rowKey={(r) => r.id}
                columns={[
                  {
                    key: 'name',
                    header: 'Name',
                    render: (r) => <span className="font-medium">{r.name}</span>,
                  },
                  {
                    key: 'prefix',
                    header: 'Prefix',
                    render: (r) => (
                      <span className="font-mono text-xs text-text-muted">{r.keyPrefix}...</span>
                    ),
                  },
                  {
                    key: 'rpm',
                    header: 'Rate Limit',
                    align: 'right',
                    render: (r) => (
                      <span className="font-mono text-xs tabular-nums">{r.rateLimitRpm} RPM</span>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (r) => (
                      <Badge tone={r.isActive ? 'success' : 'neutral'}>
                        {r.isActive ? 'Active' : 'Revoked'}
                      </Badge>
                    ),
                  },
                  {
                    key: 'actions',
                    header: '',
                    align: 'right',
                    render: (r) =>
                      r.isActive ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleRevokeVirtualKey(r.id)}
                          aria-label={`Revoke ${r.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger" strokeWidth={1.5} />
                        </Button>
                      ) : null,
                  },
                ]}
              />
            )}
          </Card>

          {/* Customer Budgets */}
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Per-Customer UTC Monthly Budgets</CardTitle>
                <CardDescription>
                  Pass x-customer-id header. Soft cap triggers auto-downgrade; hard cap returns
                  HTTP 402.
                </CardDescription>
              </div>
            </CardHeader>

            <form onSubmit={handleUpsertBudget} className="mb-4 grid gap-2 sm:grid-cols-5">
              <input
                type="text"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                placeholder="x-customer-id"
                aria-label="Customer ID"
                className="h-9 rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary placeholder:text-text-faint focus:border-accent focus:outline-none"
              />
              <input
                type="number"
                step="0.01"
                value={softLimitUsd}
                onChange={(e) => setSoftLimitUsd(e.target.value)}
                placeholder="Soft cap ($)"
                aria-label="Soft monthly cap USD"
                className="h-9 rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
              />
              <input
                type="number"
                step="0.01"
                value={hardLimitUsd}
                onChange={(e) => setHardLimitUsd(e.target.value)}
                placeholder="Hard cap ($)"
                aria-label="Hard monthly cap USD"
                className="h-9 rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
              />
              <select
                value={downgradeModel}
                onChange={(e) => setDowngradeModel(e.target.value)}
                aria-label="Downgrade model override"
                className="h-9 rounded-lg border border-border-subtle bg-bg-base px-2.5 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
              >
                <option value="">Default downgrade map</option>
                {Object.keys(MODEL_PRICING).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <Button type="submit" size="md" loading={submitting}>
                Save Budget
              </Button>
            </form>

            {budgets.length === 0 ? (
              <EmptyState
                title="No customer budgets configured"
                description="Add a customer ID above to enforce soft auto-downgrade and hard spending limits."
              />
            ) : (
              <DataTable
                ariaLabel="Customer budgets"
                rows={budgets}
                rowKey={(b) => b.id}
                columns={[
                  {
                    key: 'customer',
                    header: 'Customer ID',
                    render: (b) => <span className="font-mono text-xs">{b.customerId}</span>,
                  },
                  {
                    key: 'spend',
                    header: 'Month Spend',
                    align: 'right',
                    render: (b) => (
                      <span className="font-mono text-xs tabular-nums">
                        {formatMicroUsd(b.currentMonthSpendMicroUsd, 4)}
                      </span>
                    ),
                  },
                  {
                    key: 'soft',
                    header: 'Soft Cap',
                    align: 'right',
                    render: (b) => (
                      <span className="font-mono text-xs text-warn tabular-nums">
                        {formatMicroUsd(b.monthlyLimitMicroUsd)}
                      </span>
                    ),
                  },
                  {
                    key: 'hard',
                    header: 'Hard Cap',
                    align: 'right',
                    render: (b) => (
                      <span className="font-mono text-xs text-danger tabular-nums">
                        {formatMicroUsd(b.hardLimitMicroUsd)}
                      </span>
                    ),
                  },
                  {
                    key: 'downgrades',
                    header: 'Downgrades',
                    align: 'right',
                    render: (b) => (
                      <Badge tone={b.downgradedCount > 0 ? 'warn' : 'neutral'}>
                        {b.downgradedCount}
                      </Badge>
                    ),
                  },
                ]}
              />
            )}
          </Card>

          {/* Provider Keys & Privacy */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>BYOK Provider Credentials</CardTitle>
                  <CardDescription>
                    Encrypted with AES-256-GCM. Demo organizations are restricted to Mock Provider.
                  </CardDescription>
                </div>
              </CardHeader>

              {org?.isDemo ? (
                <div className="rounded-lg border border-warn/30 bg-warn/10 p-3 text-xs text-warn">
                  Demo organization uses the built-in zero-cost Mock Provider only. External
                  provider keys are disabled in demo mode.
                </div>
              ) : (
                <form onSubmit={handleSaveProviderKey} className="mb-4 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      value={providerName}
                      onChange={(e) => setProviderName(e.target.value as ProviderId)}
                      aria-label="Provider"
                      className="h-9 rounded-lg border border-border-subtle bg-bg-base px-2.5 text-xs text-text-primary focus:border-accent focus:outline-none"
                    >
                      <option value="openai">OpenAI</option>
                      <option value="anthropic">Anthropic</option>
                      <option value="gemini">Gemini</option>
                    </select>
                    <input
                      type="text"
                      value={providerLabel}
                      onChange={(e) => setProviderLabel(e.target.value)}
                      placeholder="Label (e.g. prod-openai)"
                      aria-label="Provider key label"
                      className="h-9 rounded-lg border border-border-subtle bg-bg-base px-3 text-xs text-text-primary focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={providerApiKey}
                      onChange={(e) => setProviderApiKey(e.target.value)}
                      placeholder="Paste provider API key"
                      aria-label="Provider API key"
                      className="h-9 flex-1 rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary focus:border-accent focus:outline-none"
                    />
                    <Button type="submit" size="md" loading={submitting}>
                      Save
                    </Button>
                  </div>
                </form>
              )}

              {pKeys.length > 0 && (
                <div className="mt-4 space-y-2">
                  {pKeys.map((pk) => (
                    <div
                      key={pk.id}
                      className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-base/60 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Badge tone="info">{pk.provider}</Badge>
                        <span>{pk.label}</span>
                      </div>
                      <span className="font-mono text-text-muted">****{pk.keyLast4}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Privacy &amp; Loop Guardrails</CardTitle>
                  <CardDescription>
                    Prompt and response storage is off by default.
                  </CardDescription>
                </div>
              </CardHeader>
              {org && (
                <div className="space-y-4 text-xs">
                  <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-base/60 p-3">
                    <div>
                      <div className="font-medium text-text-primary">
                        Store prompt &amp; response bodies
                      </div>
                      <div className="text-text-muted">
                        Metadata only by default; opt-in per organization.
                      </div>
                    </div>
                    <Button
                      variant={org.storeBodies ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => void handleToggleStoreBodies()}
                    >
                      {org.storeBodies ? 'Enabled' : 'Disabled'}
                    </Button>
                  </div>

                  <div className="grid grid-cols-3 gap-3 rounded-lg border border-border-subtle bg-bg-base/60 p-3 font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] text-text-muted">Max Repeats</div>
                      <div className="mt-1 text-sm text-text-primary">{org.loopMaxRepeats}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-text-muted">Window</div>
                      <div className="mt-1 text-sm text-text-primary">
                        {org.loopWindowSeconds}s
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-text-muted">Session Cap</div>
                      <div className="mt-1 text-sm text-text-primary">
                        {formatMicroUsd(org.loopSessionCapMicroUsd)}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </Card>
          </div>

          {org && <DeleteOrgDangerZone orgName={org.name} isDemo={org.isDemo} />}
        </>
      )}
    </div>
  );
}
