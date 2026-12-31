import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authentication } from '../runtime/auth.mjs';
import { gateway } from '../runtime/gateway.mjs';
import { store, snapshot, visible } from '../runtime/state.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kp-access-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'collection/cards'), { recursive: true });
  await mkdir(join(root, 'collection/.git'));
  await writeFile(join(root, 'collection/.git/HEAD'), 'ref: refs/heads/main');
  for (const [i, set] of ['HRB', 'hrb2', 'LAB', 'hrb', 'KMR'].entries()) {
    const face = { name: 'Test ' + i, types: ['creature'], art: 'secret.png' };
    const card = {
      layout: i ? 'normal' : 'adventure', faces: i ? [face] : [face, { name: 'Trip', types: ['instant'] }],
      rarity: 'rare', collectorNumber: i + 1, tags: { set, deleted: i === 3, notes: 'secret' },
    };
    await writeFile(join(root, 'collection/cards/test--demo000' + i + '.json'), JSON.stringify(card));
  }
  return root;
}

test('set scope is exact, excludes deleted cards and fails closed on malformed configuration', async t => {
  const root = await fixture(t);
  const list = await visible(root, 'set:hrb');
  assert.deepEqual(list.map(c => c.cid), ['demo0000']);
  assert.deepEqual(list[0].tags, { set: 'hrb' });
  assert.doesNotMatch(JSON.stringify(list), /secret/);
  assert.deepEqual((await visible(root)).map(c => c.cid), ['demo0004']);
  for (const rule of ['', '*', 'set:', 'set:hrb OR set:lab']) assert.deepEqual(await visible(root, rule), []);
});

test('guests cannot reach Next, AI, writes or out-of-scope images via any gallery URL', async t => {
  const root = await fixture(t);
  const calls = [];
  const origin = 'https://test.invalid';
  const auth = authentication({ KP_POOL_ID: 'eu-west-1_sample', KP_CLIENT_ID: 'sample', KP_LOGIN: 'https://auth.invalid', KP_ORIGIN: origin });
  const server = createServer(gateway({
    auth, root, origin, query: 'set:HRB',
    data: { load() {}, invalidate() {} },
    loadKey: () => assert.fail('Unexpected key access'),
    proxy: async (...args) => {
      calls.push(args);
      return new Response('png', { headers: { 'Content-Type': 'image/png' } });
    },
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const get = (path, method = 'GET') => fetch('http://127.0.0.1:' + server.address().port + path, {
    method, redirect: 'manual', headers: { cookie: '__Host-kp-session=fake', rsc: '1', origin },
  });
  const login = await get('/auth/login');
  assert.equal(login.status, 303);
  assert.match(login.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=Lax/);
  assert.match(login.headers.get('location'), /code_challenge_method=S256/);
  const expired = await get('/auth/callback?state=fake&code=fake');
  assert.equal(expired.status, 303);
  assert.equal(expired.headers.get('location'), origin + '/auth/retry');
  assert.equal((await get('/auth/retry')).status, 403);
  const page = await get('/');
  assert.equal(page.headers.get('cache-control'), 'private, no-store');
  assert.doesNotMatch(await page.text(), /HRB|LAB|secret|demo000/);
  for (const path of ['/sets', '/api/workspace', '/api/renderer/bootstrap', '/api/ai/models', '/api/editor/card/demo0002',
    '/card/demo0002', '/api/render/demo0002/0', '/api/render/demo0000/1', '/_next/data/cards.json']) {
    assert.equal((await get(path)).status, 404, path);
  }
  for (const path of ['/api/editor/save', '/api/workspace/chat', '/api/editor/ai']) assert.equal((await get(path, 'POST')).status, 401);
  assert.deepEqual((await (await get('/api/cards?q=set:LAB')).json()).map(c => c.cid), ['demo0000']);
  assert.equal((await get('/api/render/demo0000/0?force=true&variant=thumb')).status, 200);
  assert.deepEqual(calls, [['/api/render/demo0000/0?variant=thumb']]);
});

test('a concurrent write cannot overwrite another saved version or poison later reads', async t => {
  const root = await fixture(t);
  const raw = await snapshot(root);
  let etag = 'a';
  const client = {
    async send(command) {
      if (command.input.Body) {
        assert.equal(command.input.IfMatch, 'a');
        throw Object.assign(new Error('Conflict'), { $metadata: { httpStatusCode: 412 } });
      }
      return { Body: { transformToString: async () => raw }, ETag: etag };
    },
  };
  const working = join(root, 'copy');
  const data = store(client, 'pilot', working);
  await data.load();
  await writeFile(join(working, 'workspace/change'), 'local');
  etag = 'b';
  await assert.rejects(data.save(), /Conflict/);
  await assert.rejects(data.save(), /Load pilot/);
  await data.load();
  assert.equal(await snapshot(working), raw);
});
