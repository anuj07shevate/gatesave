'use client';

import { Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/cn';

export function ThemeToggle({ className }: { className?: string }) {
  function handleToggle() {
    const root = document.documentElement;
    const current = root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    const next = current === 'light' ? 'dark' : 'light';
    root.setAttribute('data-theme', next);
    try {
      localStorage.setItem('gatesave-theme', next);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label="Toggle color theme"
      title="Switch between Dark Blue and Bright Sunset themes"
      className={cn(
        'icon-pop-glow group inline-flex h-8 items-center gap-1.5 bg-bg-surface px-2.5 text-xs font-medium text-text-muted hover:bg-bg-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer',
        className,
      )}
    >
      <Sun
        className="gs-show-dark h-3.5 w-3.5 text-accent-text"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <Moon
        className="gs-show-light h-3.5 w-3.5 text-info-text"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span className="gs-show-dark hidden sm:inline">Sunset</span>
      <span className="gs-show-light hidden sm:inline">Dark Blue</span>
    </button>
  );
}
