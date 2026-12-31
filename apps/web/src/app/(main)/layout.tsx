import { Suspense } from 'react';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import { SiteHeader } from '@/components/site-header';

export default function MainLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NEXT_PUBLIC_KP_STATIC === 'true')
    return (
      <>
        <Suspense fallback={<div className="site-header" />}><SiteHeader /></Suspense>
        {children}
      </>
    );
  return (
    <Suspense fallback={null}>
      <WorkspaceShell header={<SiteHeader demo={process.env.KP_DEMO} />}>{children}</WorkspaceShell>
    </Suspense>
  );
}
