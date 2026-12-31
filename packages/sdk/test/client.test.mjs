import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KindredClient, verify } from '../dist/index.js';

const fixture = new URL('../../../fixtures/ci/cards/lantern-courier--fixture1.json', import.meta.url);
const card = { cid: 'fixture1', ...JSON.parse(readFileSync(fixture, 'utf8')) };
const saved = { card, version: 'before' };
const client = request => new KindredClient('http://localhost:3000/kp', request);

test('search shares the gallery filter and respects a server base path', async () => {
  const api = client(url => {
    assert.equal(url.pathname, '/kp/api/cards');
    return Response.json([card]);
  });
  assert.deepEqual(await api.search('courier'), [card]);
  assert.deepEqual(await api.search('unrelated'), []);
});

test('reject malformed IDs, wrong update targets and invalid cards before sending', async () => {
  const api = client(() => assert.fail('Unexpected request'));
  await assert.rejects(api.get('../cards'));
  await assert.rejects(api.update('fixture2', saved), /does not match/);
  await assert.rejects(api.update(card.cid, card), /version/);
  assert.throws(() => verify({ ...card, faces: [] }));
  await assert.rejects(api.create({ ...card, layout: 'adventure' }));
});

test('create and update pass distinct preconditions and never retry a conflict', async () => {
  const versions = [];
  const api = client((url, init) => {
    assert.equal(url.pathname, '/kp/api/editor/save');
    assert.equal(init.method, 'POST');
    const body = JSON.parse(init.body);
    versions.push(body.expectedVersion);
    if (body.expectedVersion === null) return Response.json(saved);
    return Response.json({ error: 'Changed', code: 'version_conflict' }, { status: 409 });
  });
  assert.deepEqual(await api.create(card), saved);
  await assert.rejects(api.update(card.cid, saved), { status: 409, code: 'version_conflict' });
  assert.deepEqual(versions, [null, 'before']);
});

test('soft-delete preserves tags and checks the requested version', async () => {
  const api = client((url, init) => {
    if (!init.body) return Response.json(saved);
    const body = JSON.parse(init.body);
    assert.deepEqual(body.card.tags, { golden: true, deleted: true });
    assert.equal(body.expectedVersion, 'before');
    return Response.json({ card: body.card, version: 'after' });
  });
  await assert.rejects(api.softDelete(card.cid, 'old'), { status: 409 });
  assert.equal((await api.softDelete(card.cid, 'before')).version, 'after');
});

test('image returns PNG bytes for the requested side and rejects non-image pages', async () => {
  const api = client(url => {
    assert.equal(url.pathname, '/kp/api/render/fixture1/1');
    return new Response('png', { headers: { 'content-type': 'image/png' } });
  });
  assert.equal((await api.image(card.cid, 1)).toString(), 'png');
  await assert.rejects(client(() => new Response('Oops')).image(card.cid), /PNG/);
});
