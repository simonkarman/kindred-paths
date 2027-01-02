import { randomBytes, randomUUID } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { FilterQueryHandler, getFilterDefinition } from '@kindred-paths/shared';
import { digest } from './images.mjs';

const metadata = ({ id, name, role, created, hint, scope }) => ({ id, name, role, created, hint, scope });

// Search is deliberately forgiving of incomplete input. An access policy must not be.
function validScope(scope) {
  if (typeof scope !== 'string' || scope.length > 512 || /[\r\n]/.test(scope)) return false;
  if (scope === '') return true;
  let depth = 0, operand = false;
  for (const token of new FilterQueryHandler().tokenize(scope)) {
    if (token.type === 'LPAREN') { depth += 1; operand = false; }
    else if (token.type === 'RPAREN') {
      if (!operand || depth === 0) return false;
      depth -= 1;
    } else if (token.type === 'term') {
      const match = /^([a-z-]+)[:=](?:"([^"]+)"|([^"'\s()]+))$/i.exec(token.value);
      if (!match) return false;
      const def = getFilterDefinition(match[1].toLowerCase());
      const value = (match[2] ?? match[3]).toLowerCase();
      if (!def || !value.trim() || value.endsWith('=')) return false;
      if (def.validation instanceof RegExp ? !def.validation.test(value) :
        def.validation && !def.validation.includes(value)) return false;
      operand = true;
    } else {
      if (!operand) return false;
      operand = false;
    }
  }
  return operand && depth === 0;
}
const json = (res, status, value) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));

async function body(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Independent of pilot.json so restoring a collection cannot restore revoked keys.
export function keyStore(client, bucket) {
  const object = { Bucket: bucket, Key: 'mcp-keys.json' };
  async function load() {
    try {
      const result = await client.send(new GetObjectCommand(object));
      return { records: JSON.parse(await result.Body.transformToString()), etag: result.ETag };
    } catch (error) {
      if (error.name !== 'NoSuchKey' && error.$metadata?.httpStatusCode !== 404) throw error;
      return { records: [] };
    }
  }

  async function authorize(header) {
    const token = /^Bearer (kp_[\w-]{43})$/i.exec(header ?? '')?.[1];
    if (!token) return;
    const hash = digest(token);
    const { records } = await load();
    const record = records.find(item => item.hash === hash);
    if (record && (record.scope === undefined || validScope(record.scope))) return metadata(record);
  }

  async function manage(req, res) {
    const { records, etag } = await load();
    if (req.method === 'GET') return json(res, 200, { keys: records.map(metadata) });
    if (req.method !== 'POST') return json(res, 405, { error: 'Use GET or POST.' });
    let args;
    try { args = JSON.parse((await body(req, 2048))?.toString()); }
    catch { return json(res, 400, { error: 'Expected a key action.' }); }
    const scope = args?.action === 'create' && args.scope === undefined ? '' : args?.scope;
    if (['create', 'scope'].includes(args?.action) && !validScope(scope))
      return json(res, 400, { error: 'Use complete filters like is:public or set:KMR t:creature. Leave empty for unrestricted access.' });
    let token;
    if (args?.action === 'create') {
      const name = typeof args.name === 'string' && args.name.trim();
      if (!name || name.length > 60 || !['viewer', 'editor'].includes(args.role))
        return json(res, 400, { error: 'Choose a name and access level.' });
      if (records.length >= 50) return json(res, 400, { error: 'Revoke an unused key first.' });
      if (records.some(record => record.name.toLowerCase() === name.toLowerCase()))
        return json(res, 409, { error: 'Choose a different name for this key.' });
      token = 'kp_' + randomBytes(32).toString('base64url');
      records.unshift({
        id: randomUUID(), hash: digest(token), hint: token.slice(-4), name, role: args.role,
        scope: scope || undefined, created: new Date().toISOString(),
      });
    } else if (args?.action === 'scope') {
      const record = records.find(item => item.id === args.id);
      if (!record) return json(res, 404, { error: 'Key no longer exists.' });
      if ((record.scope ?? '') !== args.previous)
        return json(res, 409, { error: 'Scope changed. Reopen MCP keys to review it.' });
      record.scope = scope || undefined;
    } else if (args?.action === 'revoke') {
      const index = records.findIndex(record => record.id === args.id);
      if (index < 0) return json(res, 404, { error: 'Key no longer exists. Reopen MCP keys.' });
      records.splice(index, 1);
    } else return json(res, 400, { error: 'Unknown key action.' });

    await client.send(new PutObjectCommand({
      ...object, Body: JSON.stringify(records), ContentType: 'application/json', ...(etag ? { IfMatch: etag } : { IfNoneMatch: '*' }),
    }));
    return json(res, 200, { keys: records.map(metadata), token });
  }
  return { manage, authorize };
}

export async function connect(req, res, { keys, origin, data, proxy, images }) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.writeHead(405).end();
  }
  if (req.headers.origin && req.headers.origin !== origin) return res.writeHead(403).end();
  const { role, scope } = await keys.authorize(req.headers.authorization) ?? {};
  if (!['viewer', 'editor'].includes(role)) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="Kindred Paths"');
    return json(res, 401, { error: 'A valid MCP key is required.' });
  }
  const bytes = await body(req, 262144);
  if (!bytes) return res.writeHead(413).end();
  // Only protocol headers reach the SDK. No credentials, origin cookies or client-chosen upstream URLs.
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (name === 'accept' || name === 'content-type' || name.startsWith('mcp-')) headers.set(name, value);
  }
  const { exchange } = await import('@kindred-paths/mcp');
  const response = await exchange(new Request(origin + '/mcp', { method: 'POST', headers, body: bytes }), {
    role, scope, data, preview: images.preview, thumbnailStatus: images.thumbnailStatus,
    request: (url, init) => proxy(url.pathname + url.search, init),
  });
  for (const [name, value] of response.headers) {
    if (name === 'content-type' || name.startsWith('mcp-')) res.setHeader(name, value);
  }
  res.writeHead(response.status).end(Buffer.from(await response.arrayBuffer()));
}
