import { Layout, type SerializedCard } from '@kindred-paths/shared';
import { cardDiff } from '@/core/workspace/card-diff';

function describe(path: string, before: SerializedCard, after: SerializedCard) {
  const match = /^faces\[(\d+)\]\.?/.exec(path);
  const index = Number(match?.[1]);
  const card = after.faces[index] ? after : before;
  const face = match ? new Layout(card.layout).faceLabel(index) : '';
  const field = path.replace(/^faces\[\d+\]\.?/, '')
    .replace(/rules\[(\d+)\]/, (_, n) => 'rule ' + (Number(n) + 1))
    .replace(/\.content$/, '').replace(/pt\./, '').replace(/\./g, ' · ')
    .replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return [face, field && field[0].toUpperCase() + field.slice(1)].filter(Boolean).join(' · ');
}

function display(raw: string): string {
  const value = JSON.parse(raw);
  if (Array.isArray(value)) return value.map(item => display(JSON.stringify(item))).join('\n');
  if (value && typeof value === 'object')
    return Object.entries(value).map(([k, v]) => k + ' · ' + display(JSON.stringify(v))).join('\n');
  return String(value) || '(empty)';
}

export function SuggestionDiff({ before, after }: { before: SerializedCard; after: SerializedCard }) {
  return <div className="suggestion-diff" aria-label="Proposed changes">
    {cardDiff({ before, after }).map(row => <div key={row.path}>
      <small>{describe(row.path, before, after)}</small>
      {row.before !== undefined && <del><span>−</span>{display(row.before)}</del>}
      {row.after !== undefined && <ins><span>+</span>{display(row.after)}</ins>}
    </div>)}
  </div>;
}
