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
