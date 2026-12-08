'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ThemeToggle } from '@/components/ui/ThemeToggle';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Invalid credentials');
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin() {
    setDemoLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/demo', { method: 'POST' });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Demo login unavailable');
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="mb-6 flex items-center justify-between gap-2">
        <Link href="/" className="group flex items-center gap-2.5">
          <span className="icon-pop-glow flex h-9 w-9 items-center justify-center bg-bg-surface text-accent-text">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="text-lg font-semibold tracking-tight text-text-primary">GateSave</span>
        </Link>
        <ThemeToggle />
      </div>

      <Card className="p-6">
        <h1 className="text-lg font-semibold text-text-primary">Sign in to your gateway</h1>
        <p className="mt-1 text-xs text-text-muted">
          Inspect LLM spend, 1-Click Savings evals, and virtual keys.
        </p>

        <div className="mt-5">
          <Button
            type="button"
            variant="primary"
            size="lg"
            loading={demoLoading}
            onClick={() => void handleDemoLogin()}
            className="w-full"
          >
            <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            Try Live Demo (7-Day Seeded Org)
          </Button>
        </div>

        <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-wider text-text-muted">
          <div className="h-px flex-1 bg-border-subtle" />
          <span>or sign in with email</span>
          <div className="h-px flex-1 bg-border-subtle" />
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger-text"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="login-email" className="mb-1 block text-xs font-medium text-text-muted">
              Work Email
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="founder@startup.ai"
              className="h-10 w-full rounded-lg border border-border-subtle bg-bg-base px-3 text-sm text-text-primary placeholder:text-text-faint focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1 block text-xs font-medium text-text-muted"
            >
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 w-full rounded-lg border border-border-subtle bg-bg-base px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
            />
          </div>

          <Button type="submit" variant="secondary" size="lg" loading={loading} className="w-full">
            Sign in
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-text-muted">
          New organization?{' '}
          <Link href="/signup" className="text-accent-text hover:underline">
            Create an account
          </Link>
        </p>
        <div className="mt-3 flex justify-center gap-4 text-[11px] text-text-muted">
          <Link href="/privacy" className="hover:text-text-primary">
            Privacy Policy
          </Link>
          <Link href="/terms" className="hover:text-text-primary">
            Terms of Service
          </Link>
        </div>
      </Card>
    </main>
  );
}
