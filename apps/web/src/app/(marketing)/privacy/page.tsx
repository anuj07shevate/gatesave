import type { Metadata } from 'next';
import Link from 'next/link';
import { MarketingFooter, MarketingNav } from '@/components/marketing/MarketingChrome';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'GateSave privacy policy, data handling, encryption, and retention overview.',
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-bg-base text-text-primary">
      <MarketingNav />
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-14 sm:px-6">
        <div
          role="note"
          className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-xs font-medium text-warn-text"
        >
          Draft - not legal advice - pending legal review
        </div>

        <div>
          <Badge tone="neutral">Last updated: December 8, 2026</Badge>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-text-primary">
            Privacy Policy
          </h1>
          <p className="mt-2 text-sm text-text-muted">
            Operated by <code className="font-mono text-text-primary">[COMPANY LEGAL NAME]</code>,{' '}
            <code className="font-mono text-text-primary">[ADDRESS]</code> (&ldquo;GateSave&rdquo;,
            &ldquo;we&rdquo;, or &ldquo;us&rdquo;). Questions regarding this policy may be sent to{' '}
            <code className="font-mono text-text-primary">[CONTACT EMAIL]</code>.
          </p>
        </div>

        <Card className="space-y-4 text-sm leading-relaxed text-text-muted">
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">1. Data We Store</h2>
            <p>GateSave stores only the data required to operate the multi-tenant gateway:</p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-text-primary">Account credentials:</strong> your work email
                address, name, and a salted <code className="font-mono">scrypt</code> password hash.
              </li>
              <li>
                <strong className="text-text-primary">Virtual gateway keys:</strong> stored as
                one-way <code className="font-mono">SHA-256</code> hashes; only the non-secret
                key prefix is displayed after creation.
              </li>
              <li>
                <strong className="text-text-primary">BYOK provider keys:</strong> third-party LLM
                API keys you supply are encrypted at rest using{' '}
                <code className="font-mono">AES-256-GCM</code> before database storage.
              </li>
              <li>
                <strong className="text-text-primary">Request metadata:</strong> model names, token
                counts, integer micro-dollar cost calculations, latency, gateway status codes,
                optional <code className="font-mono">x-customer-id</code> and{' '}
                <code className="font-mono">x-session-id</code> identifiers, and timestamps.
              </li>
              <li>
                <strong className="text-text-primary">Prompt &amp; response bodies:</strong>{' '}
                storage is <strong>OFF by default</strong>. Prompts and responses are persisted only
                if an organization explicitly opts in via Dashboard Settings.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">
              2. Upstream LLM Providers
            </h2>
            <p>
              When you send completions through the proxy, requests are forwarded directly to the
              upstream LLM provider you configured (such as OpenAI, Anthropic, or Google Gemini)
              using your BYOK credentials and are governed by that provider&apos;s terms and privacy
              policy. Built-in Mock Provider requests are processed locally without external
              forwarding.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">3. Essential Cookies</h2>
            <p>
              GateSave sets strictly essential HTTP-only session cookies (for dashboard
              authentication and server-side Playground forwarding). We do not use analytics,
              tracking, or advertising cookies.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">
              4. Retention &amp; Subprocessors
            </h2>
            <p>
              Data retention periods are{' '}
              <code className="font-mono text-text-primary">[PLACEHOLDER]</code>. Infrastructure and
              database subprocessors used to host GateSave are{' '}
              <code className="font-mono text-text-primary">[Vercel, Render, Turso]</code>.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">
              5. Access, Correction &amp; Deletion
            </h2>
            <p>
              Organization owners and administrators can permanently delete their entire
              organization and all associated keys, budgets, logs, and user records at any time from{' '}
              <Link href="/dashboard/keys" className="text-accent-text hover:underline">
                Keys &amp; Settings
              </Link>
              . You may also request access, correction, or deletion by emailing{' '}
              <code className="font-mono text-text-primary">[CONTACT EMAIL]</code>.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">6. Security Posture</h2>
            <p>
              While we apply industry-standard encryption for stored secrets and strict
              organization-level query isolation, GateSave does not currently hold SOC 2, ISO
              27001, or HIPAA certifications and makes no compliance certification claims.
            </p>
          </section>
        </Card>
      </main>
      <MarketingFooter />
    </div>
  );
}
