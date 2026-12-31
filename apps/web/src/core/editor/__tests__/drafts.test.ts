import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Card,
  Layout, changedProperties,
  createDraft,
  updateDraft,
  canonical,
  isDraftDirty,
  savedDraft,
  validateDraft,
  editorProperties,
  propertyValue,
  reminderFor,
  type DraftSession,
  type FieldPatch,
} from '@kindred-paths/shared';
const base = () => {
  const card = Card.new('normal').toJson();
  card.faces[0].name = 'Test Sentinel';
  card.faces[0].subtypes = ['human', 'wizard'];
  card.faces[0].manaCost = { blue: 2, generic: 3 };
  return createDraft(card, 'saved-v1');
};
const set = (s: DraftSession, property: FieldPatch['property'], value?: unknown, face = 0) =>
  updateDraft(s, { type: 'set', patch: { property, value, face } });
test('incomplete text and art remain editable, but strict save validation blocks them', () => {
  let s = set(base(), 'name', '');
  s = set(s, 'art', 'a');
  assert.equal(s.card.faces[0].name, '');
  assert(validateDraft(s.card).some((e) => e.property === 'name'));
  assert(validateDraft(s.card).some((e) => e.property === 'art'));
});
test('type conversion restores mana when leaving land, and Vehicle subtype drives P/T', () => {
  let s = set(base(), 'types', { types: ['land'] });
  assert.equal(s.card.faces[0].manaCost, undefined);
  assert.equal(s.card.faces[0].pt, undefined);
  s = set(s, 'types', { types: ['artifact'] });
  assert.deepEqual(s.card.faces[0].manaCost, { generic: 3, blue: 2 });
  s = set(s, 'subtypes', ['vehicle']);
  assert.deepEqual(s.card.faces[0].pt, { power: 2, toughness: 2 });
  s = set(s, 'pt', { power: 5, toughness: 6 });
  s = set(s, 'subtypes', []);
  assert.equal(s.card.faces[0].pt, undefined);
  s = set(s, 'subtypes', ['vehicle']);
  assert.deepEqual(s.card.faces[0].pt, { power: 5, toughness: 6 });
  assert.deepEqual(validateDraft(s.card), []);
});
test('PW conversion preserves authored subtype, name, and flavor through a round trip', () => {
  let s = set(base(), 'rules', [
    { variant: 'ability', content: 'Draw a card.' },
    { variant: 'flavor', content: 'Knowledge is a patient friend.' },
  ]);
  const before = structuredClone(s.card);
  s = set(s, 'types', { types: ['planeswalker'] });
  assert.equal(s.card.faces[0].name, 'Test Sentinel, Planeswalker');
  assert.equal(s.card.faces[0].loyalty, 3);
  assert.deepEqual(validateDraft(s.card), []);
  s = set(s, 'types', { types: ['creature'] });
  assert.equal(s.card.faces[0].name, before.faces[0].name);
  assert.deepEqual(s.card.faces[0].subtypes, before.faces[0].subtypes);
  assert.deepEqual(s.card.faces[0].rules, before.faces[0].rules);
  assert.equal(s.card.faces[0].loyalty, undefined);
  assert.deepEqual(validateDraft(s.card), []);
});
test('removed secondary face is recoverable without losing new primary-face edits', () => {
  let s = set(base(), 'layout', 'modal');
  s = set(s, 'name', 'Hidden Harbor', 1);
  s = set(s, 'rules', [{ variant: 'ability', content: 'Draw two cards.' }], 1);
  s = set(s, 'layout', 'normal');
  s = set(s, 'name', 'Revised Sentinel');
  s = set(s, 'layout', 'modal');
  assert.equal(s.card.faces[0].name, 'Revised Sentinel');
  assert.equal(s.card.faces[1].name, 'Hidden Harbor');
  assert.equal(s.card.faces[1].rules?.[0].content, 'Draw two cards.');
});
test('all layout transitions remove incompatible planeswalkers and keep domain validity', () => {
  for (const layout of ['normal', 'modal', 'adventure', 'transform']) {
    let s = set(base(), 'types', { types: ['planeswalker'] });
    s = set(s, 'layout', layout);
    assert.deepEqual(validateDraft(s.card), [], layout);
  }
});
test('token conversion is common and single-face, restoring earlier rarity and mana when disabled', () => {
  let s = set(base(), 'rarity', 'mythic');
  s = set(s, 'layout', 'modal');
  s = set(s, 'name', 'Other Sentinel', 1);
  s = set(s, 'types', { types: ['creature'], isToken: true });
  assert.equal(s.card.layout, 'normal');
  assert.equal(s.card.rarity, 'common');
  assert.deepEqual(s.card.faces[0].givenColors, []);
  assert.deepEqual(validateDraft(s.card), []);
  s = set(s, 'types', { types: ['creature'] });
  assert.equal(s.card.rarity, 'mythic');
  assert.deepEqual(s.card.faces[0].manaCost, { generic: 3, blue: 2 });
  s = set(s, 'layout', 'modal');
  assert.equal(s.card.faces[1].name, 'Other Sentinel');
});
test('revert restores absent values and uses the correct back-face setting', () => {
  let s = set(base(), 'layout', 'transform');
  s = savedDraft(s, s.card, 'saved-v2');
  s = set(s, 'setting', 'A city on the reverse side', 1);
  assert.equal(s.card.tags?.['setting-back'], 'A city on the reverse side');
  s = updateDraft(s, { type: 'revert', property: 'setting', face: 1 });
  assert.equal(s.card.tags?.['setting-back'], undefined);
  s = set(s, 'loyalty', 5);
  s = updateDraft(s, { type: 'revert', property: 'loyalty' });
  assert.equal(s.card.faces[0].loyalty, undefined);
  s = set(s, 'art', 'image.png');
  s = updateDraft(s, { type: 'revert', property: 'art' });
  assert.equal(s.card.faces[0].art, undefined);
  assert.equal(editorProperties.length, 16);
});
test('history coalesces typing, includes conversion stash, and undo after Save is unsaved', () => {
  const initial = base();
  let s = initial;
  for (let i = 0; i < 3; i += 1)
    s = updateDraft(s, {
      type: 'set',
      patch: { property: 'name', value: `New ${i}` },
      coalesce: 'name',
      at: 1000 + i * 100,
    });
  assert.equal(s.past.length, 1);
  s = savedDraft(s, s.card, 'new-version');
  assert.equal(isDraftDirty(s), false);
  s = updateDraft(s, { type: 'undo' });
  assert.equal(s.card.faces[0].name, initial.card.faces[0].name);
  assert.equal(isDraftDirty(s), true);
  s = updateDraft(s, { type: 'redo' });
  assert.equal(isDraftDirty(s), false);
});
test('canonical dirty checks ignore property ordering, and field patches cannot replace identity', () => {
  assert.equal(canonical({ b: 2, a: 1, c: undefined }), canonical({ a: 1, b: 2 }));
  assert.throws(() => set(base(), 'cid' as FieldPatch['property'], 'abcdefgh'));
  assert.throws(() => updateDraft(base(), { type: 'replace', card: { ...base().card, cid: 'abcdefgh' } }));
  assert.deepEqual(propertyValue(base().card, 'types'), { types: ['creature'], isToken: undefined });
});
test('structured rule text keeps keyword normalization and collection mechanic substitution', () => {
  let s = set(base(), 'rules', [
    { variant: 'keyword', content: 'ward {2}' },
    { variant: 'inline-reminder', content: '' },
  ]);
  s = updateDraft(s, { type: 'set', patch: { property: 'ruleText', ruleIndex: 0, value: 'Ward {3}\n' } });
  assert.equal(s.card.faces[0].rules?.[0].content, 'ward {3} ');
  s = updateDraft(s, { type: 'set', patch: { property: 'ruleText', ruleIndex: 0, value: 'Ward {3}' } });
  assert.equal(
    reminderFor(s.card, 0, 1, [
      { name: 'Ward [mana-cost]', reminder: 'Counter it unless that player pays [mana-cost].' },
    ]),
    'Counter it unless that player pays {3}.',
  );
});

test('returning to a type preserves newer compatible authored mana and subtypes', () => {
  let s = set(base(), 'types', { types: ['artifact'] });
  s = set(s, 'manaCost', { red: 3 });
  s = set(s, 'subtypes', ['golem']);
  s = set(s, 'types', { types: ['creature'] });
  assert.deepEqual(s.card.faces[0].manaCost, { red: 3 });
  assert.deepEqual(s.card.faces[0].subtypes, ['golem']);
});
test('new secondary-face revert uses its creation baseline and discloses dependent changes', () => {
  let s = set(base(), 'layout', 'transform');
  const original = structuredClone(s.card.faces[1]);
  s = set(s, 'name', 'Authored reverse', 1);
  s = updateDraft(s, { type: 'revert', property: 'name', face: 1 });
  assert.equal(s.card.faces[1].name, original.name);
  s = set(s, 'types', { types: ['artifact'] }, 1);
  s = updateDraft(s, { type: 'revert', property: 'types', face: 1 });
  assert.deepEqual(s.card.faces[1].types, original.types);
  assert(s.notice.some((n) => n.includes('pt')));
});

test('adventure edits belong to one render, while transform and modal cards have backs', () => {
  for (const id of ['adventure', 'transform', 'modal'] as const) {
    const layout = new Layout(id);
    assert.equal(layout.isDualFaceLayout(), true);
    assert.equal(layout.isDualRenderLayout(), id !== 'adventure');
    const card = Card.new(id).toJson();
    const draft = set(createDraft(card), 'name', 'Stand Watch', 1);
    assert.deepEqual(changedProperties(card, draft.card), [id === 'adventure' ? 'Adventure · name' : 'Back · name']);
  }
});
