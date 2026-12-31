import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { getCollectionPath } from '../config';
import { readRendererAsset } from '../render/browser-assets';

const supported = /\.(png|jpe?g)$/i;
export async function listArtwork() {
  const root = join(getCollectionPath(), 'art');
  const files: string[] = [];
  async function visit(prefix: string) {
    for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const path = prefix + entry.name;
      if (entry.isDirectory()) await visit(path + '/');
      else if (entry.isFile() && supported.test(path)) files.push(path);
    }
  }
  try {
    await visit('');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  return files.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

export async function artworkThumbnail(path: string) {
  if (!supported.test(path)) throw new Error('Unsupported artwork');
  const { bytes } = await readRendererAsset(['local_art', ...path.split('/')]);
  return sharp(bytes).resize(360, 260, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer();
}
