// Production adapter integration tests. Run against the dev server with a TEMPORARY collection.
// KP_TEST_URL=http://127.0.0.1:4205 node scripts/test-browser-renderer.mjs
import { chromium } from '../server/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';
import { writeFile, mkdir } from 'node:fs/promises';
const base = process.env.KP_TEST_URL ?? 'http://127.0.0.1:4205';
const output = process.env.KP_TEST_OUTPUT ?? '/private/tmp/kp-browser-renderer';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto(base + '/renderer-lab');
  await page.evaluate(() => localStorage.setItem('workspace-sentinel', 'preserved'));
  await page.getByText('Renderer diagnostics', { exact: true }).click();
  const cardsResponse = await page.request.get(base + '/api/cards');
  const data = await cardsResponse.json();
  const cards = (Array.isArray(data) ? data : data.cards).filter(c => c.tags?.golden);
  async function waitPreview(count) {
    await page.waitForFunction(n => {
      const canvases = [...document.querySelectorAll('canvas[data-preview-face]')];
      return canvases.length === n && canvases.every(c => c.dataset.revision
        && c.dataset.input === c.dataset.rendered && !c.classList.contains('invisible'))
        && [...document.querySelectorAll('[data-live-preview] [role=status]')].every(s => s.textContent === 'Live preview');
    }, count, { timeout: 45000 });
  }
  async function apply(card) {
    await page.getByRole('textbox', { name: 'Draft JSON', exact: true }).fill(JSON.stringify(card));
    await page.getByRole('button', { name: 'Apply snapshot', exact: true }).click();
    await page.waitForFunction(json => document.querySelector('main').dataset.draft === json, JSON.stringify(card));
    await waitPreview(['modal', 'transform'].includes(card.layout) ? 2 : 1);
  }
  async function rebuild(count) {
    const before = await page.locator('main').getAttribute('data-generation');
    await page.getByRole('button', { name: 'Rebuild preview', exact: true }).click();
    await page.waitForFunction(before => document.querySelector('main').dataset.generation !== before, before);
    await waitPreview(count);
  }
  async function pixels() {
    return page.locator('canvas[data-preview-face]').evaluateAll(canvases => canvases.map(canvas => canvas.toDataURL()));
  }
  let roundedPixels = 0;
  function assertPixels(actual, expected, name) {
    assert.equal(actual.length, expected.length, name);
    for (let face = 0; face < actual.length; face += 1) {
      if (actual[face] === expected[face]) continue;
      const a = PNG.sync.read(Buffer.from(actual[face].split(',')[1], 'base64'));
      const b = PNG.sync.read(Buffer.from(expected[face].split(',')[1], 'base64'));
      assert.equal(a.width, b.width); assert.equal(a.height, b.height);
      let rounding = 0;
      for (let i = 0; i < a.data.length; i += 4) {
        let difference = 0;
        for (let channel = 0; channel < 4; channel += 1) difference = Math.max(difference, Math.abs(a.data[i + channel] - b.data[i + channel]));
        // Browser GPU/CPU canvas compositing may round one channel by one level.
        if (difference > 1) {
          writeFileSync(output + '/actual.png', PNG.sync.write(a)); writeFileSync(output + '/expected.png', PNG.sync.write(b));
        }
        assert(difference <= 1, name + ': face ' + face + ', pixel ' + i / 4 + ', delta ' + difference);
        if (difference) rounding += 1;
      }
      roundedPixels += rounding;
    }
  }
  const results = [];
  // Complete corpus exercises every existing frame/layout branch, artwork and custom symbols.
  for (const original of cards.slice(Number(process.env.KP_TEST_START ?? 0))) {
    await apply(original);
    const changed = structuredClone(original);
    for (const face of changed.faces) face.name += ' Revised';
    await apply(changed);
    const warm = await pixels();
    const modes = await page.locator('canvas[data-preview-face]').evaluateAll(cs => cs.map(c => c.dataset.mode));
    await rebuild(warm.length);
    assertPixels(await pixels(), warm, original.faces[0].name + ': warm name differs from fresh render');
    results.push({ name: original.faces[0].name, layout: original.layout, faces: warm.length, modes, equal: true });
    console.log('PASS', original.faces[0].name, original.layout, modes.join(','));
  }
  // Clearing, rules growth, hybrid vs ordinary mana, art removal, P/T removal and both-face dependencies.
  const complex = process.env.KP_TEST_SKIP_CLEARING ? [] : cards.filter(c => c.layout !== 'normal' || c.isToken
    || c.faces[0].types.includes('planeswalker') || c.faces[0].types.includes('land'));
  for (const original of complex) {
    await apply(original);
    const cleared = structuredClone(original);
    for (const face of cleared.faces) { face.name = ''; face.rules = []; face.art = undefined; }
    await apply(cleared);
    const updated = await pixels();
    await rebuild(updated.length);
    assertPixels(await pixels(), updated, original.faces[0].name + ': clearing differs from fresh');
  }
  const ordinary = cards.find(c => c.layout === 'normal' && !c.isToken && c.faces[0].types.includes('creature') && c.faces[0].rules?.length);
  async function compareChange(original, change, name) {
    await apply(original); const changed = structuredClone(original); change(changed); await apply(changed);
    const warm = await pixels();
    await rebuild(warm.length);
    assertPixels(await pixels(), warm, name);
    console.log('PASS CHANGE', name);
  }
  for (const sample of [ordinary, cards.find(c => c.layout === 'adventure'), cards.find(c => c.layout === 'modal'),
    cards.find(c => c.layout === 'transform'), cards.find(c => c.faces[0].types.includes('planeswalker'))]) {
    await compareChange(sample, c => {
      c.faces[0].rules = [{ variant: 'ability', content: 'Whenever you draw a card, you may gain 1 life. '.repeat(6) }];
    }, 'dense rules ' + sample.layout);
    await compareChange(sample, c => { c.faces[0].rules = []; }, 'clear rules ' + sample.layout);
  }
  for (const sample of cards.filter(c => ['modal', 'transform'].includes(c.layout))) {
    await compareChange(sample, c => { if (c.faces[1].pt) c.faces[1].pt = { power: 9, toughness: 8 }; }, 'back P/T ' + sample.faces[0].name);
  }
  await compareChange(ordinary, c => { c.faces[0].manaCost = { 'white/blue': 1 }; }, 'hybrid mana');
  await compareChange(ordinary, c => { c.faces[0].pt = undefined; }, 'P/T removal');
  const fontBase = structuredClone(ordinary);
  fontBase.faces[0].rules = [{ variant: 'ability', content: 'Draw a card.' }];
  await apply(fontBase); await rebuild(1);
  await compareChange(fontBase, c => { c.faces[0].rules = [
    { variant: 'ability', content: '{bold}Draw a card.{/bold} Then add {u}.' },
    { variant: 'flavor', content: 'An unfamiliar sky, an unfinished story.' },
  ]; }, 'new bold and italic font glyphs');
  // Input event through React to two animation frames after canvas publication (a conservative paint bound).
  const performanceCases = [];
  for (const sample of [ordinary, cards.find(c => c.layout === 'modal'), cards.find(c => c.layout === 'transform')]) {
    const dense = structuredClone(sample);
    dense.faces[0].rules = [{ variant: 'ability', content: 'Whenever you draw a card, you may gain 1 life. '.repeat(5) }];
    await apply(dense);
    const timings = await page.evaluate(async () => {
      const input = document.querySelector('textarea[aria-label="Face 1 rules"]');
      const canvases = [...document.querySelectorAll('canvas[data-preview-face]')];
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      const times = [];
      for (let i = 0; i < 30; i++) {
        const before = canvases.map(c => c.dataset.revision), start = performance.now();
        setter.call(input, 'Whenever you draw a card, you may gain 1 life. '.repeat(5) + 'Test ' + i);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(resolve => {
          const observer = new MutationObserver(() => {
            if (canvases.every((c, j) => c.dataset.revision !== before[j])) {
              observer.disconnect(); requestAnimationFrame(() => requestAnimationFrame(resolve));
            }
          }); canvases.forEach(c => observer.observe(c, { attributes: true }));
        });
        times.push(performance.now() - start);
      }
      return times.sort((a, b) => a - b);
    });
    const p95 = timings[Math.ceil(timings.length * 0.95) - 1];
    performanceCases.push({ layout: sample.layout, p95, timings });
    assert(p95 < 100, sample.layout + ': input-to-paint p95 ' + p95 + 'ms >=100ms');
  }
  const p95 = Math.max(...performanceCases.map(c => c.p95));
  // Burst edits while a structural rebuild is underway. Last revision must win.
  const last = structuredClone(ordinary); last.tags.borderless = true; last.faces[0].name = 'Latest wins';
  await page.getByRole('textbox', { name: 'Draft JSON', exact: true }).fill(JSON.stringify(last));
  await page.getByRole('button', { name: 'Apply snapshot', exact: true }).click();
  await page.getByRole('textbox', { name: 'Face 1 name', exact: true }).fill('Latest wins again');
  await waitPreview(1);
  const latest = await pixels();
  await rebuild(1);
  assertPixels(await pixels(), latest, 'latest wins');
  assert.equal(await page.evaluate(() => localStorage.getItem('workspace-sentinel')), 'preserved');
  assert.equal(await page.locator('iframe[title="Card rendering engine"]').count(), 1);
  await page.screenshot({ path: output + '/single-face.png', fullPage: true });
  await apply(cards.find(c => c.layout === 'modal'));
  await page.screenshot({ path: output + '/dual-face.png', fullPage: true });
  await page.goto(base + '/');
  assert.equal(await page.locator('iframe[title="Card rendering engine"]').count(), 0);
  assert.deepEqual(errors, []);
  const report = { cards: results.length, faces: results.reduce((n, r) => n + r.faces, 0), clearingCases: complex.length,
    p95, performanceCases, roundedPixels, results, errors, storagePreserved: true, disposalVerified: true };
  await writeFile(output + '/results.json', JSON.stringify(report, null, 2));
  console.log('PASS', JSON.stringify({ cards: report.cards, faces: report.faces, clearingCases: complex.length, p95 }));
} catch (error) {
  console.log('FAIL STATE', await page.locator('main').innerText(), errors);
  console.log('CANVASES', await page.locator('canvas[data-preview-face]').evaluateAll(cs => cs.map(c => ({ ...c.dataset }))));
  await page.screenshot({ path: output + '/failure.png', fullPage: true });
  throw error;
} finally { await browser.close(); }
