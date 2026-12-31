import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Card, filterCardsBasedOnSearchWithFaces } from '@kindred-paths/shared';

test('art searches return the matching faces, including negation and compound filters', () => {
  const card = Card.new('transform').toJson();
  card.faces[0].name = 'Basket';
  card.faces[1].name = 'Fighter';
  card.faces[1].art = 'fighter.jpg';
  const matches = (q: string) => filterCardsBasedOnSearchWithFaces([card], q).flatMap(r => r.matchingFaceIndices);
  assert.deepEqual(matches('is:art'), [1]);
  assert.deepEqual(matches('is!:art'), [0]);
  assert.deepEqual(matches('basket is:art'), []);
  assert.deepEqual(matches('fighter IS:ART'), [1]);
  assert.deepEqual(matches(''), [0, 1]);
});

test('is:public matches the published collection across sets, with a strict boolean and both faces', () => {
  const card = Card.new('transform').toJson();
  const cards = [{ public: true, set: 'LAB' }, { public: true }, { public: 'true' }, { public: false },
    { set: 'KMR' }, { public: true, deleted: true }].map(tags => ({ ...card, tags }));
  const search = (query: string) => filterCardsBasedOnSearchWithFaces(cards, query);
  assert.deepEqual(search('is:public').map(m => m.card), cards.slice(0, 2));
  assert.deepEqual(search('IS:PUBLIC set:lab').map(m => m.matchingFaceIndices), [[0, 1]]);
  assert.deepEqual(search('is!:public').map(m => m.card), cards.slice(2));
});
