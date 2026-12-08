'use client';

import { Activity, ShieldAlert, Sparkles, Zap } from 'lucide-react';
import { formatMicroUsd } from '@gatesave/shared';
import {
  LatencyChart,
  SpendSavingsChart,
  type DailySeriesPoint,
} from '@/components/charts/MetricsCharts';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { StatusBadge } from '@/components/ui/StatusBadge';

export interface PreviewData {
  totalRequests: number;
  totalSpendMicroUsd: number;
  savedTotalMicroUsd: number;
  avgLatencyMs: number;
  preventedLoops: number;
  cacheRatePct: number;
  dailySeries: DailySeriesPoint[];
}

export function HeroDashboardPreview({ data }: { data: PreviewData }) {
  return (
    <div className="gs-card-surface rounded-xl p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold text-text-primary">
            acme-ai-demo
          </span>
          <Badge tone="warn">7-Day Seeded Preview</Badge>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status="cache_hit" />
          <StatusBadge status="downgraded" />
          <StatusBadge status="loop_halted" />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Net Gateway Spend"
          value={formatMicroUsd(data.totalSpendMicroUsd)}
          delta={`${data.totalRequests} reqs`}
          deltaTone="info"
          icon={<Activity className="h-3.5 w-3.5" strokeWidth={1.6} />}
          iconTone="steel"
        />
        <StatCard
          label="Total Saved"
          value={formatMicroUsd(data.savedTotalMicroUsd)}
          delta={`${data.cacheRatePct}% cached`}
          deltaTone="success"
          deltaDirection="up"
          icon={<Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} />}
          iconTone="sunset"
        />
        <StatCard
          label="Avg Latency"
          value={`${data.avgLatencyMs} ms`}
          delta="Cache <20ms"
          deltaTone="info"
          deltaDirection="down"
          icon={<Zap className="h-3.5 w-3.5" strokeWidth={1.6} />}
          iconTone="steel"
        />
        <StatCard
          label="Prevented Loops"
          value={String(data.preventedLoops)}
          delta="Halted at 429"
          deltaTone="danger"
          icon={<ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.6} />}
          iconTone="sunset"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-text-primary">Spend vs. Savings (USD)</span>
            <Badge tone="success">Live Seed</Badge>
          </div>
          <SpendSavingsChart data={data.dailySeries} />
        </Card>
        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-text-primary">Latency (ms)</span>
            <Badge tone="info">7d</Badge>
          </div>
          <LatencyChart data={data.dailySeries} />
        </Card>
      </div>
    </div>
  );
}
