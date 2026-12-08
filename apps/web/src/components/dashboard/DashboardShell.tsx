'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Play,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { cn } from '@/lib/cn';

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/dashboard/savings', label: '1-Click Savings', icon: Sparkles },
  { href: '/dashboard/keys', label: 'Keys & Budgets', icon: KeyRound },
  { href: '/dashboard/logs', label: 'Request Logs', icon: Activity },
  { href: '/dashboard/playground', label: 'Live Playground', icon: Play },
];

export interface DashboardShellProps {
  orgName: string;
  userEmail: string;
  isDemo: boolean;
  children: ReactNode;
}

export function DashboardShell({
  orgName,
  userEmail,
  isDemo,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'x-gatesave-csrf': '1' },
      });
      router.push('/login');
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  const renderNavLinks = (isCollapsed: boolean) => (
    <nav className="flex-1 space-y-1 px-2 py-4" aria-label="Dashboard navigation">
      {NAV_ITEMS.map((item) => {
        const active =
          item.href === '/dashboard'
            ? pathname === '/dashboard'
            : pathname.startsWith(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={cn(
              'group flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors duration-150',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              active
                ? 'bg-bg-raised text-text-primary'
                : 'text-text-muted hover:bg-bg-raised/50 hover:text-text-primary',
              isCollapsed && 'justify-center px-2',
            )}
            title={isCollapsed ? item.label : undefined}
          >
            <span
              className={cn(
                'icon-pop-glow flex h-7 w-7 shrink-0 items-center justify-center',
                active
                  ? 'border-accent/45 bg-accent/15 text-accent-text'
                  : 'bg-bg-base/50 text-text-muted group-hover:text-accent-text',
              )}
              aria-hidden="true"
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={1.6} />
            </span>
            {!isCollapsed && <span>{item.label}</span>}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-bg-base text-text-primary">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden border-r border-border-subtle bg-bg-surface md:flex md:flex-col transition-all duration-150',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-border-subtle px-3">
          <Link
            href="/"
            className={cn(
              'group flex items-center gap-2 font-semibold tracking-tight text-text-primary',
              collapsed && 'mx-auto',
            )}
          >
            <span className="icon-pop-glow flex h-7 w-7 shrink-0 items-center justify-center bg-bg-raised/70 text-accent-text">
              <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
            </span>
            {!collapsed && <span className="text-sm">GateSave</span>}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
              className="icon-pop-glow p-1.5 text-text-muted hover:bg-bg-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
            </button>
          )}
        </div>

        {renderNavLinks(collapsed)}

        {collapsed && (
          <div className="border-t border-border-subtle p-2 flex justify-center">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              className="icon-pop-glow p-2 text-text-muted hover:bg-bg-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
        )}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-bg-base/70 backdrop-blur-[2px] md:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <aside className="flex h-full w-64 flex-col border-r border-border-subtle bg-bg-surface">
            <div className="flex h-14 items-center justify-between border-b border-border-subtle px-4">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="h-5 w-5 text-accent-text" strokeWidth={1.5} />
                GateSave
              </span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="icon-pop-glow p-1.5 text-text-muted hover:bg-bg-raised hover:text-text-primary"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            {renderNavLinks(false)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-border-subtle bg-bg-surface/60 px-4 backdrop-blur md:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="icon-pop-glow p-1.5 text-text-muted hover:bg-bg-raised hover:text-text-primary md:hidden"
            >
              <Menu className="h-5 w-5" strokeWidth={1.5} />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="truncate rounded-lg border border-border-subtle bg-bg-raised/60 px-2.5 py-1 text-xs font-medium text-text-primary">
                {orgName}
              </span>
              {isDemo && (
                <Badge tone="warn" className="shrink-0 whitespace-nowrap">
                  Demo · Mock Only
                </Badge>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden font-mono text-xs text-text-muted lg:inline">
              {userEmail}
            </span>
            <ThemeToggle />
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              loading={loggingOut}
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
