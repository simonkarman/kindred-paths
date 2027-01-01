import { loyaltyOrder, tryParseLoyaltyAbility, type Rule } from '@kindred-paths/shared';

type Bullet = { indent: boolean; label?: string; body: string };

export function parseBullet(rule?: Rule): Bullet | undefined {
  if (rule?.variant !== 'ability' || !rule.content.startsWith('{bullet} ')) return;
  let body = rule.content.slice('{bullet} '.length);
  const indent = body.startsWith('{indent}') && body.endsWith('{/indent}');
  if (indent) body = body.slice('{indent}'.length, -'{/indent}'.length);
  // Leave nonstandard wrappers and multi-mode blocks intact in the regular text field.
  if (/\{(?:\/?indent|bullet)\}/.test(body)) return;
  const named = /^\{i\}([^{}]*)\{\/i\} \{-\} (.*)$/.exec(body);
  return named ? { indent, label: named[1], body: named[2] } : { indent, body };
}

export function bulletText({ indent, label, body }: Bullet) {
  const text = label === undefined ? body : `{i}${label}{/i} {-} ${body}`;
  return '{bullet} ' + (indent ? `{indent}${text}{/indent}` : text);
}

function groups(rules: Rule[]) {
  const result: Rule[][] = [];
  for (const rule of rules) {
    const previous = result.at(-1);
    if (previous && rule.variant === 'inline-reminder') previous.push(rule);
    else result.push([rule]);
  }
  return result;
}

export function moveRule(rules: Rule[], from: number, to: number, raw: boolean) {
  const blocks = raw || rules[from]?.variant === 'inline-reminder' ? rules.map(r => [r]) : groups(rules);
  const start = blocks.findIndex(block => block.includes(rules[from]));
  const end = blocks.findIndex(block => block.includes(rules[to]));
  if (start < 0 || end < 0 || start === end) return;
  blocks.splice(end, 0, ...blocks.splice(start, 1));
  const value = blocks.flat();
  return { value, index: value.indexOf(rules[from]) };
}

export function sortLoyalty(rules: Rule[]) {
  const blocks = groups(rules).map(block => ({ block, ability: tryParseLoyaltyAbility(block[0]) }));
  return blocks.sort(({ ability: a }, { ability: b }) => {
    if (!a.success) return b.success ? -1 : 0;
    if (!b.success) return 1;
    return loyaltyOrder(b.cost) - loyaltyOrder(a.cost);
  }).flatMap(({ block }) => block);
}

export function addBullet(rules: Rule[]) {
  const blocks = groups(rules);
  const last = blocks.findLastIndex(([rule]) => parseBullet(rule) !== undefined);
  const previous = parseBullet(blocks[last]?.[0]);
  const content = bulletText({
    indent: previous?.indent ?? true, label: previous?.label === undefined ? undefined : '', body: '',
  });
  const flavor = blocks.findIndex(([rule]) => rule.variant === 'flavor');
  const index = last >= 0 ? last + 1 : flavor >= 0 ? flavor : blocks.length;
  blocks.splice(index, 0, [{ variant: 'ability', content }]);
  return blocks.flat();
}

export function addLoyalty(rules: Rule[]) {
  const costs = rules.flatMap(rule => {
    const ability = tryParseLoyaltyAbility(rule);
    return ability.success ? [loyaltyOrder(ability.cost)] : [];
  });
  if (costs.length >= 3) return;
  const prefix = !costs.some(c => c > 0) ? '+1' : costs.includes(0) || costs.some(c => c < 0) ? '-6' : '0';
  return sortLoyalty([...rules, { variant: 'ability', content: prefix + ': ' }]);
}
