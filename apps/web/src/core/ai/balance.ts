import { Card, canonical, type SerializedCard, type ScryfallLookup } from '@kindred-paths/shared';
import { contentVersion } from '../storage';
import { searchScryfall } from './scryfall';

// Use a rolling window rather than pinning a specific rotation.
export function recentPrints(now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 3);
  return 'game:paper (st:expansion or st:core) date>=' + cutoff.toISOString().slice(0, 10)
    + ' date<=' + now.toISOString().slice(0, 10);
}

export const balanceRequest = (prompt: string) => /^\/balance(?:\s|$)/i.test(prompt.trim());
export const balanceInstructions = () => '\nRun a read-only balance review. Return no changes or symbol proposals. ' +
  'The supplied recentComparisons already count as Scryfall searches. Cite two from them. Only search if missing. ' +
  'Restrict comparisons to ' + recentPrints() + '. Compare at least two distinct printed cards by exact [scryfall|Name] links, ' +
  'mana value, color requirements, stats, type, keyword, role, rarity and drawbacks. Consider both faces, ' +
  'repeatability, play patterns, Limited versus Constructed and synergy risks. Explain uncertainty and give a playtest suggestion. ' +
  'Start with exactly Balanced, Too strong, Too weak, or Inconclusive on its own line. Without close evidence use Inconclusive.';

// Only send known MTG terms and numeric filters to Scryfall. No private card text or names.
const effects = ['flying', 'vigilance', 'lifelink', 'deathtouch', 'menace', 'haste', 'trample', 'flash',
  'first strike', 'double strike', 'reach', 'ward', 'draw a card', 'destroy target', 'exile target',
  'counter target', 'create a', 'you gain', 'return target', 'deals damage', 'transform', 'landfall', 'scry'];
export function comparisonQueries(input: SerializedCard) {
  const card = new Card(input);
  const recent = recentPrints();
  const queries = card.faces.flatMap(face => {
    const types = face.types.map(type => 't:' + type).join(' ');
    const text = face.rules.map(r => r.content).join(' ').toLowerCase();
    const effect = effects.find(term => new RegExp('\\b' + term + '\\b').test(text));
    const value = face.manaValue();
    const cost = face.types.includes('land') ? '' : ' mv=' + value;
    return [
      recent + ' ' + types + (effect ? ' o:"' + effect + '"' : cost + ' r:' + card.rarity),
      recent + ' ' + types + cost,
    ];
  });
  return [...new Set(queries)].slice(0, 3);
}
export async function researchBalance(card: SerializedCard, signal?: AbortSignal) {
  const sources: ScryfallLookup[] = [];
  for (const query of comparisonQueries(card))
    sources.push(await searchScryfall(query, signal ?? AbortSignal.timeout(9000)));
  return sources;
}

export function balanceHash(card: SerializedCard) {
  const tags = { ...card.tags };
  delete tags.balanced;
  return 'v1:' + contentVersion(canonical({ ...card, tags }));
}

export function canStamp(message: string, sources: ScryfallLookup[], input: SerializedCard) {
  const self = new Set(input.faces.map(face => face.name.toLowerCase()));
  const allowed = new Set(comparisonQueries(input));
  const cited = new Set(sources.filter(s => !s.error && allowed.has(s.query))
    .flatMap(s => s.cards).filter(card => !self.has(card.name.toLowerCase()) && message.includes('[scryfall|' + card.name + ']'))
    .map(card => card.name));
  const verdicts = message.split(/\r?\n/).map(line => line.replace(/[*#.!]/g, '').trim().toLowerCase())
    .filter(line => ['balanced', 'too weak', 'too strong', 'inconclusive'].includes(line));
  return verdicts.length === 1 && verdicts[0] === 'balanced' && cited.size >= 2;
}
