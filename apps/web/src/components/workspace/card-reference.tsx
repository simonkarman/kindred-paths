'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { cardHref, isDraftDirty, type DraftSession, type ChatBlock } from '@kindred-paths/shared';
import { LiveCardPreview } from '../live-card-preview';
/** Small secondary previews settle after typing; the main editor remains immediate. */
export function WorkspaceCardImage({ cid, draft }: { cid: string; draft?: DraftSession }) {
  const [card, setCard] = useState(draft?.card);
  useEffect(() => {
    const timer = setTimeout(() => setCard(draft?.card), 300);
    return () => clearTimeout(timer);
  }, [draft?.card]);
  if (draft && isDraftDirty(draft) && card)
    return (
      <div className="small-draft-preview" aria-label="Unsaved card preview">
        <LiveCardPreview card={card} />
      </div>
    );

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      width={488} height={684}
      src={`/api/render/${cid}/0?variant=thumb&v=${draft?.version ?? ''}`}
      alt={draft?.card.faces[0].name ?? `Card ${cid}`}
    />
  );
}
export function CardReference({
  block,
  draft,
  onOpen,
}: {
  block: Exclude<ChatBlock, { type: 'text' }>;
  draft?: DraftSession;
  onOpen: (cid: string) => void;
}) {
  const [savedName, setSavedName] = useState('');
  const known = draft?.card.faces[0].name ?? (block.type === 'card_link' ? block.label : undefined);
  useEffect(() => {
    if (known) return;
    const controller = new AbortController();
    fetch('/api/editor/card/' + block.cid, { signal: controller.signal })
      .then(response => response.ok ? response.json() : undefined)
      .then(data => { if (!controller.signal.aborted) setSavedName(data?.card?.faces[0].name ?? ''); })
      .catch(() => {});
    return () => controller.abort();
  }, [block.cid, known]);
  const name =
    block.type === 'card_link'
      ? (block.label ?? draft?.card.faces[0].name ?? block.cid)
      : (draft?.card.faces[0].name ?? block.cid);
  if (draft && isDraftDirty(draft))
    return (
      <div className={block.type === 'card_preview' ? 'chat-card-reference' : 'inline-card-reference'}>
        {block.type === 'card_preview' && <WorkspaceCardImage cid={block.cid} draft={draft} />}
        <button onClick={() => onOpen(block.cid)}>{name} · draft ↗</button>
      </div>
    );
  return (
    <Link href={cardHref(block.cid, known ?? savedName)} className={block.type === 'card_preview' ? 'chat-card-image' : ''}>
      {block.type === 'card_preview' ? <WorkspaceCardImage cid={block.cid} draft={draft} /> : name + ' ↗'}
    </Link>
  );
}
