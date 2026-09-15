import { Suspense } from 'react';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { SiteHeader } from '@/components/site-header';

export default function MainLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NEXT_PUBLIC_KP_STATIC === 'true')
    return (
      <>
        <Suspense fallback={<div className="h-16 bg-navy-800" />}><SiteHeader /></Suspense>
        {children}
      </>
    );
  return (
    <Suspense fallback={null}>
      <WorkspaceShell header={<SiteHeader />}>{children}</WorkspaceShell>
    </Suspense>
  );
}
