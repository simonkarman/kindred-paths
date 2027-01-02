import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { canonical } from '@kindred-paths/shared';
import { digest } from './images.mjs';

// Immutable imports, addressed by checksum. The live object only contains subsequent edits.
// Visibility is checked on every request and never affects the printed face.
export function viewKey(card, side) {
  if (card.tags && Object.hasOwn(card.tags, 'public')) {
    const tags = { ...card.tags };
    delete tags.public;
    card = { ...card, tags };
  }
  if (card.faces.some(face => face.rules?.some((rule, i, rules) =>
    rule.variant === 'inline-reminder' && rules[i - 1]?.content.endsWith('{/indent}'))))
    return digest(canonical([card, side, 'indented-reminders']));
  // The original import predates measured ability rows. Regenerate planeswalkers
  // on demand while keeping all other pre-rendered thumbnails warm.
  const key = card.faces[side]?.types?.includes('planeswalker')
    ? [card, side, 'planeswalker-2'] : [card, side];
  return digest(canonical(key));
}
const hashPattern = /^[a-f0-9]{64}$/;
export function library(client, Bucket, root) {
  let base, hash;
  const overrides = new Map();
  function trackSymbols(files) {
    overrides.clear();
    if (!base) return;
    for (const file of new Set([...Object.keys(files), ...Object.keys(base.files)])) {
      if (file.startsWith('collection/symbols/') && files[file] !== base.files[file])
        overrides.set(file, digest(files[file] ?? 'removed'));
    }
  }
  function symbolVersion(card) {
    const code = String(card.tags?.set ?? '').toLowerCase();
    return overrides.get('collection/symbols/' + code + '-' + card.rarity[0] + '.svg');
  }
  async function get(prefix, id) {
    if (!hashPattern.test(id)) throw new Error('Invalid library reference');
    const result = await client.send(new GetObjectCommand({ Bucket, Key: 'library/' + prefix + '/' + id }));
    const bytes = Buffer.from(await result.Body.transformToByteArray());
    if (digest(bytes) !== id) throw new Error('Library checksum mismatch');
    return bytes;
  }
  async function load(record) {
    if (!record.library) {
      hash = base = undefined;
      return record;
    }
    if (record.library !== hash) {
      base = JSON.parse(gunzipSync(await get('bases', record.library)).toString());
      hash = record.library;
    }
    const files = { ...base.files };
    for (const [file, value] of Object.entries(record.changes)) {
      if (value === null) delete files[file];
      else files[file] = value;
    }
    return files;
  }
  function encode(files) {
    if (!base) return files;
    const changes = {};
    for (const [file, value] of Object.entries(files))
      if (base.files[file] !== value) changes[file] = value;
    for (const file of Object.keys(base.files)) if (!Object.hasOwn(files, file)) changes[file] = null;
    return { library: hash, changes };
  }
  function prepared(card, side, variant) {
    if (!base || variant === 'png' || symbolVersion(card)) return;
    const id = base.views[viewKey(card, side)]?.[variant];
    if (id && hashPattern.test(id)) return 'library/views/' + id;
  }
  async function art(file) {
    if (!base || !Object.hasOwn(base.art, file) || file.split('/').some(s => !s || s === '.' || s === '..' || s.includes('\\'))) return;
    return get('art', base.art[file]);
  }
  async function prepare(card) {
    if (!base) return;
    for (const file of new Set(card.faces.map(face => face.art).filter(Boolean))) {
      const bytes = await art(file);
      if (!bytes) throw new Error('Unknown artwork');
      const path = join(root, 'collection/art', file);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    }
  }
  async function serve(req, res, url) {
    const picker = url.pathname === '/api/editor/art';
    const file = picker ? url.searchParams.get('file') :
      decodeURIComponent(url.pathname.slice('/api/renderer/assets/local_art/'.length));
    if (file === null) return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(Object.keys(base.art)));
    const bytes = await art(file);
    if (!bytes) return res.writeHead(404).end();
    const etag = '"' + digest(bytes) + '"';
    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) return res.writeHead(304).end();
    if (picker) {
      const { default: sharp } = await import('sharp');
      const thumb = await sharp(bytes).resize(360, 260, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer();
      return res.writeHead(200, { 'Content-Type': 'image/webp' }).end(thumb);
    }
    res.writeHead(200, { 'Content-Type': /\.png$/i.test(file) ? 'image/png' : 'image/jpeg' }).end(bytes);
  }
  return { load, encode, prepared, prepare, serve, trackSymbols, symbolVersion, id: () => hash };
}
