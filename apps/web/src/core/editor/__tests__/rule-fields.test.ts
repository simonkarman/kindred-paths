import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Card, tryParseLoyaltyAbility, type Rule } from '@kindred-paths/shared';
import { parseBullet, bulletText, addBullet, addLoyalty, moveRule, sortLoyalty } from '../rule-fields';

const ability = (content: string): Rule => ({ variant: 'ability', content });
const reminder: Rule = { variant: 'inline-reminder', content: 'It is every creature type.' };

test('plain, indented and named modes preserve literal spelling, spaces and text codes', () => {
  for (const text of [
    '{bullet} Draw a card.',
    '{bullet} {indent}Add {u}.{lns}Untap ~.{/indent}',
    '{bullet} {indent}{i}Sell Contraband{/i} {-} Create a Treasure token. You lose 1 life.{/indent}',
    '{bullet} {i}A{/i} {-}  {i}B{/i}  ',
  ]) {
    const fields = parseBullet(ability(text));
    assert.ok(fields);
    assert.equal(bulletText(fields), text);
  }
  assert.equal(parseBullet(ability('{bullet} {indent}No ending')), undefined);
  assert.equal(parseBullet(ability('{bullet} A {bullet} B')), undefined);
  assert.equal(parseBullet({ variant: 'flavor', content: '{bullet} A' }), undefined);
});

test('new modes inherit formatting and stay between attached reminders and flavor', () => {
  const named = ability('{bullet} {indent}{i}Hire{/i} {-} Create a token.{/indent}');
  const flavor: Rule = { variant: 'flavor', content: 'The end.' };
  const rules = [named, reminder, flavor];
  assert.deepEqual(addBullet(rules), [named, reminder, ability('{bullet} {indent}{i}{/i} {-} {/indent}'), flavor]);
  assert.equal(addBullet([ability('{bullet} Plain.')])[1].content, '{bullet} ');
  assert.deepEqual(moveRule(rules, 0, 2, false)?.value, [flavor, named, reminder]);
  assert.deepEqual(moveRule(rules, 0, 1, true)?.value, [reminder, named, flavor]);
});

test('loyalty parser and sorting agree on variable, zero and numeric costs and keep reminders attached', () => {
  const sorted = ['Static', '+X: Add {x}.', '+12: Draw.', '0: Scry.', '-10: Win.', '-X: Lose.'].map(ability);
  assert.deepEqual(tryParseLoyaltyAbility(sorted[1]), { success: true, cost: '+X', content: 'Add {x}.' });
  assert.equal(tryParseLoyaltyAbility(ability('+1/+1: Draw.')).success, false);
  assert.equal(tryParseLoyaltyAbility(ability('0:Missing space')).success, false);
  assert.deepEqual(sortLoyalty([...sorted].reverse()), sorted);
  assert.deepEqual(sortLoyalty([sorted[5], reminder, sorted[1]]), [sorted[1], sorted[5], reminder]);
  const three = addLoyalty(addLoyalty(addLoyalty([])!)!)!;
  assert.deepEqual(three.map(r => r.content), ['+1: ', '0: ', '-6: ']);
  assert.equal(addLoyalty(three), undefined);
});

test('attached reminders render before the indent closes without changing saved rules', () => {
  const card = Card.new('normal').toJson();
  const bullet = ability('{bullet} {indent}Create a token.{/indent}');
  card.faces[0].rules = [bullet, reminder, ability('Draw.')];
  assert.equal(new Card(card).faces[0].renderRules(),
    '{bullet} {indent}Create a token. {i}(It is every creature type.){/i}{/indent}\nDraw.');
  assert.equal(bullet.content, '{bullet} {indent}Create a token.{/indent}');
});
