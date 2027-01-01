import { browseCards } from '../../browse-cards';
import { SymbolLibrary } from './symbol-library';

export default async function Symbols() {
  const counts: Record<string, number> = {};
  for (const card of await browseCards()) {
    const code = String(card.tags?.set ?? '').toUpperCase();
    if (!/^[A-Z0-9]{3}$/.test(code)) continue;
    const key = code + '-' + card.rarity;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return <SymbolLibrary counts={counts} />;
}
