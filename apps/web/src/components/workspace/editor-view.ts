import { useState, useCallback, useEffect } from 'react';
import { isDraftDirty, type Workspace } from '@kindred-paths/shared';

type View = { ids: string[]; active?: string; hidden: boolean };
const key = 'kindred:editor-view';
const blank: View = { ids: [], hidden: true };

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
  const open = useCallback((cid: string) => setView(old => ({
    ids: [...new Set([...(old?.ids ?? []), cid])], active: cid, hidden: false,
  })), []);
  const close = (cid: string) => setView({ ids: ids.filter(id => id !== cid), active: active === cid ? undefined : active, hidden });
  const drafts = Object.values(state?.drafts ?? {}).filter(d => !ids.includes(d.card.cid) && isDraftDirty(d));
  return {
    active, ids, hidden, drafts, open, close,
    hide: () => setView({ ids, active, hidden: true }),
    show: (cid: string) => setView({ ids, active: cid, hidden: false }),
    clear: () => setView(blank),
  };
}
