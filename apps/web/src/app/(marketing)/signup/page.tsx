'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, orgName, email, password }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? 'Signup failed');
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="mb-6 flex items-center justify-center gap-2">
        <ShieldCheck className="h-6 w-6 text-accent" strokeWidth={1.5} />
        <span className="text-lg font-semibold tracking-tight text-text-primary">GateSave</span>
      </div>

      <Card className="p-6">
        <h1 className="text-lg font-semibold text-text-primary">Create your workspace</h1>
        <p className="mt-1 text-xs text-text-muted">
          Provisions a multi-tenant org and your first proxy virtual key.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label htmlFor="signup-name" className="mb-1 block text-xs font-medium text-text-muted">
              Your Name
            </label>
            <input
              id="signup-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Alex Rivera"
              className="h-10 w-full rounded-lg border border-border-subtle bg-bg-base px-3 text-sm text-text-primary placeholder:text-text-faint focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="signup-org" className="mb-1 block text-xs font-medium text-text-muted">
              Organization Name
            </label>
            <input
              id="signup-org"
              type="text"
              required
              minLength={2}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder="Acme AI"
              className="h-10 w-full rounded-lg border border-border-subtle bg-bg-base px-3 text-sm text-text-primary placeholder:text-text-faint focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="signup-email" className="mb-1 block text-xs font-medium text-text-muted">
              Work Email
            </label>
            <input
              id="signup-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@acme.ai"
              className="h-10 w-full rounded-lg border border-border-subtle bg-bg-base px-3 text-sm text-text-primary placeholder:text-text-faint focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="signup-password"
              className="mb-1 block text-xs font-medium text-text-muted"
            >
              Password (8+ chars)
            </label>
            <input
              id="signup-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 w-full rounded-lg border border-border-subtle bg-bg-base px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
            />
          </div>

          <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
            Create workspace
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-text-muted">
          Already have an account?{' '}
          <Link href="/login" className="text-accent hover:underline">
            Sign in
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
