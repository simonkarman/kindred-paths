import type { RecentCardChange } from '@kindred-paths/shared';

export type CardDifference = { path: string; before?: string; after?: string };
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// Compare values, ignoring whitespace and object key order. Preserve array order.
// A new or removed subtree is one block so entire rules stay readable.
export function cardDiff({ before, after }: Pick<RecentCardChange, 'before' | 'after'>) {
  const changes: CardDifference[] = [];
  function visit(path: string, a: unknown, b: unknown) {
    if (a === b) return;
    if (object(a) && object(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const child = /^[a-zA-Z_]\w*$/.test(key) ? (path ? path + '.' : '') + key : path + '[' + JSON.stringify(key) + ']';
        visit(child, Object.hasOwn(a, key) ? a[key] : undefined, Object.hasOwn(b, key) ? b[key] : undefined);
      }
    } else if (Array.isArray(a) && Array.isArray(b)) {
      // Ignore an unchanged tail when a rule was inserted or removed above it.
      let endA = a.length, endB = b.length;
      while (endA && endB && JSON.stringify(a[endA - 1]) === JSON.stringify(b[endB - 1])) {
        endA -= 1;
        endB -= 1;
      }
      for (let i = 0; i < Math.max(endA, endB); i++)
        visit(path + '[' + i + ']', i < endA ? a[i] : undefined, i < endB ? b[i] : undefined);
    } else {
      changes.push({ path: path || 'Card', before: JSON.stringify(a, null, 2), after: JSON.stringify(b, null, 2) });
    }
  }
  visit('', before, after);
  return changes;
}
