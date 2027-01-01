import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { library as createLibrary } from './library.mjs';
import { digest } from './images.mjs';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getCidFromFilename, isPublicCard, SerializedCardSchema } from '@kindred-paths/shared';

// Small single-editor pilot. One conditional write covers the card, undo history,
// Git checkpoints and conversation together. Never include render caches or credentials.
export async function snapshot(root, externalArt = false) {
  const files = {};
  async function visit(path) {
    for (const entry of (await readdir(join(root, path), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = join(path, entry.name);
      if (externalArt && file === 'collection/art') continue;
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile()) files[file] = (await readFile(join(root, file))).toString('base64');
      else throw new Error('Unsupported file in pilot data');
    }
  }
  await visit('');
  return JSON.stringify(files);
}

async function restore(root, raw) {
  const files = JSON.parse(raw);
  if (!files['collection/.git/HEAD']) throw new Error('Invalid pilot snapshot');
  const stage = root + '.next';
  await rm(stage, { recursive: true, force: true });
  for (const dir of ['collection/art', 'collection/sets', 'collection/symbols', 'collection/cards',
    'collection/.git/refs/tags', 'collection/.git/objects/info', 'collection/.git/objects/pack', 'workspace'])
    await mkdir(join(stage, dir), { recursive: true });
  for (const [file, value] of Object.entries(files)) {
    if (!/^(collection|workspace)\//.test(file) || file.split('/').includes('..') || file.includes('\\'))
      throw new Error('Invalid pilot path');
    const target = join(stage, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(value, 'base64'));
  }
  await rm(root, { recursive: true, force: true });
  await rename(stage, root);
  delete globalThis.__kpAllCardsMemo;
}

export function store(client, bucket, root, seed) {
  const key = { Bucket: bucket, Key: 'pilot.json' };
  const library = createLibrary(client, bucket, root);
  let etag, current, assets, cards, hydrated;
  // The gallery only needs card JSON. Materialize Git and editor files on first use.
  async function ensureFiles() {
    if (hydrated) return;
    await restore(root, current);
    hydrated = true;
  }
  function catalog() {
    if (!cards) {
      cards = [];
      const files = JSON.parse(current);
      for (const file of Object.keys(files).sort()) {
        if (!file.startsWith('collection/cards/')) continue;
        const cid = getCidFromFilename(file.slice('collection/cards/'.length));
        if (cid) cards.push(SerializedCardSchema.parse({ ...JSON.parse(Buffer.from(files[file], 'base64')), cid }));
      }
      if (new Set(cards.map(c => c.cid)).size !== cards.length) throw new Error('Duplicate card IDs');
    }
    return cards;
  }
  function remember(raw) {
    current = raw;
    cards = undefined;
    if (library.id()) { library.trackSymbols(JSON.parse(raw)); assets = library.id(); return; }
    const files = Object.entries(JSON.parse(raw)).filter(([name]) =>
      name.startsWith('collection/art/') || name.startsWith('collection/symbols/'));
    assets = digest(JSON.stringify(files));
  }
  async function load(light = false) {
    let result;
    try {
      result = await client.send(new GetObjectCommand({ ...key, IfNoneMatch: etag }));
    } catch (error) {
      if (error.$metadata?.httpStatusCode === 304 && etag) return light ? undefined : ensureFiles();
      if (error.name !== 'NoSuchKey' && error.$metadata?.httpStatusCode !== 404) throw error;
      const raw = await readFile(seed, 'utf8');
      try {
        await client.send(new PutObjectCommand({ ...key, Body: raw, IfNoneMatch: '*' }));
      } catch (conflict) {
        if (conflict.$metadata?.httpStatusCode !== 412) throw conflict;
      }
      etag = undefined;
      return load(light);
    }
    etag = undefined;
    hydrated = false;
    const record = JSON.parse(await result.Body.transformToString());
    remember(JSON.stringify(await library.load(record)));
    etag = result.ETag;
    if (!light) await ensureFiles();
  }
  async function save() {
    if (!etag || !hydrated) throw new Error('Load pilot data before writing');
    const raw = await snapshot(root, !!library.id());
    if (raw === current) return;
    const previous = etag;
    etag = undefined;
    const result = await client.send(new PutObjectCommand({ ...key, Body: JSON.stringify(library.encode(JSON.parse(raw))), IfMatch: previous }));
    etag = result.ETag;
    remember(raw);
  }
  return { load, save, catalog, library: { ...library, ensureFiles },
    assets: card => [assets, library.symbolVersion(card) ?? ''], invalidate: () => { etag = undefined; } };
}

export async function readCards(root) {
  const cards = [];
  const seen = new Set();
  for (const file of (await readdir(join(root, 'collection/cards'))).sort()) {
    const cid = getCidFromFilename(file);
    if (!cid) continue;
    // The renderer resolves by ID. Ambiguous IDs must never authorize the wrong file.
    if (seen.has(cid)) return [];
    seen.add(cid);
    const result = SerializedCardSchema.safeParse({
      ...JSON.parse(await readFile(join(root, 'collection/cards', file), 'utf8')), cid,
    });
    if (!result.success) continue;
    cards.push(result.data);
  }
  return cards;
}

export async function publicCards(root, query = 'public=true') {
  return scoped(await readCards(root), query);
}

export function scoped(cards, query) {
  if (query === 'public=true') return cards.filter(isPublicCard);
  // Only the synthetic seed uses a set filter. Never apply the gallery search as an access policy.
  const set = /^set:([a-z0-9_-]+)$/i.exec(query)?.[1]?.toLowerCase();
  if (!set) return [];
  return cards.filter(card => !card.tags?.deleted && typeof card.tags?.set === 'string' && card.tags.set.toLowerCase() === set);
}

export function printed(card) {
  // Do not serialize editorial tags, artwork paths, filenames, notes or workspace data.
  return { ...card, tags: typeof card.tags?.set === 'string' ? { set: card.tags.set.toLowerCase() } : {}, faces: card.faces.map(face => {
    const { art: _art, ...fields } = face;
    return fields;
  }) };
}

export async function visible(root, query) {
  return (await publicCards(root, query)).map(printed);
}
