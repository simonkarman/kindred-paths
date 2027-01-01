import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authentication } from '../runtime/auth.mjs';
import { images } from '../runtime/images.mjs';
import { gateway } from '../runtime/gateway.mjs';
import { store, snapshot, visible, scoped, printed } from '../runtime/state.mjs';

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
  assert.deepEqual(await visible(root), []);
  for (const rule of ['', '*', 'set:', 'set:hrb OR set:lab']) assert.deepEqual(await visible(root, rule), []);
});

test('the public gallery requires a literal boolean opt-in, independent of set and render cache', async () => {
  const { viewKey } = await import('../runtime/library.mjs');
  const card = { cid: 'demo0001', tags: { set: 'KMR' }, faces: [{ name: 'Test' }] };
  const publish = tags => ({ ...card, tags: { public: true, ...tags } });
  const withSet = publish(card.tags), other = publish({ set: 'LAB' }), noSet = publish({});
  const allowed = scoped([card, withSet, other, noSet, publish({ deleted: true }),
    ...[false, 'true', 'false', 1, '1'].map(value => publish({ public: value }))], 'public=true');
  assert.deepEqual(allowed, [withSet, other, noSet]);
  assert.deepEqual(allowed.map(c => printed(c).tags), [{ set: 'kmr' }, { set: 'lab' }, {}]);
  assert.equal(viewKey(card, 0), viewKey(withSet, 0));
});

test('only planeswalkers invalidate imported views for the new ability layout', async () => {
  const { viewKey } = await import('../runtime/library.mjs');
  const { canonical } = await import('@kindred-paths/shared');
  const { digest } = await import('../runtime/images.mjs');
  const card = { faces: [{ types: ['creature'] }, { types: ['planeswalker'] }] };
  assert.equal(viewKey(card, 0), digest(canonical([card, 0])));
  assert.notEqual(viewKey(card, 1), digest(canonical([card, 1])));
});

test('guests cannot reach Next, AI, writes or out-of-scope images via any gallery URL', async t => {
  const root = await fixture(t);
  const calls = [];
  const objects = new Map();
  const client = {
    async send({ input }) {
      if (input.Body) { objects.set(input.Key, input.Body); return; }
      if (!objects.has(input.Key)) throw Object.assign(new Error('miss'), { name: 'NoSuchKey' });
      return { Body: { transformToByteArray: () => objects.get(input.Key) } };
    },
  };
  const renders = images(client, 'bucket', '1', () => '', async (card, side) => {
    calls.push([card.cid, side]);
    return { thumb: Buffer.from('small'), preview: Buffer.from('preview'), png: Buffer.from('full') };
  });
  const origin = 'https://test.invalid';
  const auth = authentication({ KP_POOL_ID: 'eu-west-1_sample', KP_CLIENT_ID: 'sample', KP_LOGIN: 'https://auth.invalid', KP_ORIGIN: origin });
  const server = createServer(gateway({
    auth, root, origin, query: 'set:HRB',
    data: { load() {}, invalidate() {} },
    loadKey: () => assert.fail('Unexpected key access'),
    images: renders,
    proxy: () => assert.fail('Unexpected editor request'),
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const get = (path, method = 'GET', headers = {}) => fetch('http://127.0.0.1:' + server.address().port + path, {
    method, redirect: 'manual', headers: { cookie: '__Host-kp-session=fake', rsc: '1', origin, ...headers },
  });
  for (const [file, type] of [['icon.svg', 'image/svg+xml'], ['favicon.ico', 'image/x-icon'],
    ['favicon-32.png', 'image/png'], ['apple-touch-icon.png', 'image/png']]) {
    const icon = await get('/' + file);
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get('content-type'), type);
    assert.equal(icon.headers.get('set-cookie'), null);
  }
  const manifest = await get('/manifest.webmanifest');
  assert.equal(manifest.headers.get('content-type'), 'application/manifest+json');
  const app = await manifest.json();
  assert.equal(app.display, 'standalone');
  assert.equal(new URL(app.start_url, manifest.url).pathname, '/');
  assert.deepEqual(app.icons.map(icon => [icon.sizes, icon.purpose]), [
    ['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable'],
  ]);
  for (const icon of app.icons) {
    const response = await get(new URL(icon.src, manifest.url).pathname);
    assert.equal(response.headers.get('content-type'), icon.type);
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), icon.sizes);
  }
  assert.equal((await get('/private.png')).status, 404);
  assert.equal((await get('/icon.svg', 'POST')).status, 401);
  const login = await get('/auth/login');
  assert.equal(login.status, 303);
  assert.match(login.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=Lax/);
  assert.match(login.headers.get('location'), /code_challenge_method=S256/);
  const expired = await get('/auth/callback?state=fake&code=fake');
  assert.equal(expired.status, 303);
  assert.equal(expired.headers.get('location'), origin + '/auth/retry');
  assert.equal((await get('/auth/retry')).status, 403);
  assert.equal((await get('/card/demo0000/old-name')).status, 200);
  assert.equal((await get('/card/demo0002/made-up-name')).status, 404);
  assert.equal((await get('/card/demo0000/name/extra')).status, 404);
  const page = await get('/');
  assert.equal(page.headers.get('cache-control'), 'private, no-cache');
  const html = await page.text();
  assert.ok(html.includes('rel="manifest" href="/manifest.webmanifest"'));
  assert.ok(html.includes('href="/icon.svg"'));
  assert.doesNotMatch(html, /set:hrb|LAB|secret|demo000[1-9]/i);
  for (const path of ['/sets', '/api/workspace', '/api/renderer/bootstrap', '/api/ai/models', '/api/editor/card/demo0002',
    '/card/demo0002', '/api/render/demo0002/0', '/api/render/demo0000/1', '/_next/data/cards.json']) {
    assert.equal((await get(path)).status, 404, path);
  }
  for (const path of ['/api/editor/save', '/api/workspace/chat', '/api/editor/ai']) assert.equal((await get(path, 'POST')).status, 401);
  assert.deepEqual((await (await get('/api/cards?q=set:LAB')).json()).map(c => c.cid), ['demo0000']);
  assert.equal((await get('/api/render/demo0000/0?force=true&variant=thumb')).status, 200);
  const picture = await get('/api/render/demo0000/0?variant=preview');
  assert.equal(await picture.text(), 'preview');
  const warm = await get('/');
  assert.match(await warm.text(), /data:image\/webp;base64,c21hbGw=/);
  const old = { 'if-none-match': warm.headers.get('etag') };
  assert.equal((await get('/', 'GET', old)).status, 304);
  const file = join(root, 'collection/cards/test--demo0000.json');
  const card = (await visible(root, 'set:HRB'))[0];
  card.faces[0].name = '</script><img src=x>';
  await writeFile(file, JSON.stringify(card));
  const edited = await get('/', 'GET', old);
  assert.equal(edited.status, 200);
  assert.doesNotMatch(await edited.text(), /<img src=x>|c21hbGw=/);
  assert.equal((await get('/api/render/demo0000/0?variant=thumb')).status, 200);
  assert.equal(calls.length, 2);
  card.tags.set = 'lab';
  await writeFile(file, JSON.stringify(card));
  assert.equal((await get('/api/render/demo0000/0', 'GET', { 'if-none-match': picture.headers.get('etag') })).status, 404);
  assert.doesNotMatch(await (await get('/')).text(), /demo0000|c21hbGw=/);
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

test('private imports load only on demand, resolve art by checksum and persist only edits', async t => {
  const { gzipSync } = await import('node:zlib');
  const { digest } = await import('../runtime/images.mjs');
  const { viewKey } = await import('../runtime/library.mjs');
  const root = await fixture(t);
  const original = JSON.parse(await snapshot(root));
  const art = Buffer.from('private artwork');
  const source = Buffer.from('cached thumbnail');
  const card = { ...JSON.parse(Buffer.from(original['collection/cards/test--demo0000.json'], 'base64')), cid: 'demo0000' };
  const views = { [viewKey(card, 0)]: { thumb: digest(source) } };
  const base = gzipSync(JSON.stringify({ files: original, art: { 'secret.png': digest(art) }, views }));
  const files = {
    ['library/bases/' + digest(base)]: base, ['library/art/' + digest(art)]: art,
    'pilot.json': Buffer.from(JSON.stringify({ library: digest(base), changes: {} })),
  };
  const client = {
    async send({ input }) {
      if (input.Body) { files[input.Key] = Buffer.from(input.Body); return { ETag: 'new' }; }
      const bytes = files[input.Key];
      assert.ok(bytes);
      if (input.IfNoneMatch) throw Object.assign(new Error(), { $metadata: { httpStatusCode: 304 } });
      return { Body: { transformToString: () => bytes.toString(), transformToByteArray: () => bytes }, ETag: 'current' };
    },
  };
  const working = join(root, 'copy');
  const data = store(client, 'test', working);
  await data.load(true);
  assert.equal(data.catalog().length, 5);
  assert.equal(data.library.prepared(card, 0, 'thumb'), 'library/views/' + digest(source));
  assert.equal(data.library.prepared({ ...card, collectorNumber: 998 }, 0, 'thumb'), undefined);
  await assert.rejects(data.save());
  await data.load();
  await assert.rejects(data.library.prepare({ faces: [{ art: '../secret.png' }] }));
  await data.library.prepare(card);
  await writeFile(join(working, 'workspace/change'), 'saved');
  await data.save();
  const saved = JSON.parse(files['pilot.json']);
  assert.deepEqual(Object.keys(saved.changes), ['workspace/change']);
  const fresh = store(client, 'test', join(root, 'other'));
  await fresh.load();
  assert.equal(fresh.catalog().length, 5);
  const oldAssets = fresh.assets(card);
  await writeFile(join(root, 'other/collection/symbols/hrb-r.svg'), '<svg/>');
  await fresh.save();
  assert.notDeepEqual(fresh.assets(card), oldAssets);
  assert.deepEqual(fresh.assets({ ...card, rarity: 'common' }), oldAssets);
  assert.equal(fresh.library.prepared(card, 0, 'thumb'), undefined);
  assert.equal((await snapshot(join(root, 'other'))).includes(Buffer.from('saved').toString('base64')), true);
});

test('edited thumbnails survive fresh workers, JSON reordering and UI releases, but respect render inputs', async () => {
  const cache = new Map();
  let renders = 0;
  const client = {
    async send({ input }) {
      if (input.Body) { cache.set(input.Key, input.Body); return; }
      if (!cache.has(input.Key)) throw Object.assign(new Error(), { name: 'NoSuchKey' });
      return { Body: { transformToByteArray: () => cache.get(input.Key) } };
    },
  };
  const make = (renderer = 'cc1', asset = 'art1') =>
    images(client, 'bucket', renderer, () => asset, async () => {
      renders += 1;
      return { thumb: Buffer.from('small'), preview: Buffer.from('preview') };
    });
  const headers = {};
  const res = { setHeader(k, v) { headers[k] = v; }, writeHead() { return this; }, end() {} };
  const card = { cid: 'demo0001', tags: { 'art/zoom': 198 }, faces: [{ name: 'Dino' }] };
  const show = (worker, c) => worker.serve({ headers: {} }, res, c, 0, 'thumb', true);
  assert.deepEqual(await make().thumbnailStatus(card, 0), { cached: false });
  await show(make(), card);
  assert.equal((await make().thumbnailStatus(card, 0)).cached, true);
  await show(make(), { faces: card.faces, tags: card.tags, cid: card.cid });
  assert.equal(renders, 1);
  assert.equal(headers.Vary, 'Cookie');
  assert.match(headers['Cache-Control'], /^private, max-age=/);
  await show(make('cc2'), card);
  await show(make('cc1', 'art2'), card);
  await show(make(), { ...card, tags: { 'art/zoom': 190 } });
  assert.equal(renders, 4);
});
