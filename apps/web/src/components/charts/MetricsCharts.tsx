'use client';

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export const CHART_SERIES_COLORS = [
  'var(--accent)',
  'var(--info)',
  'var(--chart-3)',
  'var(--text-muted)',
] as const;

export interface DailySeriesPoint {
  date: string;
  spendUsd: number;
  savedUsd: number;
  avgLatencyMs: number;
  requests: number;
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
}

function ChartTooltip({
  active,
  payload,
  label,
  unit = 'usd',
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string;
  unit?: 'usd' | 'ms';
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-lg border border-border-subtle bg-bg-base/95 px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-mono text-[11px] text-text-muted">{label}</div>
      <div className="space-y-1">
        {payload.map((entry) => {
          const val = Number(entry.value ?? 0);
          const formatted = unit === 'usd' ? `$${val.toFixed(2)}` : `${Math.round(val)} ms`;
          return (
            <div key={entry.dataKey ?? entry.name} className="flex items-center justify-between gap-4">
              <span className="text-text-muted">{entry.name}</span>
              <span className="font-mono font-semibold text-text-primary tabular-nums">
                {formatted}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SpendSavingsChart({ data }: { data: DailySeriesPoint[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="gsSavedGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="gsSpendGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--info)" stopOpacity={0.24} />
              <stop offset="100%" stopColor="var(--info)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="3 3" />
          <XAxis
            dataKey="date"
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `$${v}`}
          />
          <Tooltip content={<ChartTooltip unit="usd" />} />
          <Area
            type="monotone"
            dataKey="savedUsd"
            name="Saved"
            stroke="var(--accent)"
            strokeWidth={2}
            fill="url(#gsSavedGrad)"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="spendUsd"
            name="Spend"
            stroke="var(--info)"
            strokeWidth={2}
            fill="url(#gsSpendGrad)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LatencyChart({ data }: { data: DailySeriesPoint[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="gsLatGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="3 3" />
          <XAxis
            dataKey="date"
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${v}ms`}
          />
          <Tooltip content={<ChartTooltip unit="ms" />} />
          <Area
            type="monotone"
            dataKey="avgLatencyMs"
            name="Avg Latency"
            stroke="var(--chart-3)"
            strokeWidth={2}
            fill="url(#gsLatGrad)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
