import type { RequestStatus } from '@gatesave/shared';
import { Badge, type BadgeTone } from './Badge';

const STATUS_CONFIG: Record<RequestStatus, { label: string; tone: BadgeTone }> = {
  ok: { label: 'OK', tone: 'neutral' },
  cache_hit: { label: 'Cache Hit', tone: 'success' },
  downgraded: { label: 'Downgraded', tone: 'warn' },
  failover: { label: 'Failover', tone: 'info' },
  loop_halted: { label: 'Loop Halted', tone: 'danger' },
  budget_blocked: { label: 'Budget Cap', tone: 'danger' },
  error: { label: 'Error', tone: 'danger' },
};

export function StatusBadge({ status }: { status: RequestStatus }) {
  const cfg = STATUS_CONFIG[status] ?? { label: status, tone: 'neutral' as const };
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}
