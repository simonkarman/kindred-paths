import { chromium } from '../server/node_modules/playwright/index.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const base = process.env.KP_TEST_URL ?? 'http://127.0.0.1:4205';
const output = '/private/tmp/kp-card-editor';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: process.env.KP_HEADED !== 'true' });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (dialog) => dialog.accept());
const draft = async () => JSON.parse(await page.locator('[data-editor-cid]').getAttribute('data-draft'));
const command = async (query, label) => {
  await page.getByRole('button', { name: /Commands/ }).click();
  await page.getByRole('textbox', { name: 'Search commands' }).fill(query);
  if (label) await page.getByRole('button', { name: label, exact: true }).click();
  else await page.getByRole('textbox', { name: 'Search commands' }).press('Enter');
};
const ready = async (count = 1) =>
  page.waitForFunction(
    (count) => {
      const cs = [...document.querySelectorAll('.editor-preview canvas[data-preview-face]')];
      return cs.length === count && cs.every((c) => c.dataset.input === c.dataset.rendered && c.dataset.mode);
    },
    count,
    { timeout: 60000 },
  );
try {
  const context = await (await page.request.get(base + '/api/editor/context')).json();
  const fixture = resolve(process.env.KP_TEST_COLLECTION_PATH ?? '/private/tmp/kindred-v2-editor-fixture');
  assert.equal(
    context.collectionId,
    createHash('sha256').update(fixture).digest('hex'),
    'Refusing writes: server must use the test fixture',
  );
  const cards = await (await page.request.get(base + '/api/cards')).json();
  const ordinary = cards.find((c) => c.faces[0].name === 'Golden Eleven');
  const dual = cards.find((c) => c.layout === 'transform' && c.tags?.golden);
  await page.goto(base + '/editor?cid=' + ordinary.cid);
  await ready();
  assert.equal(await page.getByRole('tablist', { name: 'Open editors' }).count(), 0);
  assert(await page.locator('.editor-preview canvas').first().evaluate(e => e.getBoundingClientRect().height >= 300));
  await page.screenshot({ path: output + '/desktop.png', fullPage: true });
  // Normal editing changes only the draft, invalid numeric keystrokes cannot crash it.
  await page.getByRole('textbox', { name: 'Card name', exact: true }).fill('Unsaved Sentinel');
  assert.equal(
    (await (await page.request.get(base + '/api/editor/card/' + ordinary.cid)).json()).card.faces[0].name,
    ordinary.faces[0].name,
  );
  await page.getByRole('textbox', { name: 'Power', exact: true }).fill('-');
  assert.equal((await draft()).faces[0].pt.power, 3);
  await page.getByRole('textbox', { name: 'Power', exact: true }).fill('4');
  assert.equal((await draft()).faces[0].pt.power, 4);
  await command('revert name');
  assert.equal((await draft()).faces[0].name, ordinary.faces[0].name);
  await command('subtypes', 'Card · subtypes');
  assert.equal(
    await page.getByRole('combobox', { name: 'Add subtype' }).evaluate((e) => e === document.activeElement),
    true,
  );
  await page.keyboard.press('Escape');
  await command('adventure');
  assert.equal((await draft()).layout, 'adventure');
  await command('back rules');
  await page.waitForFunction(() =>
    document.querySelector('.face-switcher [aria-pressed=true]')?.textContent.includes('Adventure'),
  );
  await command('revert name');
  assert.equal((await draft()).faces[1].name, 'Other Side');
  await command('revert entire');
  assert.equal((await draft()).layout, 'normal');
  // Blue and blue hybrids keep their correct distinct symbol.
  await page.getByRole('button', { name: 'Edit mana cost' }).click();
  await page.getByRole('spinbutton', { name: 'blue mana', exact: true }).fill('2');
  assert.equal(
    await page.getByRole('spinbutton', { name: 'blue mana', exact: true }).locator('..').innerText(),
    'U',
  );
  await page.keyboard.press('Escape');
  await command('revert entire');
  // Typed blocks, reminder commands and face-specific navigation.
  await command('add inline-reminder');
  await page.getByRole('textbox', { name: 'Rule 3 inline-reminder' }).fill('Temporary reminder');
  assert.equal((await draft()).faces[0].rules[2].variant, 'inline-reminder');
  await command('revert rules');
  // Backend-independent transient AI transport fixtures. The production route is tested separately.
  let hold;
  await page.route('**/api/editor/ai', async (route) => {
    const input = route.request().postDataJSON();
    if (input.prompt === 'Wait then suggest')
      await new Promise((resolve) => {
        hold = resolve;
      });
    await route.fulfill({
      json: {
        message: 'A field-level suggestion.',
        revision: input.revision,
        documents: [],
        options: [
          {
            label: 'Ledger Sentinel',
            reason: 'A concise name',
            patches: [{ property: 'name', value: 'Ledger Sentinel' }],
          },
        ],
      },
    });
  });
  await page.getByRole('textbox', { name: 'Ask AI to change this card' }).fill('Suggest a name');
  const cardBeforePromptUndo = await draft();
  await page.keyboard.press('Meta+z');
  assert.deepEqual(await draft(), cardBeforePromptUndo);
  await page.getByRole('textbox', { name: 'Ask AI to change this card' }).fill('Suggest a name');
  await page.getByRole('combobox', { name: 'AI request mode' }).selectOption('options');
  await page.getByRole('button', { name: 'Send to AI', exact: true }).click();
  await page.getByRole('button', { name: 'Use option 1' }).click();
  assert.equal((await draft()).faces[0].name, 'Ledger Sentinel');
  await page.getByRole('textbox', { name: 'Card name', exact: true }).fill('Later Manual Name');
  assert.equal(await page.getByRole('button', { name: 'Undo this suggestion' }).isEnabled(), false);
  await page.getByRole('textbox', { name: 'Ask AI to change this card' }).fill('Wait then suggest');
  await page.getByRole('button', { name: 'Regenerate AI response' }).click();
  const deadline = Date.now() + 10000;
  while (!hold && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  assert(hold, 'AI request reached transport');
  await page.getByRole('textbox', { name: 'Card name', exact: true }).fill('Newest Manual Name');
  hold();
  await page.getByText(/This draft changed while/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Use option 1' }).isEnabled(), false);
  assert.equal((await draft()).faces[0].name, 'Newest Manual Name');
  await page.screenshot({ path: output + '/ai-conflict.png', fullPage: true });
  await page.getByRole('button', { name: 'Dismiss AI suggestions' }).click();
  // SPA and full reload both recover drafts, never overwriting disk.
  await page.getByRole('link', { name: 'Collection ↗' }).click();
  await page.waitForURL('**/search');
  await page.goto(base + '/editor?cid=' + ordinary.cid);
  await page.waitForFunction(() =>
    document.querySelector('[data-editor-cid]')?.dataset.draft.includes('Newest Manual Name'),
  );
  await page.reload();
  await page.getByRole('textbox', { name: 'Card name', exact: true }).waitFor();
  assert.equal((await draft()).faces[0].name, 'Newest Manual Name');
  // A second card uses minimal top tabs. Both previews and face controls remain visible while scrolling.
  await page.getByRole('combobox', { name: 'Open a card' }).selectOption(dual.cid);
  await ready(2);
  assert.equal(await page.getByRole('tab', { name: new RegExp(dual.faces[0].name) }).count(), 1);
  await page.screenshot({ path: output + '/dual-face.png', fullPage: true });
  await page.setViewportSize({ width: 700, height: 620 });
  await page.locator('.editor-form').evaluate((e) => (e.scrollTop = e.scrollHeight));
  const bounds = await page.evaluate(() => ({
    previews: [...document.querySelectorAll('.editor-preview canvas')].map((e) =>
      e.getBoundingClientRect().toJSON(),
    ),
    form: document.querySelector('.editor-form').getBoundingClientRect().toJSON(),
    face: document.querySelector('.face-switcher').getBoundingClientRect().toJSON(),
    ai: document.querySelector('.editor-ai').getBoundingClientRect().toJSON(),
    height: innerHeight,
  }));
  assert(bounds.previews.every((p) => p.y >= bounds.face.bottom && p.bottom <= bounds.form.y + 1));
  assert(bounds.previews.every(p => p.height >= 80), 'Compact previews must remain legible');
  assert(bounds.form.height >= 100, 'Short-window form must remain usable: ' + bounds.form.height);
  assert(bounds.ai.bottom <= bounds.height + 1);
  await page.screenshot({ path: output + '/compact.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Clone/create uses an explicit save, then a fresh version baseline; no original card is modified.
  await command('clone this');
  await page.getByRole('textbox', { name: 'Card name', exact: true }).fill('Fixture Editor Acceptance');
  const clone = await draft();
  assert.notEqual(clone.cid, dual.cid);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.editor-identity')?.textContent.includes('Saved'));
  const saved = await (await page.request.get(base + '/api/editor/card/' + clone.cid)).json();
  assert.equal(saved.card.faces[0].name, 'Fixture Editor Acceptance');
  // Compare a conflicting external save and deliberately retain this draft before saving again.
  const external = structuredClone(saved.card);
  external.faces[0].name = 'External fixture change';
  assert.equal((await page.request.post(base + '/api/editor/save', { data: { card: external, expectedVersion: saved.version } })).status(), 200);
  await page.getByRole('textbox', { name: 'Card name', exact: true }).fill('Local fixture change');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText(/changed on disk/).waitFor();
  await command('compare');
  await page.getByRole('button', { name: 'Keep my draft over this version' }).click();
  assert.equal((await draft()).faces[0].name, 'Local fixture change');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.editor-identity')?.textContent.includes('Saved'));
  // Soft-delete the temporary created fixture through the same explicit save operation.
  await command('soft-delete');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.editor-identity')?.textContent.includes('Saved'));
  assert.equal(
    (await (await page.request.get(base + '/api/editor/card/' + clone.cid)).json()).card.tags.deleted,
    true,
  );
  assert.deepEqual(errors, []);
  await writeFile(
    output + '/results.json',
    JSON.stringify(
      {
        keyboard: true,
        transientAI: true,
        staleAIProtected: true,
        navigationRecovery: true,
        explicitSave: true,
        dualFaces: true,
        shortWindow: bounds,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    'PASS editor keyboard, transitions, AI options/stale result, navigation recovery, tabs, short-window and explicit save',
  );
} catch (error) {
  await page.screenshot({ path: output + '/failure.png', fullPage: true });
  console.log(errors);
  throw error;
} finally {
  await browser.close();
}
