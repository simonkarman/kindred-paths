import { computePlaneswalkerData, fitCrowdedAbilities } from '../cardconjurer/planeswalker-data.js';
import { positionArt } from '../cardconjurer/art-placement.js';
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
test('crowded planeswalkers use one measured type size and never push the ultimate past the frame', () => {
  const data = computePlaneswalkerData({
    ...project(), types: ['planeswalker'], hasRules: true, rules: 'A'.repeat(68),
    loyaltyAbilities: [
      { cost: 1, content: 'B'.repeat(60) }, { cost: -3, content: 'C'.repeat(41) },
      { cost: -10, content: 'D'.repeat(195) },
    ],
  })!;
  assert.equal(data.crowded, true);
  fitCrowdedAbilities(data, (i, offset) => (99 + offset) * [2, 2, 1, 4][i]);
  assert.equal(data.rulesFontSize, -32);
  assert.deepEqual(data.abilities.map(a => a.height), [228, 229, 161, 362]);
  assert.equal(data.abilities[3].startHeight, 618);
  fitCrowdedAbilities(data, i => i === 3 ? 1500 : 200);
  assert.equal(data.abilities[3].startHeight + data.abilities[3].height, 980);
  const sparse = computePlaneswalkerData({
    ...project(), types: ['planeswalker'], hasRules: false, loyaltyAbilities: [{ cost: 1, content: 'Draw.' }],
  })!;
  fitCrowdedAbilities(sparse, () => assert.fail('short abilities should retain their original layout'));
  assert.equal(sparse.rulesFontSize, -18);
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

test('art placement is per face, bounded, and does not invalidate the loaded art', () => {
  const draft = Card.new('transform').toJson();
  for (const f of draft.faces) f.art = 'art.png';
  const base = project(draft);
  draft.tags = { 'art/zoom': 125, 'art/back/y': -99, 'art/back/rotate': 4 };
  const [front, back] = draftToRenderables(draft, []);
  assert.equal(structureKey(front), structureKey(base));
  assert.deepEqual(front.artPlacement, { zoom: 125, x: 0, y: 0, rotate: 0 });
  assert.deepEqual(back.artPlacement, { zoom: 100, x: 0, y: -35, rotate: 4 });
  const fit = { artX: 0, artY: 0, artZoom: 2, artRotate: 0 };
  const image = { width: 400, height: 200 }, size = { width: 1000, height: 2000 };
  assert.deepEqual(positionArt(fit, image, size, front.artPlacement),
    { artX: -0.1, artY: -0.025, artZoom: 2.5, artRotate: 0 });
  assert.equal(positionArt(fit, image, size), fit);
});
