'use client';

import type { ReactNode } from 'react';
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
  icon?: ReactNode;
  iconTone?: 'copper' | 'aqua';
}

const DELTA_COLOR: Record<NonNullable<StatCardProps['deltaTone']>, string> = {
  success: 'text-accent-soft bg-accent/12 border-accent/35',
  warn: 'text-warn bg-warn/12 border-warn/30',
  danger: 'text-danger-text bg-danger/15 border-danger/35',
  info: 'text-info-text bg-info/15 border-info/35',
  neutral: 'text-text-muted bg-bg-raised border-border-subtle',
};

export function StatCard({
  label,
  value,
  delta,
  deltaDirection = 'flat',
  deltaTone = 'neutral',
  hint,
  icon,
  iconTone = 'copper',
}: StatCardProps) {
  const Icon =
    deltaDirection === 'up'
      ? ArrowUpRight
      : deltaDirection === 'down'
        ? ArrowDownRight
        : Minus;

  return (
    <Card className="group flex flex-col justify-start gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-text-muted">{label}</div>
        {icon && (
          <div
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center bg-bg-raised/70',
              iconTone === 'aqua'
                ? 'icon-pop-glow-aqua text-info-text'
                : 'icon-pop-glow text-accent',
            )}
            aria-hidden="true"
          >
            {icon}
          </div>
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <div className="font-mono text-[28px] font-semibold leading-tight tracking-tight text-text-primary tabular-nums">
          {value}
        </div>
        {delta && (
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums',
              DELTA_COLOR[deltaTone],
            )}
          >
            <Icon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {delta}
          </span>
        )}
      </div>
      {hint && <p className="mt-auto text-xs text-text-muted">{hint}</p>}
    </Card>
  );
}
