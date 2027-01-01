import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatManaCost, hybridManaTypes, parseManaCost, type ManaCost } from '@kindred-paths/shared';

function parse(text: string) {
  const result = parseManaCost(text);
  assert.ok(result.ok, text);
  return result.cost;
}

test('mana notation normalizes mixed case, brace notation, whitespace and reversed hybrids', () => {
  assert.deepEqual(parse(' W{2} \n u/W c X {r} '), { generic: 2, white: 1, 'white/blue': 1, colorless: 1, x: 1, red: 1 });
  assert.equal(formatManaCost(parse('W2U/W◇XR')), '{x}{2}{c}{w/u}{r}{w}');
  assert.equal(formatManaCost(parse('2wu')), '{2}{w}{u}');
  assert.equal(formatManaCost(parse('12{w/u}r/bU/B')), '{12}{b/r}{u/b}{w/u}');
  for (const key of hybridManaTypes) {
    const cost: ManaCost = { [key]: 2 };
    assert.deepEqual(parse(formatManaCost(cost).toUpperCase()), cost);
  }
});

test('missing, zero and X-only costs are distinct and round-trip', () => {
  assert.equal(parse(''), undefined);
  assert.deepEqual(parse('0'), {});
  assert.deepEqual(parse('{0}'), {});
  assert.equal(formatManaCost(undefined), '');
  assert.equal(formatManaCost({}), '{0}');
  assert.equal(formatManaCost(parse('XX')), '{x}{x}');
});

test('invalid input never yields a partial replacement', () => {
  for (const text of ['2W/', '{G', '2{B}}', 'W/W', 'X0', '1{2}', '2W/P', '2W bonus', '{2/U}', '99999999999999999999']) {
    assert.equal(parseManaCost(text).ok, false, text);
  }
});
