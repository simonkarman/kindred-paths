// Compare canonical output to a baseline captured BEFORE changing renderer code.
// Uses an explicitly supplied fixture and baseline; never writes into either directory.
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const fixture = process.env.KP_COLLECTION_PATH;
const baseline = process.env.KP_NODE_BASELINE;
assert(fixture && baseline, 'Set KP_COLLECTION_PATH to a copied fixture and KP_NODE_BASELINE to pre-change PNGs');
process.env.KP_RENDER_DATE ??= '2026-09-12';
const { createCardconjurerNodeRenderer } = await import('../packages/renderer/dist/cardconjurer/node.js');
const renderer = await createCardconjurerNodeRenderer();
let count = 0;
for (const filename of await readdir(resolve(fixture, 'cards'))) {
  if (!filename.endsWith('.json')) continue;
  const card = JSON.parse(await readFile(resolve(fixture, 'cards', filename), 'utf8'));
  if (!card.tags?.golden) continue;
  card.cid = filename.match(/--([a-z0-9]{8})\.json$/)?.[1];
  assert(card.cid);
  for (let face = 0; face < (['modal', 'transform'].includes(card.layout) ? 2 : 1); face += 1) {
    const result = await renderer.render({ ...card, __faceIndex: face });
    const before = await readFile(resolve(baseline, `${card.cid}-${face}.png`));
    assert(result.png.equals(before), `${card.faces[0].name}, face ${face}: canonical render changed`);
    count += 1;
  }
}
console.log(`PASS ${count} canonical faces byte-identical to baseline`);
