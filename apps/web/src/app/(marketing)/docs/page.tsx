import type { Metadata } from 'next';
import { CopyCodeBlock } from '@/components/marketing/CopyCodeBlock';
import {
  DemoLoginButton,
  MarketingFooter,
  MarketingNav,
} from '@/components/marketing/MarketingChrome';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { getWebEnv } from '@/env';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Docs Quickstart',
  description: 'Send your first OpenAI-compatible request through GateSave with curl, Node, or Python.',
};

export default function DocsPage() {
  const env = getWebEnv();
  const proxyBaseUrl = `${env.PROXY_URL.replace(/\/+$/, '')}/v1`;
  const demoKey = env.DEMO_VIRTUAL_KEY || 'gs_live_demo000000000000000000000000';

  const curlSnippet = `curl -X POST ${proxyBaseUrl}/chat/completions \\
  -H "Authorization: Bearer ${demoKey}" \\
  -H "Content-Type: application/json" \\
  -H "x-customer-id: cust_finops_pro" \\
  -H "x-session-id: sess_agent_01" \\
  -d '{
    "model": "mock-pro",
    "temperature": 0,
    "messages": [{"role": "user", "content": "Summarize invoice #402"}]
  }'`;

  const nodeSnippet = `import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.GATESAVE_VIRTUAL_KEY,
  baseURL: "${proxyBaseUrl}",
});

const completion = await client.chat.completions.create(
  {
    model: "mock-pro",
    temperature: 0,
    messages: [{ role: "user", content: "Classify this support ticket" }],
  },
  {
    headers: {
      "x-customer-id": "cust_finops_pro",
      "x-session-id": "sess_agent_01",
      "x-gatesave-route": "support-triage",
    },
  },
);`;

  const pythonSnippet = `from openai import OpenAI

client = OpenAI(
    api_key="${demoKey}",
    base_url="${proxyBaseUrl}",
)

resp = client.chat.completions.create(
    model="mock-pro",
    temperature=0,
    messages=[{"role": "user", "content": "Review this pull request"}],
    extra_headers={
        "x-customer-id": "cust_finops_pro",
        "x-session-id": "sess_agent_01",
        "x-gatesave-route": "code-review",
    },
)
print(resp.choices[0].message.content)`;

  return (
    <div className="min-h-screen bg-bg-base text-text-primary">
      <MarketingNav />
      <main className="mx-auto max-w-4xl space-y-8 px-4 py-14 sm:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <Badge tone="info">Quickstart</Badge>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-text-primary sm:text-[40px]">
              Proxy Quickstart
            </h1>
            <p className="mt-2 text-sm text-text-muted">
              Point any OpenAI-compatible SDK to{' '}
              <code className="font-mono text-text-primary">{proxyBaseUrl}</code>. Use{' '}
              <code className="font-mono text-text-primary">mock-pro</code> /{' '}
              <code className="font-mono text-text-primary">mock-mini</code> for zero-cost testing
              or add your BYOK keys after signing up.
            </p>
          </div>
          <DemoLoginButton size="md" />
        </div>

        <CopyCodeBlock
          title="curl — JSON & Exact Cache"
          badge="POST /v1/chat/completions"
          code={curlSnippet}
        />
        <CopyCodeBlock title="Node.js / TypeScript (openai SDK)" code={nodeSnippet} />
        <CopyCodeBlock title="Python (openai SDK)" code={pythonSnippet} />

        <Card>
          <h2 className="text-base font-semibold text-text-primary">Gateway Headers Reference</h2>
          <div className="mt-4 space-y-3 text-xs">
            <div className="grid gap-2 border-b border-border-subtle pb-2.5 sm:grid-cols-3">
              <span className="font-mono text-accent-text">x-customer-id</span>
              <span className="sm:col-span-2 text-text-muted">
                Enforces UTC monthly soft/hard budgets scoped to your organization. Returns{' '}
                <code className="font-mono text-text-primary">x-gatesave-downgraded: true</code>{' '}
                when auto-downgraded.
              </span>
            </div>
            <div className="grid gap-2 border-b border-border-subtle pb-2.5 sm:grid-cols-3">
              <span className="font-mono text-accent-text">x-session-id</span>
              <span className="sm:col-span-2 text-text-muted">
                Activates the loop circuit breaker (halts at HTTP 429 after &gt;5 identical tool/message
                calls in 60s or when session spend exceeds cap).
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <span className="font-mono text-accent-text">x-gatesave-route</span>
              <span className="sm:col-span-2 text-text-muted">
                Matches active routing rules and shadow testing policies (e.g.{' '}
                <code className="font-mono text-text-primary">support-triage</code>).
              </span>
            </div>
          </div>
        </Card>
      </main>
      <MarketingFooter />
    </div>
  );
}
