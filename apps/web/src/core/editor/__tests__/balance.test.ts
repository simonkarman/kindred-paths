import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Card, createDraft, updateDraft } from '@kindred-paths/shared';
import { balanceHash, canStamp, comparisonQueries } from '../../ai/balance';
import { requestEditorAI } from '../../ai/editor';

test('balance uses recent public comparisons, checks citations and expires on edit', async t => {
  const card = Card.new('normal').toJson();
  card.faces[0].name = 'Secret Research';
  const queries = comparisonQueries(card);
  assert.ok(queries.some(q => q.includes('t:creature mv=1')));
  assert.ok(queries.every(q => q.includes('date>=') && !q.includes('Secret')));
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    total_cards: 2,
    data: ['Alpha', 'Beta'].map(name => ({
      games: ['paper'], set_type: 'expansion', released_at: new Date().toISOString().slice(0, 10),
      name, rarity: 'common', cmc: 1, scryfall_uri: 'https://scryfall.com/card/test/' + name,
    })),
  }));
  const message = 'Test Sentinel\n\nBalanced\n[scryfall|Alpha] and [scryfall|Beta]';
  const result = await requestEditorAI({ card, face: 0, mode: 'change', prompt: '/balance', revision: 1 }, async input => {
    assert.match(input.prompt, /Mana value 1/);
    return { message, options: [] };
  });
  const sources = result.sources!;
  assert.deepEqual(result.options, []);
  assert.equal(result.balanceHash, balanceHash(card));
  assert.ok(!canStamp('Balanced\n[scryfall|Alpha]', sources, card));
  assert.ok(!canStamp(message + '\nInconclusive', sources, card));
  assert.ok(!canStamp(message.replace('Balanced', 'Too strong'), sources, card));
  assert.ok(canStamp(message, sources.map(s => ({ ...s, query: 't:creature' })), card));
  assert.ok(!canStamp(message, sources.map(s => ({
    ...s, cards: s.cards.map(c => ({ ...c, paperSetDate: '2000-01-01' })),
  })), card));
  const stamped = updateDraft(createDraft(card), {
    type: 'set', patch: { property: 'tags', value: { ...card.tags, balanced: result.balanceHash } },
  });
  assert.equal(balanceHash(stamped.card), result.balanceHash);
  const changed = updateDraft(stamped, { type: 'set', patch: { property: 'name', face: 0, value: 'New name' } });
  assert.equal(changed.card.tags?.balanced, undefined);
  assert.equal(updateDraft(changed, { type: 'undo' }).card.tags?.balanced, result.balanceHash);
});
