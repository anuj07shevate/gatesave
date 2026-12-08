'use client';

import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { Card } from './Card';
import { cn } from '@/lib/cn';

export interface StatCardProps {
  label: string;
  value: string;
  delta?: string;
  deltaDirection?: 'up' | 'down' | 'flat';
  deltaTone?: 'success' | 'warn' | 'danger' | 'info' | 'neutral';
  hint?: string;
}

const DELTA_COLOR: Record<NonNullable<StatCardProps['deltaTone']>, string> = {
  success: 'text-accent bg-accent/10 border-accent/25',
  warn: 'text-warn bg-warn/10 border-warn/25',
  danger: 'text-danger bg-danger/10 border-danger/25',
  info: 'text-info bg-info/10 border-info/25',
  neutral: 'text-text-muted bg-bg-raised border-border-subtle',
};

export function StatCard({
  label,
  value,
  delta,
  deltaDirection = 'flat',
  deltaTone = 'neutral',
  hint,
}: StatCardProps) {
  const Icon =
    deltaDirection === 'up'
      ? ArrowUpRight
      : deltaDirection === 'down'
        ? ArrowDownRight
        : Minus;

  return (
    <Card className="flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-text-muted">{label}</span>
        {delta && (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums',
              DELTA_COLOR[deltaTone],
            )}
          >
            <Icon className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
            {delta}
          </span>
        )}
      </div>
      <div>
        <div className="font-mono text-[28px] font-semibold leading-tight tracking-tight text-text-primary tabular-nums">
          {value}
        </div>
        {hint && <p className="mt-1 text-xs text-text-muted">{hint}</p>}
      </div>
    </Card>
  );
}
