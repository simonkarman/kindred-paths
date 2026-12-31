import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { artworkThumbnail, listArtwork } from '../artwork';

test('browse local images recursively and generate bounded thumbnails without following external links', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kindred-art-'));
  const original = process.env.KP_COLLECTION_PATH;
  process.env.KP_COLLECTION_PATH = root;
  try {
    assert.deepEqual(await listArtwork(), []);
    const art = join(root, 'art');
    await mkdir(join(art, 'Harbor'), { recursive: true });
    const file = 'Harbor/Beacon Keeper.PNG';
    await sharp({ create: { width: 720, height: 480, channels: 3, background: 'white' } })
      .png().toFile(join(art, file));
    await writeFile(join(art, 'notes.txt'), 'notes');
    await writeFile(join(root, 'outside.png'), 'outside');
    await symlink(join(root, 'outside.png'), join(art, 'link.png'));
    assert.deepEqual(await listArtwork(), [file]);
    const image = await sharp(await artworkThumbnail(file)).metadata();
    assert.equal(image.format, 'webp');
    assert.equal(image.width, 360);
    assert.equal(image.height, 240);
    await assert.rejects(artworkThumbnail('../outside.png'), /Invalid asset path/);
    await assert.rejects(artworkThumbnail('link.png'), /Invalid asset path/);
  } finally {
    if (original === undefined) delete process.env.KP_COLLECTION_PATH;
    else process.env.KP_COLLECTION_PATH = original;
    await rm(root, { recursive: true, force: true });
  }
});
