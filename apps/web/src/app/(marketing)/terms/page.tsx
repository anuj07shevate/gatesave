import type { Metadata } from 'next';
import { MarketingFooter, MarketingNav } from '@/components/marketing/MarketingChrome';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'GateSave terms of service, acceptable use, and liability disclaimers.',
};

export default function TermsPage() {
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
            Terms of Service
          </h1>
          <p className="mt-2 text-sm text-text-muted">
            These Terms govern business use of GateSave, provided by{' '}
            <code className="font-mono text-text-primary">[COMPANY LEGAL NAME]</code>,{' '}
            <code className="font-mono text-text-primary">[ADDRESS]</code> (contact:{' '}
            <code className="font-mono text-text-primary">[CONTACT EMAIL]</code>).
          </p>
        </div>

        <Card className="space-y-4 text-sm leading-relaxed text-text-muted">
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">
              1. Eligibility &amp; Business Use
            </h2>
            <p>
              GateSave is intended solely for business and developer infrastructure use. By creating
              an account or routing traffic through the service, you represent that you are at least
              18 years old and authorized to act on behalf of your organization.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">2. Acceptable Use</h2>
            <p>
              You agree not to use GateSave to violate applicable law, abuse third-party APIs,
              circumvent provider rate limits or safety controls, attempt unauthorized cross-tenant
              access, or interfere with service availability.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">
              3. Customer API Keys &amp; Upstream Provider Terms
            </h2>
            <p>
              You remain solely responsible for safeguarding your virtual keys and BYOK upstream
              provider credentials, for all upstream usage charges incurred on those keys, and for
              complying with the terms of service of each LLM provider you configure.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">
              4. Disclaimer &amp; No Guarantee
            </h2>
            <p>
              GateSave is provided on an &ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE&rdquo; basis
              without warranties of any kind, express or implied, including uptime SLAs or
              guaranteed cost reductions. Shadow-test parity scores, confidence indicators, and
              projected monthly savings figures are estimates derived from sampled traffic and do
              not guarantee equivalent output quality or exact billing outcomes.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">5. Termination</h2>
            <p>
              You may stop using GateSave and permanently delete your organization at any time from
              Dashboard Settings. We may suspend or terminate accounts that violate these Terms or
              threaten platform security.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">
              6. Limitation of Liability
            </h2>
            <p>
              To the maximum extent permitted by law,{' '}
              <code className="font-mono text-text-primary">[COMPANY LEGAL NAME]</code> shall not be
              liable for any indirect, incidental, special, consequential, or punitive damages, or
              loss of profits, revenue, data, or upstream provider spend arising out of your use of
              the service.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-text-primary">7. Governing Law</h2>
            <p>
              These Terms are governed by the laws of{' '}
              <code className="font-mono text-text-primary">[JURISDICTION]</code>, without regard
              to conflict-of-law principles.
            </p>
          </section>
        </Card>
      </main>
      <MarketingFooter />
    </div>
  );
}
