import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRendererAsset, rendererBootstrap } from '../browser-assets';

test('renderer resources are plain Node operations with defaults, without Next initialization', async () => {
  const saved = process.env.KP_CARDCONJURER_PATH;
  delete process.env.KP_CARDCONJURER_PATH;
  try {
    const asset = await readRendererAsset(['js', 'autoFrame.js']);
    assert.equal(asset.contentType, 'text/javascript');
    assert(Buffer.from(asset.bytes).toString().includes('/api/renderer/assets/js/frames/pack'));
    const html = await rendererBootstrap();
    assert(html.includes('Private in-memory CC preferences'));
    assert(html.includes('window.kpReady'));
    assert(!html.includes('<iframe'));
  } finally {
    if (saved) process.env.KP_CARDCONJURER_PATH = saved;
  }
});
test('renderer asset operation rejects traversal and unsupported content', async () => {
  for (const path of [['js', '..', 'index.html'], ['js', '../index.html'], ['.git', 'config'], ['js', '..\\index.html']]) {
    await assert.rejects(readRendererAsset(path));
  }
});

test('missing official set symbols are blank, other missing assets still fail', async () => {
  const symbol = await readRendererAsset(['img', 'setSymbols', 'official', 'zzz-u.svg']);
  assert.equal(symbol.contentType, 'image/svg+xml');
  assert.match(Buffer.from(symbol.bytes).toString(), /width="1" height="1"/);
  await assert.rejects(readRendererAsset(['local_art', 'zzz-u.svg']));
  await assert.rejects(readRendererAsset(['img', 'setSymbols', 'official', 'custom', 'zzz-u.svg']));
});
