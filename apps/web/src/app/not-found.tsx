import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { MarketingFooter, MarketingNav } from '@/components/marketing/MarketingChrome';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col bg-bg-base text-text-primary">
      <MarketingNav />
      <main className="mx-auto flex flex-1 max-w-xl flex-col justify-center px-6 py-16">
        <Card className="p-8 text-center">
          <p className="font-mono text-xs uppercase tracking-wider text-accent-text">404</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-text-primary">
            Route not found
          </h1>
          <p className="mt-2 text-sm text-text-muted">
            The page you requested does not exist on this GateSave dashboard.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/">
              <Button variant="primary" size="md">
                Back to home
              </Button>
            </Link>
            <Link href="/dashboard">
              <Button variant="secondary" size="md">
                Open dashboard
              </Button>
            </Link>
          </div>
        </Card>
      </main>
      <MarketingFooter />
    </div>
  );
}
