import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Card } from '@kindred-paths/shared';
import { cardDiff } from '../card-diff';

test('card review isolates tag, face and rule changes and skips unchanged array tails', () => {
  const before = Card.new('transform').toJson();
  before.tags = { 'art/zoom': 125, set: 'har' };
  before.faces[1].rules = [{ variant: 'ability', content: 'Draw a card.' }];
  const after = structuredClone(before);
  after.tags = { set: 'har', 'art/zoom': 135 };
  after.faces[0].name = 'Facing Wind';
  after.faces[1].rules!.unshift({ variant: 'ability', content: 'Scry 1.' });
  const result = cardDiff({ before, after });
  assert.equal(result.length, 3);
  assert.deepEqual(result.find(d => d.path === 'tags["art/zoom"]'),
    { path: 'tags["art/zoom"]', before: '125', after: '135' });
  assert.equal(result.find(d => d.path === 'faces[0].name')?.after, '"Facing Wind"');
  assert.match(result.find(d => d.path === 'faces[1].rules[0]')!.after!, /Scry 1/);
  assert.deepEqual(cardDiff({ before, after: structuredClone(before) }), []);
});

test('reviewing creation and deletion shows the entire card on the corresponding side', () => {
  const card = Card.new('normal').toJson();
  const text = JSON.stringify(card, null, 2);
  assert.deepEqual(cardDiff({ after: card }), [{ path: 'Card', before: undefined, after: text }]);
  assert.deepEqual(cardDiff({ before: card }), [{ path: 'Card', before: text, after: undefined }]);
});
