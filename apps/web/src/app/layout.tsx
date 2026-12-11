import type { Metadata } from 'next';
import { JetBrains_Mono, Playfair_Display } from 'next/font/google';
import './globals.css';

const playfair = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-playfair',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'GateSave — LLM Cost, Latency & Eval Gateway',
    template: '%s | GateSave',
  },
  description:
    'Cut LLM spend without changing application code. Multi-tenant AI gateway with auto-downgrade budgets, loop circuit breakers, exact caching, and 1-Click Savings.',
  openGraph: {
    title: 'GateSave — LLM Cost, Latency & Eval Gateway',
    description:
      'Drop-in OpenAI-compatible gateway with per-customer budgets, loop circuit breakers, exact caching, and shadow-verified route switches.',
    type: 'website',
    siteName: 'GateSave',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'GateSave — LLM Cost, Latency & Eval Gateway',
    description:
      'Cut LLM spend without changing application code using auto-downgrade budgets, loop breakers, and shadow-verified model routing.',
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('gatesave-theme');document.documentElement.setAttribute('data-theme',t==='light'?'light':'dark');}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${playfair.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-bg-base text-text-primary antialiased">{children}</body>
    </html>
  );
}
