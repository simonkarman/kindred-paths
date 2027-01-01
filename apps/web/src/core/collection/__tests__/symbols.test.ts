import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { getSetMetadataForCard } from '@kindred-paths/renderer/cardconjurer/set-metadata';
import { changeSymbol, getSymbol, proposeSymbol, symbolCatalog } from '../symbols';

test('set symbols are scoped by rarity and version, including copy, hide and reset', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'symbols-'));
  for (const key of ['KP_COLLECTION_PATH', 'KP_CARDCONJURER_PATH', 'KP_CACHE_DIR']) {
    const saved = process.env[key];
    t.after(() => { if (!saved) delete process.env[key]; else process.env[key] = saved; });
    process.env[key] = temp;
  }
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, 'img/setSymbols/official');
  await mkdir(root, { recursive: true });
  const image = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle fill="red" cx="50" cy="50" r="44"/></svg>';
  await writeFile(join(root, 'aaa-c.svg'), image);
  const target = { code: 'XYZ', rarity: 'rare' };
  const meta = (rarity: string) => getSetMetadataForCard({ tags: { set: 'XYZ' }, rarity }).symbol;
  const empty = await getSymbol(target);
  const args = { ...target, version: empty.version, action: 'set', image };
  assert.equal((await proposeSymbol(args)).action, 'set');
  assert.equal((await getSymbol(target)).source, 'missing');
  await assert.rejects(changeSymbol({ ...args, code: '../' }));
  await assert.rejects(changeSymbol({ ...args, image: image.replace('<circle', '<script/> <circle') }));
  await assert.rejects(changeSymbol({ ...args, image: 'data:image/png;base64,abc' }));
  const saved = await changeSymbol(args);
  assert.equal(saved.source, 'custom');
  const pixel = await sharp(Buffer.from(saved.image!.slice(22), 'base64')).extract({ left: 80, top: 80, width: 1, height: 1 }).raw().toBuffer();
  assert.deepEqual([...pixel], [255, 0, 0, 255]);
  assert.equal(meta('rare'), 'custom/xyz');
  assert.equal(meta('common'), 'xyz');
  await assert.rejects(changeSymbol(args), /changed/);
  assert.deepEqual((await symbolCatalog()).map(s => s.code), ['XYZ', 'AAA']);
  const copied = await changeSymbol({ ...target, version: saved.version, action: 'copy', fromCode: 'aaa', fromRarity: 'common' });
  assert.equal(copied.source, 'custom');
  await changeSymbol({ ...target, version: copied.version, action: 'remove' });
  assert.equal(meta('rare'), 'xyz');
  const hide = { code: 'AAA', rarity: 'common', action: 'hide', version: empty.version };
  const hidden = await changeSymbol(hide);
  assert.equal(hidden.source, 'hidden');
  assert.equal((await changeSymbol({ ...hide, version: hidden.version, action: 'remove' })).source, 'bundled');
});
