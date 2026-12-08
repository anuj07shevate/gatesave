'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

export function DeleteOrgDangerZone({
  orgName,
  isDemo,
}: {
  orgName: string;
  isDemo: boolean;
}) {
  const router = useRouter();
  const [tooltipVisible, setTooltipVisible] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dialogOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        setDialogOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialogOpen, loading]);

  const exactMatch = confirmInput === orgName;

  async function handleConfirmDelete(e: FormEvent) {
    e.preventDefault();
    if (!exactMatch || isDemo) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/dashboard/organization', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'x-gatesave-csrf': '1',
        },
        body: JSON.stringify({ confirmOrgName: confirmInput }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        redirectTo?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      router.push(json.redirectTo ?? '/?notice=org-deleted');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete organization');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Card className="border-danger/50">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-danger-text">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              Danger Zone — Delete Organization
            </div>
            <p className="text-xs text-text-muted">
              Permanently hard-delete <span className="font-mono text-text-primary">{orgName}</span>{' '}
              and all virtual keys, encrypted provider keys, budgets, routing rules, request logs,
              shadow evaluations, loop events, and user accounts.
            </p>
          </div>

          <div className="relative inline-block shrink-0">
            <Button
              type="button"
              variant="danger"
              size="md"
              aria-disabled={isDemo ? 'true' : undefined}
              aria-describedby={isDemo ? 'demo-delete-org-tooltip' : undefined}
              className={isDemo ? 'opacity-50 cursor-not-allowed' : undefined}
              onMouseEnter={() => {
                if (isDemo) setTooltipVisible(true);
              }}
              onMouseLeave={() => {
                if (isDemo) setTooltipVisible(false);
              }}
              onFocus={() => {
                if (isDemo) setTooltipVisible(true);
              }}
              onBlur={() => {
                if (isDemo) setTooltipVisible(false);
              }}
              onClick={() => {
                if (isDemo) return;
                setConfirmInput('');
                setError(null);
                setDialogOpen(true);
              }}
            >
              Delete Organization
            </Button>

            {isDemo && tooltipVisible && (
              <div
                id="demo-delete-org-tooltip"
                role="tooltip"
                className="absolute right-0 bottom-full z-20 mb-2 whitespace-nowrap rounded-lg border border-border-subtle bg-bg-base px-2.5 py-1.5 text-[11px] font-medium text-text-primary shadow-lg"
              >
                Disabled in demo mode
              </div>
            )}
          </div>
        </div>
      </Card>

      {dialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-bg-base/75 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-org-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !loading) setDialogOpen(false);
          }}
        >
          <Card className="w-full max-w-md border-danger/50 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2 text-base font-semibold text-danger-text">
                <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <h2 id="delete-org-dialog-title">Delete Organization</h2>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={loading}
                onClick={() => setDialogOpen(false)}
                aria-label="Close confirmation dialog"
                className="icon-pop-glow h-8 w-8 p-0"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </Button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-text-muted">
              This action is irreversible. The following records for{' '}
              <strong className="text-text-primary">{orgName}</strong> will be permanently erased
              and all active user sessions and proxy cache entries purged:
            </p>

            <ul className="mt-3 list-disc space-y-1 pl-5 font-mono text-[11px] text-text-muted">
              <li>virtual_keys &amp; encrypted provider_keys</li>
              <li>customer_budgets &amp; routing_rules</li>
              <li>request_logs, shadow_evals &amp; loop_events</li>
              <li>users/memberships &amp; organization record</li>
            </ul>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger-text"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleConfirmDelete} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="confirm-org-name"
                  className="mb-1.5 block text-xs text-text-muted"
                >
                  Type <span className="font-mono font-semibold text-text-primary">{orgName}</span>{' '}
                  to confirm:
                </label>
                <input
                  id="confirm-org-name"
                  type="text"
                  autoFocus
                  value={confirmInput}
                  onChange={(e) => setConfirmInput(e.target.value)}
                  placeholder={orgName}
                  className="h-9 w-full rounded-lg border border-border-subtle bg-bg-base px-3 font-mono text-xs text-text-primary focus:border-danger focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  disabled={loading}
                  onClick={() => setDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  size="md"
                  disabled={!exactMatch}
                  loading={loading}
                >
                  Confirm Delete
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </>
  );
}
