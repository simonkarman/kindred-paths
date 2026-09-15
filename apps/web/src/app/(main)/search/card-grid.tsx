'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { filterCardsBasedOnSearch, Layout, type SerializedCard } from '@kindred-paths/shared';
import { useCollectionActions } from '@/components/workspace/model';
import { cardPreviewKey } from '@/lib/card-preview-key';
import { FlipButton } from '@/components/flip-button';
import { assetPath, IS_STATIC_EXPORT } from '@/lib/asset-path';

const BATCH_SIZE = 48;

function CardTile({ card }: { card: SerializedCard }) {
  const workspace = useCollectionActions();
  const [loaded, setLoaded] = useState(false);
  const [faceIndex, setFaceIndex] = useState(0);
  const isDual = useMemo(() => new Layout(card.layout).isDualRenderLayout(), [card.layout]);
  const renderFace = isDual && faceIndex < card.faces.length ? faceIndex : 0;
  const version = useMemo(() => cardPreviewKey(card), [card]);
  const face = card.faces[renderFace];
  const href = renderFace === 0 ? `/card/${card.cid}` : `/card/${card.cid}?face=${renderFace}`;
  // Thumbnails: static → /renders/<cid>-<face>.thumb.webp; dynamic → /api/render with variant=thumb.
  const src = IS_STATIC_EXPORT
    ? assetPath(`/renders/${card.cid}-${renderFace}.thumb.webp`)
    : `/api/render/${card.cid}/${renderFace}?variant=thumb&v=${version}`;

  return (
    <div className={`collection-card ${workspace?.selectedIds.includes(card.cid) ? 'selected' : ''}`}>
      <Link href={href} className="group relative block aspect-[488/684] w-full">
        <div className="absolute inset-0 overflow-hidden rounded-lg border border-line bg-navy-50 shadow-sm transition-shadow group-hover:shadow-md">
          {!loaded && <div className="absolute inset-0 animate-pulse bg-navy-100" />}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={src}
            src={src}
            alt={face.name}
            loading="lazy"
            decoding="async"
            fetchPriority="low"
            onLoad={() => setLoaded(true)}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
          />
        </div>
        {isDual && (
          <FlipButton
            size="sm"
            className="absolute right-2 top-8"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setLoaded(false);
              setFaceIndex((i) => (i + 1) % card.faces.length);
            }}
          />
        )}
      </Link>
      {workspace && (
        <button
          className="card-edit-action"
          aria-label={`Edit ${card.faces[0].name}`}
          onClick={() => workspace.openEditor(card.cid)}
        >
          Edit
        </button>
      )}
      {workspace?.gathering && (
        <input
          className="card-selection"
          type="checkbox"
          aria-label={`Select ${card.faces[0].name}`}
          checked={workspace.selectedIds.includes(card.cid)}
          onChange={() => workspace.toggleSelection(card.cid)}
        />
      )}
    </div>
  );
}

export function CardGrid({
  initialQuery,
  initialCards,
}: {
  initialQuery: string;
  initialCards: SerializedCard[];
}) {
  // Cards are provided as a prop by the server component (search/page.tsx) — no runtime
  // fetch, works identically in dynamic and static export builds. See
  // docs/v2-phase1d-static-export.md §5.2 for the rationale.
  const [query, setQuery] = useState(initialQuery);
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // The header's search bar drives navigation (?q=...); when it changes, sync local state.
  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  // Static export cannot read searchParams at build time, so `initialQuery` is always ''
  // in that mode. Pick up ?q= from the browser URL on mount so bookmarks + header search
  // still work in the exported site.
  useEffect(() => {
    if (!IS_STATIC_EXPORT) return;
    if (typeof window === 'undefined') return;
    const q = new URLSearchParams(window.location.search).get('q');
    if (q) setQuery(q);
  }, []);

  const filtered = useMemo(() => {
    if (!query.trim()) return initialCards;
    try {
      return filterCardsBasedOnSearch(initialCards, query);
    } catch {
      // An invalid/partial query (e.g. a trailing "tag:") should never blank the grid.
      return initialCards;
    }
  }, [initialCards, query]);

  // A new search resets how far the progressive reveal has scrolled.
  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [query]);

  const visibleCards = filtered.slice(0, visibleCount);
  const hasMore = visibleCount < filtered.length;

  // Progressive reveal: grow the visible window as the sentinel scrolls near the viewport,
  // instead of mounting (and rendering <img> tags for) the whole collection at once.
  useEffect(() => {
    if (!hasMore) return;
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((count) => count + BATCH_SIZE);
        }
      },
      { rootMargin: '800px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore]);

  return (
    <div>
      <div
        className={
          IS_STATIC_EXPORT
            ? 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
            : 'workspace-card-grid'
        }
      >
        {visibleCards.map((card) => (
          <CardTile key={card.cid} card={card} />
        ))}
      </div>

      {hasMore && <div ref={sentinelRef} className="h-1" />}

      <p className="w-full text-right text-sm text-muted mt-4">
        {filtered.length} of {initialCards.length} card{initialCards.length === 1 ? '' : 's'}
      </p>
    </div>
  );
}
