import { setTimeout as pause } from 'node:timers/promises';
import type { ScryfallLookup } from '@kindred-paths/shared';

type Face = {
  name: string; mana_cost?: string; type_line?: string; oracle_text?: string;
  power?: string; toughness?: string; loyalty?: string;
};
type RecordCard = Face & {
  cmc?: number; released_at?: string; set_name?: string; set_type?: string; games?: string[];
  scryfall_uri: string; rarity: string; card_faces?: Face[];
};
const oracle = (face: Face) => [
  face.name, face.mana_cost, face.type_line, face.oracle_text,
  face.power != null ? `${face.power}/${face.toughness}` : face.loyalty,
].filter(Boolean).join('\n');

// Share a small cache and space requests across concurrent chats on this server.
const cache = new Map<string, { expires: number; lookup: ScryfallLookup }>();
let nextSlot = 0;
export async function searchScryfall(query: string, signal: AbortSignal): Promise<ScryfallLookup> {
  const empty = { query, total: 0, cards: [] };
  if (!query || query.length > 200 || /[\r\n]|https?:\/\//i.test(query))
    throw new Error('Use a short public Scryfall query.');
  const cached = cache.get(query);
  if (cached && cached.expires > Date.now()) return cached.lookup;
  const wait = Math.max(0, nextSlot - Date.now());
  nextSlot = Date.now() + wait + 150;
  if (wait) await pause(wait, undefined, { signal });
  try {
    const url = new URL('https://api.scryfall.com/cards/search');
    url.searchParams.set('q', query);
    const response = await fetch(url, {
      headers: { 'User-Agent': 'KindredPaths/2.0 (https://github.com/simonkarman/kindred-paths)', Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    if (response.status === 404) return empty;
    if (!response.ok) return { ...empty, error: 'Scryfall search failed (' + response.status + ').' };
    const body = await response.json() as { total_cards: number; data: RecordCard[] };
    const cards = body.data.slice(0, 5).map(card => {
      const link = new URL(card.scryfall_uri);
      if (link.origin !== 'https://scryfall.com' || !link.pathname.startsWith('/card/'))
        throw new Error('Unexpected Scryfall URL');
      return {
        name: card.name, url: link.origin + link.pathname, rarity: card.rarity,
        paperSetDate: card.games?.includes('paper') && ['expansion', 'core'].includes(card.set_type ?? '')
          ? card.released_at : undefined,
        oracle: [(card.card_faces ?? [card]).map(oracle).join('\n//\n'),
          card.cmc == null ? '' : 'Mana value ' + card.cmc, card.set_name, card.released_at].filter(Boolean).join('\n'),
      };
    });
    const lookup = { query, total: body.total_cards, cards };
    if (cache.size >= 64) cache.delete(cache.keys().next().value!);
    cache.set(query, { lookup, expires: Date.now() + 300000 });
    return lookup;
  } catch {
    signal.throwIfAborted();
    return { ...empty, error: 'Scryfall was unavailable. No printed details were verified.' };
  }
}
