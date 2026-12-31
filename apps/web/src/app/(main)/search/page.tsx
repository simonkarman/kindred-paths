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

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  // Static export: no searchParams access; CardGrid reads ?q= client-side on mount.
  const q = IS_STATIC ? '' : (await searchParams).q;

  const initialCards = await browseCards();

  return (
    <main className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-8">
      <CardGrid initialQuery={q ?? ''} initialCards={initialCards} />
    </main>
  );
}
