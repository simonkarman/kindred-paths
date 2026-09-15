import { chromium } from '../server/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
const base = process.env.KP_TEST_URL ?? 'http://127.0.0.1:4205';
const browser = await chromium.launch({ headless: process.env.KP_HEADED !== 'true' });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('dialog', (dialog) => dialog.accept());
const results = [];
page.on('console', (m) => {
  if (m.text().startsWith('Render mode')) console.log(m.text());
});
try {
  const cards = await (await page.request.get(base + '/api/cards')).json();
  for (const layout of ['normal', 'modal', 'transform']) {
    const card = cards.find(
      (c) =>
        c.tags?.golden &&
        c.layout === layout &&
        c.faces[0].rules?.some((r) => r.variant === 'ability') &&
        !c.faces[0].types.includes('planeswalker') &&
        !c.faces[0].types.includes('land'),
    );
    console.log('Card', card.faces[0].name);
    await page.goto(base + '/editor?cid=' + card.cid);
    const rules = page.locator('.editor-form textarea[aria-label$="ability"]');
    await rules.first().fill('Whenever you draw a card, you may gain 1 life. '.repeat(5));
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('.editor-preview canvas')].every(
          (c) => c.dataset.input === c.dataset.rendered && c.dataset.mode,
        ),
      undefined,
      { timeout: 60000 },
    );
    const timings = await page.evaluate(async () => {
      const input = document.querySelector('.editor-form textarea[aria-label$="ability"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      const canvases = [...document.querySelectorAll('.editor-preview canvas')];
      const times = [];
      for (let i = 0; i < 30; i += 1) {
        const marker = `Sample${i}`;
        const start = performance.now();
        setter.call(input, 'Whenever you draw a card, you may gain 1 life. '.repeat(5) + marker);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((resolve, reject) => {
          let timeout = 0;
          const observer = new MutationObserver(() => {
            if (
              canvases.every((c) => c.dataset.input === c.dataset.rendered) &&
              canvases.some((c) => c.dataset.rendered.includes(marker))
            ) {
              observer.disconnect();
              clearTimeout(timeout);
              requestAnimationFrame(() => requestAnimationFrame(resolve));
            }
          });
          timeout = setTimeout(() => { observer.disconnect(); reject(new Error('Warm preview stalled')); }, 5000);
          canvases.forEach((c) => observer.observe(c, { attributes: true }));
        });
        times.push(performance.now() - start);
      }
      console.log('Render mode', canvases[0].dataset.mode, canvases[0].dataset.elapsedMs);
      return times.sort((a, b) => a - b);
    });
    const p95 = timings[Math.ceil(timings.length * 0.95) - 1];
    results.push({ layout, p95, timings });
    console.log(layout, JSON.stringify(timings));

    console.log('PASS', layout, p95.toFixed(1) + 'ms');
  }
  await writeFile(
    '/private/tmp/kp-card-editor/performance.json',
    JSON.stringify({ headed: process.env.KP_HEADED === 'true', results }, null, 2),
  );
  assert(
    results.every((r) => r.p95 < 100),
    'Editor p95 must be below 100ms',
  );
} finally {
  await browser.close();
}
