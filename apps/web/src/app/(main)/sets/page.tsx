import Link from 'next/link';
import { isPublicCard } from '@kindred-paths/shared';
import { ArrowUpRight, Globe, Layers, Shapes } from 'lucide-react';
import { browseCards } from '../browse-cards';

export default async function Sets() {
  const cards = await browseCards();
  const sets = new Map<string, number>();
  for (const card of cards) {
    const tag = card.tags?.set;
    if (typeof tag !== 'string' || !tag.trim()) continue;
    const name = tag.trim().toUpperCase();
    sets.set(name, (sets.get(name) ?? 0) + 1);
  }
  return (
    <main>
      <div className="set-directory">
        <h1>Card collection</h1>
        <Link href="/search"><Layers size={17} />All cards <span>{cards.length}</span></Link>
        <Link href="/search?q=is%3Apublic"><Globe size={17} />Public cards <span>{cards.filter(isPublicCard).length}</span></Link>
        <div className="set-title"><h2>Sets</h2>
          {process.env.NEXT_PUBLIC_KP_STATIC !== 'true' &&
          <Link href="/sets/symbols"><Shapes size={15} />Set symbols</Link>}
        </div>
        <div className="set-grid">
          {[...sets].sort(([a], [b]) => a.localeCompare(b)).map(([set, count]) => (
            <Link key={set} href={'/search?q=' + encodeURIComponent('set:"' + set + '"')}>
              {set} <span>{count}</span><ArrowUpRight size={15} />
            </Link>
          ))}
        </div>
        {!sets.size && <p className="text-muted">Cards with a set tag will appear here.</p>}
      </div>
    </main>
  );
}
