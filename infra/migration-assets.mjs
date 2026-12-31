import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { Layout } from '@kindred-paths/shared';
import { viewKey } from './runtime/library.mjs';
import { digest } from './runtime/images.mjs';

export async function upload(s3, Bucket, Key, Body, ContentType = 'application/octet-stream') {
  const checksum = createHash('sha256').update(Body).digest('base64');
  const head = async () => {
    try {
      const result = await s3.send(new HeadObjectCommand({ Bucket, Key, ChecksumMode: 'ENABLED' }));
      if (result.ChecksumSHA256 !== checksum || result.ContentLength !== Body.length)
        throw new Error('Different object at immutable destination ' + Key);
      return true;
    } catch (error) {
      if (error.$metadata?.httpStatusCode !== 404) throw error;
      return false;
    }
  };
  if (await head()) return;
  await s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType, ChecksumSHA256: checksum, IfNoneMatch: '*' }));
  if (!await head()) throw new Error('Missing object after upload');
}

export async function workers(items, run, concurrency = 6) {
  const queue = [...items];
  async function worker() {
    while (queue.length) await run(queue.shift());
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
}

export async function originalArt(cards, collection, put) {
  const root = await realpath(join(collection, 'art'));
  const files = [...new Set(cards.flatMap(c => c.faces.map(f => f.art).filter(Boolean)))].sort();
  const index = new Map(), pending = new Map();
  let bytes = 0;
  await workers(files, async file => {
    if (!/\.(jpe?g|png)$/i.test(file) || file.split('/').some(s => !s || s === '.' || s === '..' || s.includes('\\')))
      throw new Error('Invalid artwork reference');
    const path = await realpath(join(root, file));
    if (!path.startsWith(root + sep)) throw new Error('Artwork outside collection');
    const body = await readFile(path);
    const hash = digest(body);
    index.set(file, hash);
    if (!pending.has(hash)) {
      bytes += body.length;
      pending.set(hash, put('library/art/' + hash, body, file.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'));
    }
    await pending.get(hash);
  });
  console.log('Referenced artwork', files.length, 'unique objects', pending.size, 'bytes', bytes);
  return Object.fromEntries(files.map(name => [name, index.get(name)]));
}

// One build per printable side. Keep the original art private and only stage
// derived gallery sizes here. Full PNGs are generated on demand by the server.
export async function galleryViews(cards, put) {
  const { createChromiumRenderer } = await import('@kindred-paths/renderer/cardconjurer/chromium');
  const { default: sharp } = await import('sharp');
  const renderer = await createChromiumRenderer();
  const views = {};
  try {
    for (const card of cards) {
      if (card.tags?.deleted) continue;
      for (const side of new Layout(card.layout).isDualRenderLayout() ? [0, 1] : [0]) {
        const { png } = await renderer.render({ ...card, __faceIndex: side });
        const prepare = async (width, quality) => {
          const body = await sharp(png).resize(width).webp({ quality }).toBuffer();
          const id = digest(body);
          await put('library/views/' + id, body, 'image/webp');
          return id;
        };
        const [thumb, preview] = await Promise.all([prepare(488, 82), prepare(1100, 92)]);
        views[viewKey(card, side)] = { thumb, preview };
      }
    }
    return views;
  } finally { await renderer.close(); }
}
