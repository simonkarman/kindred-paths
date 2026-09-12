import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Card, SerializedCardSchema } from '@kindred-paths/shared';
import { draftToRenderables, structureKey } from '../cardconjurer/browser.js';

const project = (card = Card.new('normal').toJson()) => draftToRenderables(card, [])[0];

test('browser entry imports in Node without DOM, native renderer or filesystem work', () => {
  assert.equal(typeof structureKey, 'function');
});
test('incomplete text is renderable without weakening save validation', () => {
  const draft = Card.new('normal').toJson(); draft.faces[0].name = '';
  assert.equal(project(draft).name, '');
  assert.equal(SerializedCardSchema.safeParse(draft).success, false);
});
test('text values stay warm, changes to shape rebuild', () => {
  const base = project(); base.rules = 'Draw a card.'; base.hasRules = true;
  const warm = structuredClone(base); warm.name = 'Changed'; warm.rules = 'Draw two cards.';
  warm.manaCost = '{3}'; warm.pt = { power: 4, toughness: 5 };
  assert.equal(structureKey(base), structureKey(warm));
  for (const change of [
    { subtypes: ['vehicle'] }, { pt: undefined }, { color: ['red'] },
    { manaCost: '{w/u}' }, { supertype: 'legendary' }, { art: 'another.png' }, { tags: { borderless: true } },
  ]) assert.notEqual(structureKey(base), structureKey({ ...base, ...change } as typeof base));
});
test('land production rules and planeswalker geometry are structural', () => {
  const token = { ...project(), isToken: true, hasRules: false };
  assert.notEqual(structureKey(token), structureKey({ ...token, hasRules: true }));
  const land = { ...project(), types: ['land'] as ['land'], rules: '{t}: Add {w}.' };
  assert.notEqual(structureKey(land), structureKey({ ...land, rules: '{t}: Add {u}.' }));
  const pw = { ...project(), types: ['planeswalker'] as ['planeswalker'], loyaltyAbilities: [{ cost: 1, content: 'Draw.' }] };
  assert.notEqual(structureKey(pw), structureKey({ ...pw, loyaltyAbilities: [{ cost: -1, content: 'Draw.' }] }));
});
test('both faces project dependencies; adventure produces one combined image', () => {
  const modal = Card.new('modal').toJson();
  const before = draftToRenderables(modal, []); modal.faces[1].pt = { power: 8, toughness: 8 };
  const after = draftToRenderables(modal, []);
  assert.notEqual(before[0].mdfc?.otherCardType, after[0].mdfc?.otherCardType);
  const transform = Card.new('transform').toJson(); transform.faces[1].pt = { power: 9, toughness: 9 };
  assert.deepEqual(draftToRenderables(transform, [])[0].transform, { side: 'front', flipText: '9/9' });
  const adventure = Card.new('adventure').toJson(); adventure.faces[1].name = 'A new spell';
  const combined = draftToRenderables(adventure, []);
  assert.equal(combined.length, 1); assert.equal(combined[0].adventure?.title, 'A new spell');
});
