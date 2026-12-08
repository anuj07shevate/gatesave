export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col items-start justify-center px-6 py-16">
      <div className="rounded-xl border border-border-subtle bg-bg-surface p-8">
        <p className="font-mono text-xs uppercase tracking-wider text-accent">
          GateSave // Phase 1 Foundation
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-text-primary">
          LLM Cost, Latency &amp; Eval Gateway
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          Monorepo scaffold, Drizzle schema, shared Zod validation, and micro-dollar pricing
          registry are initialized.
        </p>
      </div>
    </main>
  );
}
