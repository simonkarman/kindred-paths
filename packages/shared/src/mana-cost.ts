import {
  cardColors, colorToShort, hybridManaToShort, hybridManaTypes, isHybridMana, toOrderedColors, type Mana,
} from './colors';
import type { ManaCost } from './serialized-card-face';

export function manaSymbolText(key: Mana): string {
  if (key === 'generic') return '1';
  if (key === 'x') return 'x';
  if (key === 'colorless') return 'c';
  return isHybridMana(key) ? hybridManaToShort(key) : colorToShort(key);
}

const hybrids = [...hybridManaTypes].sort((a, b) => hybridManaToShort(a).localeCompare(hybridManaToShort(b)));

// Keep the preview, printed card, and clipboard in the same order, even during incomplete edits.
export function orderedManaSymbols(cost: ManaCost): { key: Mana; symbol: string }[] {
  if (!cost) return [];
  const colors = toOrderedColors(cardColors.filter(key => cost[key]));
  const keys: Mana[] = ['x', 'generic', 'colorless', ...hybrids, ...colors];
  const result = keys.flatMap<{ key: Mana; symbol: string }>(key => {
    const n = cost[key] ?? 0;
    if (key === 'generic') return n ? [{ key, symbol: String(n) }] : [];
    return Array.from({ length: n }, () => ({ key, symbol: manaSymbolText(key) }));
  });
  return result.length ? result : [{ key: 'generic', symbol: '0' }];
}

export function formatManaCost(cost: ManaCost): string {
  return orderedManaSymbols(cost).map(({ symbol }) => '{' + symbol + '}').join('');
}

const bySymbol = new Map<string, Mana>();
for (const key of ['x', 'colorless', ...cardColors, ...hybridManaTypes] as const) {
  const symbol = manaSymbolText(key);
  bySymbol.set(symbol, key);
  if (isHybridMana(key)) bySymbol.set(symbol.split('/').reverse().join('/'), key);
}

type ParsedCost = { ok: true; cost: ManaCost } | { ok: false; error: string };

/** Accept compact shorthand, braced Oracle symbols or a mix, consuming the entire input. */
export function parseManaCost(text: string): ParsedCost {
  const input = text.trim().toLowerCase();
  if (!input) return { ok: true, cost: undefined };
  if (input === '0' || input === '{0}') return { ok: true, cost: {} };
  const cost: NonNullable<ManaCost> = {};
  const token = /\s+|\{([^{}\s]+)\}|[wubrg]\/[wubrg]|[wubrgcx◇]|\d+/y;
  while (token.lastIndex < input.length) {
    const match = token.exec(input);
    if (!match) return { ok: false, error: 'Use a cost like 2WU or {2}{W/U}. Check the braces and symbols.' };
    const value = match[1] ?? match[0];
    if (!value.trim()) continue;
    if (/^\d+$/.test(value)) {
      if (value.startsWith('0')) return { ok: false, error: 'Use 0 on its own for a zero cost.' };
      if (cost.generic) return { ok: false, error: 'Combine generic mana into one number.' };
      if (!Number.isSafeInteger(Number(value))) return { ok: false, error: 'That number is too large.' };
      cost.generic = Number(value);
      continue;
    }
    const key = bySymbol.get(value === '◇' ? 'c' : value);
    if (!key) return { ok: false, error: 'Use W, U, B, R, G, C, X or a hybrid pair like W/U.' };
    cost[key] = (cost[key] ?? 0) + 1;
  }
  return { ok: true, cost };
}
