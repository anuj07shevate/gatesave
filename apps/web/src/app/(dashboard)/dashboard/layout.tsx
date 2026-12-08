import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { DashboardShell } from '@/components/dashboard/DashboardShell';
import { getAuthSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getAuthSession();
  if (!session) {
    redirect('/login');
  }

  return (
    <DashboardShell
      orgName={session.org.name}
      userEmail={session.user.email}
      isDemo={session.org.isDemo}
    >
      {children}
    </DashboardShell>
  );
}
