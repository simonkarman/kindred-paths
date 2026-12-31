import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const base = process.env.KP_TEST_URL ?? 'http://127.0.0.1:4205';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
try {
  await page.goto(base + '/renderer-lab');
  await page.waitForFunction(() => document.querySelector('canvas[data-preview-face]')?.dataset.mode);
  await page.getByText('Renderer diagnostics', { exact: true }).click();
  const original = JSON.parse(await page.locator('main').getAttribute('data-draft'));
  const broken = structuredClone(original); broken.faces[0].art = 'missing-preview-art.png';
  await page.getByRole('textbox', { name: 'Draft JSON', exact: true }).fill(JSON.stringify(broken));
  await page.getByRole('button', { name: 'Apply snapshot', exact: true }).click();
  await page.getByRole('button', { name: 'Retry preview', exact: true }).waitFor({ timeout: 45000 });
  assert.equal(await page.locator('canvas[data-preview-face]').evaluate(c => c.classList.contains('invisible')), false);
  await page.getByRole('textbox', { name: 'Draft JSON', exact: true }).fill(JSON.stringify(original));
  await page.getByRole('button', { name: 'Apply snapshot', exact: true }).click();
  await page.waitForFunction(() => {
    const c = document.querySelector('canvas[data-preview-face]');
    return c.dataset.input === c.dataset.rendered && document.querySelector('[data-live-preview] [role=status]').textContent === 'Live preview';
  });
  // An absent @font-face rule resolves document.fonts.load() with an empty list.
  // Never publish that fallback as a successful render.
  const stylesheet = '**/api/renderer/assets/css/style-9.css';
  await page.route(stylesheet, route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.getByRole('button', { name: 'Rebuild preview', exact: true }).click();
  await page.getByRole('button', { name: 'Retry preview', exact: true }).waitFor({ timeout: 45000 });
  assert.match(await page.locator('main').innerText(), /Missing card font/);
  await page.unroute(stylesheet);
  await page.getByRole('button', { name: 'Retry preview', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('canvas[data-preview-face]')?.dataset.mode, undefined, { timeout: 45000 });
  console.log('PASS missing font blocks fallback and recovers after retry');
  const held = [];
  await page.route('**/api/renderer/bootstrap', route => { held.push(route); });
  await page.getByRole('button', { name: 'Rebuild preview', exact: true }).click();
  await page.getByRole('button', { name: 'Retry preview', exact: true }).waitFor({ timeout: 45000 });
  assert.match(await page.locator('main').innerText(), /timed out/i);
  await page.unroute('**/api/renderer/bootstrap');
  for (const route of held) await route.abort().catch(() => {});
  await page.getByRole('button', { name: 'Retry preview', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('canvas[data-preview-face]')?.dataset.mode, undefined, { timeout: 45000 });
  assert.equal(await page.locator('iframe[title="Card rendering engine"]').count(), 1);
  console.log('PASS missing asset retains image; timeout recovers; one live session');
} finally { await browser.close(); }
