'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/Button';

async function copyTextSafe(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback below
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

export function CopyCodeBlock({
  title,
  code,
  badge,
}: {
  title: string;
  code: string;
  badge?: string;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="gs-card-surface min-w-0 overflow-hidden rounded-xl">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-bg-raised/40 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-xs font-medium text-text-primary">{title}</span>
          {badge && (
            <span className="shrink-0 whitespace-nowrap rounded-full border border-accent/35 bg-accent/12 px-2 py-0.5 font-mono text-[10px] font-medium text-accent-text">
              {badge}
            </span>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            void copyTextSafe(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }}
          aria-label={`Copy ${title} snippet`}
          className="icon-pop-glow h-7 shrink-0 px-2.5 text-[11px]"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-accent-text" strokeWidth={1.75} />
          ) : (
            <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
          )}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-text-primary">
        <code>{code}</code>
      </pre>
    </div>
  );
}
