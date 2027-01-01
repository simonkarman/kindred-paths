import { useEffect, useState, type ReactNode } from 'react';
import { FilePenLine, ListX, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { isDraftDirty, type DraftSession } from '@kindred-paths/shared';
import { cardPreviewKey } from '@/lib/card-preview-key';

export function CollapseEditors({ hide }: { hide: () => void }) {
  return <button className="drawer-toggle" aria-label="Hide editors" title="Slide out to the gallery"
    aria-expanded="true" onClick={() => hide()}>
    <PanelRightClose size={17} />
  </button>;
}

export function CloseEditors({ closeAll }: { closeAll: () => void }) {
  return <button className="close-editors" aria-label="Close all editors" title="Close all editors · keep drafts"
    onClick={closeAll}>
    <ListX size={17} /><span>Close all</span>
  </button>;
}

function RailCard({ draft, current, open }: { draft: DraftSession; current: boolean; open: () => void }) {
  const name = draft.card.faces[0].name || 'Untitled';
  const dirty = isDraftDirty(draft);
  const [failed, setFailed] = useState(false);
  return (
    <button className="rail-card" aria-current={current} onClick={open}
      aria-label={'Resume ' + name} title={name + (dirty ? ' · unsaved' : '')}>
      {draft.isNew || failed ? <FilePenLine size={17} /> : (
        // Match the gallery's saved thumbnail. A dot distinguishes a newer draft.
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" width={28} height={39} loading="lazy" onError={() => setFailed(true)}
          src={'/api/render/' + draft.card.cid + '/0?variant=thumb&v=' + cardPreviewKey(draft.baseline)} />
      )}
      {dirty && <span className="dirty-dot" />}
    </button>
  );
}

export function EditorRail({ drafts, active, show, closeAll }: {
  drafts: DraftSession[];
  active: string;
  show: (id: string) => void;
  closeAll: () => void;
}) {
  return <nav className="editor-rail" aria-label="Collapsed editors">
    <button className="drawer-toggle" aria-label="Show editors" title="Slide editors back in"
      aria-expanded="false" onClick={() => show(active)}>
      <PanelRightOpen size={17} />
    </button>
    <div>
      {drafts.map(draft => <RailCard key={draft.card.cid} draft={draft}
        current={draft.card.cid === active} open={() => show(draft.card.cid)} />)}
    </div>
    <CloseEditors closeAll={closeAll} />
  </nav>;
}

// Don't boot a preview on a fresh gallery visit. Once opened, sliding away
// keeps the current face, scroll position and any in-flight card chat alive.
export function EditorDrawer({ open, children }: { open: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(open);
  useEffect(() => { if (open) setOpened(true); }, [open]);
  if (!open && !opened) return null;
  return <aside className="workspace-editor" aria-label="Card editors" inert={!open}>{children}</aside>;
}
