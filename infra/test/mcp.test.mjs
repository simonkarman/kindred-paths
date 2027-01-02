import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { keyStore } from '../runtime/keys.mjs';
import { gateway } from '../runtime/gateway.mjs';

const origin = 'https://test.invalid';
const card = { cid: 'demo0008', layout: 'normal', faces: [{ name: 'Test', manaCost: { blue: 1 }, types: ['instant'] }],
  tags: { set: 'lab' }, collectorNumber: 8, rarity: 'rare' };

test('only signed-in editors can administer MCP keys, and every tool request checks live access', async t => {
  const outside = { ...card, cid: 'demo0009', tags: { set: 'xyz' }, faces: [{ ...card.faces[0], name: 'Private' }] };
  let records, etag, writes = 0, conflict = false;
  const keys = keyStore({ async send({ input }) {
    assert.equal(input.Key, 'mcp-keys.json');
    if (!input.Body) {
      if (!records) throw Object.assign(new Error(), { name: 'NoSuchKey' });
      return { Body: { transformToString: () => records }, ETag: etag };
    }
    assert.equal(input.IfMatch ?? input.IfNoneMatch, etag ?? '*');
    records = input.Body;
    etag = String(Date.now());
  } }, 'test');
  const server = createServer(gateway({
    auth: { authorized: req => req.headers.cookie === 'editor' },
    keys, origin, images: { preview: () => Buffer.from('preview'), thumbnailStatus: () => ({ cached: true }) },
    data: {
      load() {}, invalidate() {},
      save() {
        if (conflict) throw Object.assign(new Error('private'), { $metadata: { httpStatusCode: 412 } });
        writes += 1;
      },
    },
    async proxy(path, options) {
      if (path.startsWith('/api/editor/symbols')) {
        if (options.method === 'POST') {
          const { action, version } = JSON.parse(options.body);
          assert.equal(version, 'v1');
          return Response.json({ source: action === 'set' ? 'custom' : 'missing' });
        }
        if (path.includes('code=')) return Response.json({ version: 'v1', image: 'data:image/png;base64,dGVzdA==' });
        return Response.json({ sets: [{ code: 'LAB', custom: ['rare'] }] });
      }
      if (path.startsWith('/api/editor/conversations?')) {
        const id = new URL(path, origin).searchParams.get('id');
        return Response.json(id ? { id, messages: [{ text: 'Example' }] } : { chats: [] });
      }
      if (path === '/api/cards') return Response.json([card, outside]);
      if (path === '/api/editor/card/demo0009') return Response.json({ card: outside, version: 'v1' });
      if (path === '/api/editor/card/demo0008') return Response.json({ card, version: 'v1' });
      assert.equal(path, '/api/editor/save');
      const body = JSON.parse(options.body);
      if (body.expectedVersion && body.expectedVersion !== 'v1') return Response.json({}, { status: 409 });
      return Response.json({ card: body.card, version: 'v2' });
    },
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const endpoint = new URL(base + '/mcp');
  const manage = (args, headers = { cookie: 'editor', origin }) => fetch(base + '/api/mcp/keys', {
    headers: { ...headers, 'content-type': 'application/json' },
    method: args ? 'POST' : 'GET', body: JSON.stringify(args),
  });
  const create = { action: 'create', name: 'Claude', role: 'viewer' };
  assert.equal((await manage(create, {})).status, 401);
  assert.equal((await manage(create, { cookie: 'editor', origin: 'https://wrong.invalid' })).status, 403);
  assert.equal((await fetch(endpoint, { method: 'POST', headers: { cookie: 'editor' } })).status, 401);
  assert.equal((await fetch(endpoint)).status, 405);
  const viewer = await (await manage(create)).json();
  assert.ok(viewer.token && !records.includes(viewer.token));
  const headers = { authorization: 'Bearer ' + viewer.token };
  assert.equal((await manage(create, headers)).status, 401);
  assert.equal((await fetch(endpoint, { method: 'POST', headers: { ...headers, origin: 'https://wrong.invalid' } })).status, 403);
  const listing = await (await manage()).json();
  assert.deepEqual(Object.keys(listing), ['keys']);
  assert.deepEqual(Object.keys(listing.keys[0]).sort(), ['created', 'hint', 'id', 'name', 'role']);
  const connect = async token => {
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit: { headers: { authorization: 'Bearer ' + token } } }));
    t.after(() => client.close());
    return client;
  };
  // A stateless 2025 client can initialize and call tools in different Lambda instances.
  for (const protocolVersion of ['2025-06-18', '2025-11-25']) {
    const post = async (id, method, params) => {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { ...headers, accept: 'application/json, text/event-stream', 'content-type': 'application/json',
          'mcp-protocol-version': protocolVersion },
        body: JSON.stringify({ jsonrpc: '2.0', method, id, params }),
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      const raw = await response.text();
      return JSON.parse(raw.match(/^data: (.*)$/m)?.[1] ?? raw);
    };
    const init = await post(1, 'initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'legacy', version: '1' } });
    assert.equal(init.result.protocolVersion, protocolVersion);
    const denied = await post(2, 'tools/call', { name: 'update_card', arguments: { card, version: 'v1' } });
    assert.ok(denied.error || denied.result?.isError);
    const chats = await post(3, 'tools/call', { name: 'list_chats', arguments: {} });
    assert.ok(chats.error || chats.result?.isError);
  }
  const read = await connect(viewer.token);
  const call = (client, name, args) => client.callTool({ name, arguments: args });
  const value = async promise => JSON.parse((await promise).content[0].text);
  assert.equal((await read.listTools()).tools.length, 7);
  assert.equal((await value(call(read, 'search_cards', { query: 'set:LAB' }))).cards[0].cid, card.cid);
  assert.deepEqual(await value(call(read, 'get_card', { cid: card.cid })), { card, version: 'v1' });
  assert.equal((await call(read, 'get_card_image', { cid: card.cid, face: 1 })).isError, true);
  const picture = await call(read, 'get_card_image', { cid: card.cid });
  assert.equal(picture.content[0].type, 'image');
  assert.equal(JSON.parse(picture.content[1].text).thumbnail.cached, true);
  assert.equal((await call(read, 'validate_card', { card: { ...card, rarity: 'bad' } })).isError, true);
  assert.equal((await value(call(read, 'list_set_symbols', {}))).sets[0].code, 'LAB');
  const slot = { code: 'LAB', rarity: 'rare' };
  const symbol = await call(read, 'get_set_symbol', slot);
  assert.equal(symbol.content[1].mimeType, 'image/png');
  const update = { ...slot, version: JSON.parse(symbol.content[0].text).version, image: '<svg/>' };
  assert.ok(!(await read.listTools()).tools.some(tool => tool.name === 'update_set_symbol'));
  assert.equal(writes, 0);
  const editor = await (await manage({ ...create, name: 'Codex', role: 'editor' })).json();
  const write = await connect(editor.token);
  assert.equal((await write.listTools()).tools.length, 14);
  const id = 'chat:5d72058a-6208-4ce0-83cd-81b7ce496762';
  assert.equal((await value(call(write, 'get_chat', { id }))).id, id);
  const { cid, ...input } = card;
  assert.equal((await value(call(write, 'create_card', { card: input }))).card.faces[0].name, 'Test');
  assert.equal((await value(call(write, 'update_card', { card, version: 'v1' }))).version, 'v2');
  assert.equal((await value(call(write, 'delete_card', { cid, version: 'v1' }))).card.tags.deleted, true);
  assert.equal((await call(write, 'update_card', { card, version: 'stale' })).isError, true);
  assert.equal((await value(call(write, 'update_set_symbol', update))).source, 'custom');
  assert.equal((await value(call(write, 'remove_set_symbol', { ...slot, version: 'v1' }))).source, 'missing');
  const restrict = (key, scope, previous = '') => manage({ action: 'scope', id: key.keys[0].id, scope, previous });
  for (const scope of ['or', '()', 'is:public or', 'is:public or ()', 'set:', 'is:bogus', ' '])
    assert.equal((await restrict(viewer, scope)).status, 400);
  assert.equal((await restrict(viewer, 'is:public')).status, 200);
  assert.equal((await value(call(read, 'search_cards', { query: 'or color:blue' }))).total, 0);
  assert.equal((await restrict(viewer, 'set:LAB', 'is:public')).status, 200);
  assert.equal((await restrict(viewer, '')).status, 409);
  assert.equal((await restrict(editor, 'set:LAB')).status, 200);
  for (const client of [read, write]) {
    const tools = (await client.listTools()).tools.map(t => t.name);
    assert.ok(!tools.some(name => /chat|symbol|delete/.test(name)));
    for (const query of ['', 'or color:blue', 'set:xyz or color:blue', '(set:xyz) or (set:lab)']) {
      const result = await value(call(client, 'search_cards', { query }));
      assert.deepEqual(result.cards.map(c => c.cid), [card.cid]);
      assert.equal(result.total, 1);
    }
    assert.equal((await value(call(client, 'list_sets', {}))).sets.length, 1);
    for (const name of ['get_card', 'get_card_image'])
      assert.equal((await call(client, name, { cid: outside.cid })).isError, true);
  }
  for (const change of [{ ...card, tags: outside.tags }, { ...card, cid: outside.cid },
    { ...card, tags: { set: 'lab', deleted: true } }, { ...card, faces: [{ ...card.faces[0], art: 'secret.jpg' }] }])
    assert.equal((await call(write, 'update_card', { card: change, version: 'v1' })).isError, true);
  assert.equal((await call(write, 'create_card', { card: { ...input, tags: outside.tags } })).isError, true);
  assert.equal(writes, 5);
  assert.equal((await value(call(write, 'update_card', { card, version: 'v1' }))).version, 'v2');
  assert.equal((await value(call(write, 'create_card', { card: input }))).version, 'v2');
  assert.equal((await restrict(editor, '', 'set:LAB')).status, 200);
  conflict = true;
  const error = await call(write, 'update_card', { card, version: 'v1' });
  assert.equal(error.isError, true);
  assert.match(error.content[0].text, /latest version/);
  assert.equal(writes, 7);
  assert.equal((await manage({ action: 'revoke', id: viewer.keys[0].id })).status, 200);
  assert.equal((await fetch(endpoint, { method: 'POST', headers })).status, 401);
  assert.equal((await write.listTools()).tools.length, 14);
});
