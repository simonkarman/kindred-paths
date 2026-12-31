import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { main } from '../dist/index.js';

const file = fileURLToPath(new URL('../../../fixtures/ci/cards/lantern-courier--fixture1.json', import.meta.url));
const card = { ...JSON.parse(readFileSync(file, 'utf8')), cid: 'fixture1', tags: { set: 'har' } };

function run(args, input = '') {
  return spawnSync(process.execPath, [fileURLToPath(new URL('../kp.mjs', import.meta.url)), ...args],
    { input, encoding: 'utf8' });
}

test('verify accepts a card file or versioned stdin and emits only JSON on success', () => {
  for (const result of [run(['verify', '--file', file]), run(['verify'], JSON.stringify({ card, version: 'v1' }))]) {
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { valid: true });
  }
  const bad = run(['verify'], '{}');
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /faces/);
});

test('refuse ambiguous writes and invalid image requests before contacting a server', async t => {
  const calls = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected request'));
  await assert.rejects(main(['delete', card.cid]), /--version/);
  await assert.rejects(main(['create', 'unexpected']), /argument count/);
  await assert.rejects(main(['image', card.cid, '--face', '2']), /--face/);
  await assert.rejects(main(['update', card.cid, '--force']), /Unknown option/);
  assert.equal(calls.mock.callCount(), 0);
});

test('get emits a versioned object for one card and an array for multiple cards', async t => {
  t.mock.method(globalThis, 'fetch', url => Response.json({
    card: { ...card, cid: url.pathname.split('/').pop() }, version: 'before',
  }));
  const log = t.mock.method(console, 'log', () => {});
  await main(['get', card.cid]);
  await main(['get', card.cid, 'fixture2']);
  const [one, many] = log.mock.calls.map(call => JSON.parse(call.arguments[0]));
  assert.deepEqual(one, { card, version: 'before' });
  assert.deepEqual(many.map(c => c.card.cid), [card.cid, 'fixture2']);
});

test('suggest first available numbers in the requested set, including gaps', async t => {
  t.mock.method(globalThis, 'fetch', () => Response.json([
    card, { ...card, collectorNumber: 3 }, { ...card, collectorNumber: 2, tags: { set: 'other' } },
  ]));
  const log = t.mock.method(console, 'log', () => {});
  await main(['collector-number', 'next', '--set', 'HAR', '--count', '2']);
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]), [2, 4]);
});
