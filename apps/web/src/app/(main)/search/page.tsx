import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bundledSymbolPath, symbolCatalog } from '@/core/collection/symbols';
import { contentVersion } from '@/core/storage';
import { getCollectionPath } from '@/core/config';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { browseCards } from '../browse-cards';
import { CardGrid } from './card-grid';

const IS_STATIC = process.env.NEXT_PUBLIC_KP_STATIC === 'true';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}): Promise<Metadata> {
  // Static export can't read per-request searchParams at build time; the client picks
  // up ?q= from window.location on mount instead (see CardGrid).
  if (IS_STATIC) return {};
  const { q } = await searchParams;
  if (!q || !q.trim()) return {};
  return { title: q };
}

async function CardResults() {
  const cards = await browseCards();
  const files = IS_STATIC ? [] : await readdir(join(getCollectionPath(), 'symbols')).catch(() => []);
  const symbols = files.filter(file => /^[a-z0-9]{3}-[curm]\.svg$/.test(file));
  const versions = Object.fromEntries(await Promise.all(symbols.map(async file => [
    file, contentVersion(await readFile(join(getCollectionPath(), 'symbols', file), 'utf8')).slice(0, 12),
  ])));
  const marks: Record<string, string> = {};
  const used = new Set(cards.map(card => String(card.tags?.set).toUpperCase()));
  for (const { code, bundled } of IS_STATIC ? [] : await symbolCatalog()) {
    if (!used.has(code)) continue;
    for (const rarity of bundled)
      marks[code.toLowerCase() + '-' + rarity[0] + '.svg'] = bundledSymbolPath(code.toLowerCase(), rarity);
  }
  for (const file of symbols) {
    marks[file] = 'official/custom/' + file + '?v=' + versions[file];
  }
  return <CardGrid initialCards={cards} symbols={marks} release={process.env.KP_RENDER_VERSION ?? ''} />;
}

function GallerySkeleton() {
  return (
    <>
      <div className="result-tools h-[53px]" role="status">Loading cards…</div>
      <div className="workspace-card-grid" aria-hidden="true">
        {Array.from({ length: 18 }, (_, i) => <span key={i} className="card-skeleton aspect-[488/684]" />)}
      </div>
    </>
  );
}

export default function SearchPage() {
  return (
    <main className="search-page">
      <Suspense fallback={<GallerySkeleton />}><CardResults /></Suspense>
    </main>
  );
}
