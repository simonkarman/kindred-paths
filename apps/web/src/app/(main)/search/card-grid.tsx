'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { LayoutGrid, List, SquareCheck } from 'lucide-react';
import { cardHref, filterCardsBasedOnSearchWithFaces, Layout, renderTypeLine, type SerializedCard } from '@kindred-paths/shared';
import { useCollectionActions } from '@/components/workspace/model';
import { cardPreviewKey } from '@/lib/card-preview-key';
import { useGalleryImage } from '@/components/use-gallery-image';
import { CardSkeleton } from '@/components/card-skeleton';
import { FlipButton } from '@/components/flip-button';
import { assetPath, IS_STATIC_EXPORT } from '@/lib/asset-path';

const BATCH_SIZE = 48;

function Thumbnail({ src, name, card, side }: { src: string; name: string; card: SerializedCard; side: number }) {
  const { ref, status, attempt, url } = useGalleryImage(src);
  if (status === 'failed') return <span className="thumb-error">{name || '—'}</span>;
  return (
    <span className="relative block h-full" aria-busy={status === 'loading'}>
      {status === 'loading' && (name ? <CardSkeleton card={card} side={side} /> :
        <span className="card-skeleton absolute inset-0" aria-hidden="true" />)}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={attempt} ref={ref} src={url} alt={name} loading="lazy" decoding="async"
        className={status === 'loading' ? 'opacity-0' : undefined} />
    </span>
  );
}

function SetMark({ card, symbols }: { card: SerializedCard; symbols: Record<string, string> }) {
  const code = String(card.tags?.set ?? '').toUpperCase();
  const letter = card.rarity[0].toUpperCase();
  const file = (code + '-' + letter).toLowerCase() + '.svg';
  const [failed, setFailed] = useState('');
  const label = [code, card.rarity].filter(Boolean).join(' · ');
  return (
    <span className="set-mark" title={label} aria-label={label} role="img">
      {symbols[file] && failed !== file ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={'/api/renderer/assets/img/setSymbols/' + symbols[file]}
          alt="" width={13} height={12} loading="lazy"
          onLoad={event => { if (event.currentTarget.naturalWidth === 1) setFailed(file); }} onError={() => setFailed(file)} />
      ) : <>{code} <b data-rarity={card.rarity}>({letter})</b></>}
    </span>
  );
}

function Result({ card, match, index, symbols, release, pick }: { pick: (extend: boolean) => void;
  release: string; card: SerializedCard; match: number; index: boolean; symbols: Record<string, string> }) {
  const workspace = useCollectionActions();
  const [face, setFace] = useState(match);
  const dual = new Layout(card.layout).isDualRenderLayout();
  const renderFace = dual ? face : 0;
  const name = card.faces[face].name;
  const symbol = symbols[String(card.tags?.set).toLowerCase() + '-' + card.rarity[0] + '.svg'];
  const version = useMemo(() => cardPreviewKey(card) + '&rv=' + release + (symbol ?? ''), [card, release, symbol]);
  const src = IS_STATIC_EXPORT
    ? assetPath(`/renders/${card.cid}-${renderFace}.thumb.webp`)
    : `/api/render/${card.cid}/${renderFace}?variant=thumb&v=${version}`;
  const href = cardHref(card.cid, card.faces[0].name, face);
  const selected = workspace?.selectedIds.includes(card.cid);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  useEffect(() => () => clearTimeout(hold.current), []);
  const gestures = workspace ? {
    onClickCapture: (e: React.MouseEvent) => {
      if (held.current || (e.shiftKey && !(e.target as Element).closest('input'))) {
        e.preventDefault();
        e.stopPropagation();
        if (!held.current) pick(true);
        held.current = false;
      }
    },
    onPointerDown: (e: React.PointerEvent) => {
      held.current = false;
      clearTimeout(hold.current);
      if (e.pointerType !== 'touch' || workspace.gathering || (e.target as Element).closest('.gallery-flip')) return;
      hold.current = setTimeout(() => { held.current = true; pick(false); }, 460);
    },
    onPointerUp: () => clearTimeout(hold.current),
    onPointerCancel: () => clearTimeout(hold.current),
    onPointerMove: () => clearTimeout(hold.current),
    onContextMenu: (e: React.MouseEvent) => { if (held.current) e.preventDefault(); },
  } : {};
  const edit = () => workspace?.openEditor(card.cid, false, face);
  const open = (event: { preventDefault(): void }) => {
    if (!workspace) return;
    event.preventDefault();
    if (workspace.gathering) pick(false);
    else edit();
  };
  const image = <Thumbnail card={card} side={renderFace} key={src} src={src} name={index ? '' : name} />;
  const selection = workspace && (
    <input className={workspace.gathering ? 'card-selection' : 'hover-select'} type="checkbox" aria-label={`Select ${name}`}
      checked={selected} onChange={() => pick(false)} />
  );

  if (index && workspace) {
    const number = card.collectorNumber == null ? '' : String(card.collectorNumber).padStart(3, '0');
    return (
      <div {...gestures} className="index-row" data-picked={selected} aria-current={workspace.activeEditor === card.cid}>
        {selection}
        <Link href={href} prefetch={false} aria-label={name} onNavigate={open}>{image}</Link>
        <button aria-label={`Edit ${name}`} onClick={() => workspace.gathering ? pick(false) : edit()}>
          <span>{name}</span>
          <small>
            <span className="printing"><SetMark card={card} symbols={symbols} /> {number}</span>
            {' · '}{renderTypeLine(card.faces[face], card.isToken)}
            {face ? ' · ' + new Layout(card.layout).faceLabel(face) : ''}
          </small>
        </button>
      </div>
    );
  }
  return (
    <div {...gestures} aria-current={workspace?.activeEditor === card.cid} className={`collection-card relative ${selected ? 'selected' : ''}`}>
      <Link href={href} prefetch={false} aria-label={name} onNavigate={open}
        title={workspace?.gathering ? 'Toggle selection' : name} className="block aspect-[488/684] overflow-hidden rounded-lg bg-canvas">
        {image}
      </Link>
      {dual && <FlipButton size="sm" className="gallery-flip absolute right-2 top-8" onClick={() => setFace(face ? 0 : 1)} />}
      {selection}
    </div>
  );
}

export function CardGrid({ initialCards, symbols, release = '' }: { release?: string; initialCards: SerializedCard[]; symbols: Record<string, string> }) {
  const workspace = useCollectionActions();
  const query = useSearchParams().get('q') ?? '';
  // Keep the full collection and the narrow editor sidebar independent.
  const scope = workspace?.activeEditor ? 'editor' : 'collection';
  const [preferences, setPreferences] = useState({ collection: 'gallery', editor: 'index' });
  const index = !!workspace && preferences[scope] === 'index';
  useEffect(() => {
    try {
      setPreferences({
        collection: localStorage.getItem('kp.view.collection') === 'index' ? 'index' : 'gallery',
        editor: localStorage.getItem('kp.view.editor') === 'gallery' ? 'gallery' : 'index',
      });
    } catch { /* Storage may be disabled. Keep in-memory preferences. */ }
  }, []);
  const setView = (view: 'gallery' | 'index') => {
    setPreferences(previous => ({ ...previous, [scope]: view }));
    try { localStorage.setItem('kp.view.' + scope, view); } catch { /* Session only. */ }
  };
  const anchor = useRef<string | undefined>(undefined);
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);
  const sentinel = useRef<HTMLDivElement>(null);
  const results = useMemo(() => filterCardsBasedOnSearchWithFaces(initialCards, query), [initialCards, query]);
  const active = workspace?.activeEditor;
  const position = active ? results.findIndex(r => r.card.cid === active) : -1;
  const count = Math.max(visibleCount, position + 1);
  const selectRange = (from: number, to: number) => workspace?.selectCards(
    results.slice(Math.min(from, to), Math.max(from, to) + 1)
      .map(({ card }) => ({ cid: card.cid, name: card.faces[0].name })));
  useEffect(() => {
    anchor.current = undefined;
    setVisibleCount(BATCH_SIZE);
    sentinel.current?.closest('.workspace-collection')?.scrollTo(0, 0);
  }, [query]);
  useEffect(() => {
    if (position < 0) return;
    setVisibleCount(n => Math.max(n, position + 1));
    const area = sentinel.current?.closest('.workspace-collection');
    const target = area?.querySelector('[aria-current=true]');
    if (!area || !target) return;
    const reveal = () => {
      const box = target.getBoundingClientRect(), bounds = area.getBoundingClientRect();
      if (box.top < bounds.top || box.bottom > bounds.bottom)
        area.scrollTop += box.top - bounds.top - Math.max(0, (bounds.height - box.height) / 2);
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(target);
    reveal();
    return () => observer.disconnect();
  }, [active, position, index, query]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || visibleCount >= results.length) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisibleCount(n => n + BATCH_SIZE);
    }, { rootMargin: '400px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [results, visibleCount]);

  return (
    <>
      <div className="result-tools">
        <span>{results.length} {results.length === 1 ? 'card' : 'cards'}</span>
        {workspace && query.trim() && !!results.length &&
          <button onClick={() => selectRange(0, results.length - 1)}>Select all</button>}
        {workspace && !workspace.gathering && <button aria-label="Select" title="Select cards · Shift-click or hold a card"
          onClick={workspace.chooseCards}><SquareCheck size={16} /></button>}
        {workspace && <>
          <button title="Card index" aria-label="Card index" aria-pressed={index} onClick={() => setView('index')}><List size={17} /></button>
          <button title="Gallery" aria-label="Gallery" aria-pressed={!index} onClick={() => setView('gallery')}><LayoutGrid size={16} /></button>
        </>}
      </div>
      {!results.length && <p className="py-5 text-muted">No matching cards. <Link className="underline" href="/search">Clear search</Link></p>}
      <div className={index ? 'card-index' : 'workspace-card-grid'}>
        {results.slice(0, count).map(({ card, matchingFaceIndices: [match] }, i) => (
          <Result key={card.cid + match + card.layout} pick={extend => {
            const start = extend && workspace?.selectedIds.includes(anchor.current ?? '')
              ? results.findIndex(r => r.card.cid === anchor.current) : -1;
            if (start >= 0 && start !== i) selectRange(start, i);
            else workspace?.toggleSelection(card.cid, card.faces[match].name);
            anchor.current = card.cid;
          }} card={card} match={match} index={index} symbols={symbols} release={release} />
        ))}
      </div>
      <div ref={sentinel} className="h-px" />
    </>
  );
}
