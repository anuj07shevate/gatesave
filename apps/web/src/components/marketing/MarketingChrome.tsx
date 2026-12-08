'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Menu, ShieldCheck, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ThemeToggle } from '@/components/ui/ThemeToggle';

export function DemoLoginButton({
  label = 'Try Live Demo',
  size = 'sm',
  variant = 'primary',
}: {
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary';
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleDemo() {
    setLoading(true);
    try {
      const res = await fetch('/api/auth/demo', { method: 'POST' });
      if (res.ok) {
        router.push('/dashboard');
        router.refresh();
      } else {
        router.push('/login');
      }
    } catch {
      router.push('/login');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      loading={loading}
      onClick={() => void handleDemo()}
    >
      <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      {label}
    </Button>
  );
}

export function MarketingNav() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-bg-base/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="group flex items-center gap-2 font-semibold tracking-tight text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg px-1"
        >
          <span className="icon-pop-glow flex h-8 w-8 items-center justify-center bg-bg-surface text-accent-text">
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <span className="text-base">GateSave</span>
        </Link>

        <nav className="hidden items-center gap-5 md:flex" aria-label="Primary navigation">
          <Link
            href="/docs"
            className="text-sm text-text-muted transition-colors hover:text-text-primary"
          >
            Docs
          </Link>
          <Link
            href="/pricing"
            className="text-sm text-text-muted transition-colors hover:text-text-primary"
          >
            Pricing
          </Link>
          <Link
            href="/login"
            className="text-sm text-text-muted transition-colors hover:text-text-primary"
          >
            Login
          </Link>
          <ThemeToggle />
          <DemoLoginButton size="sm" />
        </nav>

        <div className="flex items-center gap-2 md:hidden">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="icon-pop-glow p-2 text-text-muted hover:bg-bg-raised hover:text-text-primary"
          >
          {mobileOpen ? (
            <X className="h-5 w-5" strokeWidth={1.5} />
          ) : (
            <Menu className="h-5 w-5" strokeWidth={1.5} />
          )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-border-subtle bg-bg-surface px-4 py-4 md:hidden">
          <div className="flex flex-col gap-3">
            <Link
              href="/docs"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg px-2 py-1.5 text-sm text-text-primary hover:bg-bg-raised"
            >
              Docs
            </Link>
            <Link
              href="/pricing"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg px-2 py-1.5 text-sm text-text-primary hover:bg-bg-raised"
            >
              Pricing
            </Link>
            <Link
              href="/login"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg px-2 py-1.5 text-sm text-text-primary hover:bg-bg-raised"
            >
              Login
            </Link>
            <div className="pt-1">
              <DemoLoginButton size="md" />
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-border-subtle bg-bg-base py-10">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 text-xs text-text-muted sm:flex-row sm:items-center sm:px-6">
        <div className="group flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2.5">
          <span className="flex items-center gap-2">
            <span className="icon-pop-glow flex h-7 w-7 shrink-0 items-center justify-center bg-bg-surface text-accent">
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <span className="font-semibold text-text-primary">GateSave</span>
          </span>
          <span className="text-text-muted">Multi-tenant LLM Cost, Latency &amp; Eval Gateway</span>
        </div>
        <div className="flex flex-wrap items-center gap-5">
          <Link href="/docs" className="hover:text-text-primary">
            Docs
          </Link>
          <Link href="/pricing" className="hover:text-text-primary">
            Pricing
          </Link>
          <Link href="/login" className="hover:text-text-primary">
            Login
          </Link>
          <Link href="/signup" className="hover:text-text-primary">
            Sign up
          </Link>
          <Link href="/privacy" className="hover:text-text-primary">
            Privacy
          </Link>
          <Link href="/terms" className="hover:text-text-primary">
            Terms
          </Link>
        </div>
      </div>
    </footer>
  );
}
