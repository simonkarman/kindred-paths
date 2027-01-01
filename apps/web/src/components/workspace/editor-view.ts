import { useState, useCallback, useEffect } from 'react';
import { isDraftDirty, type Workspace } from '@kindred-paths/shared';

type View = { ids: string[]; active?: string; hidden: boolean; previews?: string[] };
const key = 'kindred:editor-view';

// Browser tabs share authoritative drafts, never navigation. Restore this tab on refresh.
export function useEditorView(state?: Workspace) {
  const [view, setView] = useState<View>();
  useEffect(() => {
    try {
      const restored = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      if (Array.isArray(restored?.ids)) setView(restored);
    } catch { /* Storage is optional. */ }
  }, []);
  useEffect(() => {
    if (view) try { sessionStorage.setItem(key, JSON.stringify(view)); } catch { /* In-memory only. */ }
  }, [view]);
  const ids = (view?.ids ?? state?.editors ?? []).filter(id => state?.drafts[id]);
  const preferred = view ? view.active : state?.activeEditor;
  const active = preferred && ids.includes(preferred) ? preferred : ids.at(-1);
  const hidden = view?.hidden ?? true;
  // Only cards added while browsing are temporary. Resuming an existing tab
  // or deliberately collapsing the drawer keeps that tab for later.
  const previews = view?.previews ?? [];
  const initialIds = view ? undefined : state?.editors;
  const open = useCallback((cid: string, preview = false) => setView(old => {
    const existing = old?.ids ?? initialIds ?? [];
    const added = !existing.includes(cid);
    return {
      ids: added ? [...existing, cid] : existing, active: cid, hidden: false,
      previews: added && preview ? [...(old?.previews ?? []), cid] : old?.previews,
    };
  }), [initialIds]);
  // Dismiss immediately. A failed request can restore this view, but must
  // never undo navigation that happened while the server was responding.
  const close = (cid?: string) => {
    const next: View = cid ? {
      ids: ids.filter(id => id !== cid), active: active === cid ? undefined : active, hidden,
      previews: previews.filter(id => id !== cid),
    } : { ids: [], hidden: true };
    setView(next);
    return () => setView(latest => latest === next ? { ids, active, hidden, previews } : latest);
  };
  const drafts = Object.values(state?.drafts ?? {}).filter(d => !ids.includes(d.card.cid) && isDraftDirty(d));
  return {
    active, ids, hidden, drafts, open, close, previews,
    hide: (dismiss: string[] = []) => setView({
      ids: ids.filter(id => !dismiss.includes(id)),
      active: active && !dismiss.includes(active) ? active : undefined,
      hidden: true,
    }),
    show: (cid: string) => setView({ ids, active: cid, hidden: false }),
  };
}
