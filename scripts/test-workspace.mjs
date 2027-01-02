// Use an isolated dev server and: node --import ./scripts/register-typescript.mjs scripts/test-workspace.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { askAboutCard } from '../apps/web/src/core/ai/card-threads.ts';
import { sendChatMessage } from '../apps/web/src/core/workspace/chat.ts';
import { getWorkspace, workspacePath } from '../apps/web/src/core/workspace/store.ts';
const base = process.env.KP_TEST_URL ?? 'http://127.0.0.1:4205';
process.env.KP_COLLECTION_PATH = resolve('/private/tmp/kindred-v2-editor-fixture');
process.env.KP_WORKSPACE_DIR = '/private/tmp/kp-v2-workspace';
process.env.KP_CACHE_DIR = '/private/tmp/kp-v2-editor-cache';
const output = '/private/tmp/kp-workspace-ui';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: process.env.KP_HEADED !== 'true' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1080 } });
page.setDefaultTimeout(120000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
const state = async () => (await page.request.get(base + '/api/workspace')).json();
const ready = () =>
  page.waitForFunction(
    () => {
      const cs = [...document.querySelectorAll('.workspace-editor canvas[data-preview-face]')];
      return cs.length && cs.every((c) => c.dataset.input === c.dataset.rendered && c.dataset.mode);
    },
    undefined,
    { timeout: 60000 },
  );
const _command = async (q) => {
  await page.getByRole('button', { name: /Commands/ }).click();
  await page.getByRole('textbox', { name: 'Search commands' }).fill(q);
  await page.getByRole('textbox', { name: 'Search commands' }).press('Enter');
};
try {
  const context = await (await page.request.get(base + '/api/editor/context')).json();
  assert.equal(
    context.collectionId,
    createHash('sha256').update(process.env.KP_COLLECTION_PATH).digest('hex'),
    'Refusing writes outside fixture',
  );
  assert.equal(
    (await state()).revision,
    (await getWorkspace()).revision,
    'Browser server must use the same isolated workspace',
  );
  await mkdir(dirname(workspacePath()), { recursive: true });
  await writeFile(
    workspacePath(),
    JSON.stringify({
      schema: 1,
      revision: (await state()).revision + 1,
      drafts: {},
      editors: [],
      activeEditor: null,
      chats: [],
      activeChat: null,
      origins: {},
    }),
  );
  const { promise: waiting, resolve: release } = Promise.withResolvers();
  await page.route('**/api/render/**', async route => {
    await waiting;
    await route.continue();
  });
  await page.goto(base + '/search?q=set:gld', { waitUntil: 'domcontentloaded' });
  const first = page.locator('.collection-card').first();
  const placeholder = first.locator('.card-skeleton');
  try {
    await placeholder.waitFor();
    assert((await placeholder.boundingBox()).height > 200);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await placeholder.evaluate(el => getComputedStyle(el, '::before').animationName), 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  } finally {
    release();
  }
  await first.locator('[aria-busy=false] img').waitFor();
  assert.equal(await placeholder.count(), 0);
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByText('Drafts up to date', { exact: true }).waitFor();
  const button = name => page.getByRole('button', { name, exact: true });
  await button('Select').click();
  await page.getByRole('checkbox', { name: 'Select Golden Eleven', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.selection-names button').length === 1);
  await page.getByRole('checkbox', { name: 'Select Golden Thirteen', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.selection-names button').length === 2);
  assert.equal(await page.locator('.chat-history').count(), 0);
  await page.screenshot({ path: output + '/gathering.png', fullPage: true });
  assert.equal((await state()).chats.length, 0);
  await button('Start chat').click();
  await page.getByRole('dialog', { name: 'New Chat' }).waitFor();
  const firstChat = (await state()).activeChat;
  await button('Rename chat').click();
  const chatName = page.getByLabel('Chat name', { exact: true });
  await chatName.fill('   ');
  assert(await button('Rename').isDisabled());
  await chatName.fill('Golden examples');
  await chatName.press('Enter');
  await page.getByRole('dialog', { name: 'Golden examples' }).waitFor();
  await sendChatMessage({ chatId: firstChat, requestId: crypto.randomUUID(), prompt: 'Initial question', useDrafts: false },
    async () => ({ blocks: [{ type: 'text', text: 'Ready.' }], actions: [] }));
  await page.getByRole('textbox', { name: 'Message Kindred' }).fill('A persistent unfinished thought');
  await button('Close chat').click();
  await page.getByRole('link', { name: 'Golden Eleven', exact: true }).click();
  await ready();
  assert.equal(await page.getByRole('tablist', { name: 'Open editors' }).count(), 0);
  await page.getByRole('textbox', { name: 'Card name', exact: true }).fill('Manual workspace draft');
  await page.getByRole('textbox', { name: 'Card name', exact: true }).press('Tab');
  await page.getByText('Drafts up to date', { exact: true }).waitFor();
  assert(
    Object.values((await state()).drafts).some((d) => d.card.faces[0].name === 'Manual workspace draft'),
  );
  await page.screenshot({ path: output + '/editor-and-collection.png', fullPage: true });
  // The thumbnail opens another editor while retaining the first draft.
  await page.getByRole('link', { name: 'Golden Thirteen', exact: true }).click();
  assert(Object.values((await state()).drafts).some(d => d.card.faces[0].name === 'Manual workspace draft'));
  await page.waitForFunction(
    () => document.querySelector('input[aria-label="Card name"]')?.value === 'Golden Thirteen',
  );
  await ready();
  assert.equal(await page.getByRole('tablist', { name: 'Open editors' }).count(), 1);
  assert.equal(await page.locator('.site-header .drawer-toggle, .site-header .close-editors').count(), 0);
  await button('Hide editors').click();
  await button('Resume Manual workspace draft').waitFor();
  await page.keyboard.press('Meta+k');
  assert.equal(await page.getByRole('dialog', { name: 'Card commands' }).count(), 0);
  await button('Resume Golden Thirteen').click();
  await button('Close all editors').waitFor();
  await page.reload();
  await ready();
  const reopen = async () => {
    await button('Settings').click();
    await page.getByRole('link', { name: 'Chats', exact: true }).click();
    await page.locator(`[data-chat-id="${firstChat}"]`).click();
    await button('Close chat').waitFor();
  };
  await reopen();
  assert.equal(
    await page.getByRole('textbox', { name: 'Message Kindred' }).inputValue(),
    'A persistent unfinished thought',
  );
  // Real backend chat operations with an injected model, persisted in the same fixture workspace.
  await page.route('**/api/workspace/chat', async (route) => {
    const input = route.request().postDataJSON();
    const next = await sendChatMessage(input, async (providerInput) => {
      const context = JSON.parse(providerInput.prompt);
      const cid = context.mainCards[0].cid;
      return {
        blocks: [
          { type: 'text', text: 'Here is a focused naming change.' },
          { type: 'card_link', cid, label: 'Reference card' },
        ],
        actions: [
          {
            type: 'edit',
            cid,
            patches: [{ property: 'name', value: 'Ledger Hound' }],
            reason: 'Fits the set theme.',
          },
        ],
      };
    });
    await route.fulfill({ json: next });
  });
  await page.getByRole('textbox', { name: 'Message Kindred' }).fill('Suggest a shorter name');
  const composer = page.getByRole('textbox', { name: 'Message Kindred' });
  await composer.press('Meta+Enter');
  assert.equal(await composer.inputValue(), 'Suggest a shorter name\n');
  await composer.press('Enter');
  await page.getByText(/Unsaved editor changes exist/).waitFor();
  assert.equal(await page.locator('.card-selection').count(), 0);
  await page.screenshot({ path: output + '/dirty-draft-conflict.png', fullPage: true });
  await page.getByRole('button', { name: 'Use current drafts', exact: true }).click();
  await page.getByRole('button', { name: 'Send message' }).click();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Review proposed change' });
  await review.waitFor();
  await page.keyboard.press('Escape');
  await review.waitFor({ state: 'hidden' });
  // Escape in a nested review must leave the conversation open.
  await button('Close chat').waitFor();
  await page.getByRole('button', { name: 'Apply to draft', exact: true }).click();
  await page.getByText('Applied · unsaved', { exact: true }).waitFor();
  const after = await state();
  const cid = after.chats.find((c) => c.id === firstChat).cardIds[0];
  assert.equal(after.drafts[cid].card.faces[0].name, 'Ledger Hound');
  assert.equal(
    (await (await page.request.get(base + '/api/editor/card/' + cid)).json()).card.faces[0].name,
    'Golden Eleven',
  );
  await button('Close chat').click();
  await button('New Chat').click();
  await button('Close chat').click();
  await button('New Chat').waitFor();
  assert.equal(await page.locator('.chat-directory > button').count(), 1);
  await reopen();
  assert.equal((await state()).chats.find((c) => c.id === firstChat).cardIds.length, 2);
  await page.getByRole('button', { name: 'Change cards', exact: true }).click();
  await page
    .getByRole('button', { name: /Remove .* from selection/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal((await state()).chats.find((c) => c.id === firstChat).cardIds.length, 2);
  await page.waitForFunction(() => {
    const canvases = [...document.querySelectorAll('.main-card canvas[data-preview-face]')];
    return canvases.length && canvases.every((c) => c.dataset.input === c.dataset.rendered && c.dataset.mode);
  });
  await page.screenshot({ path: output + '/workspace.png', fullPage: true });
  await button('Close chat').click();
  // Preview stays warm when the same shared reducer is connected to backend persistence.
  await page.getByRole('tab', { name: 'Ledger Hound', exact: false }).click();
  await page.waitForFunction(
    () => document.querySelector('input[aria-label="Card name"]')?.value === 'Ledger Hound',
  );
  await ready();
  await page.getByRole('textbox', { name: 'Card name', exact: true }).fill('Ledger Hound Revised');
  await ready();
  await page.setViewportSize({ width: 700, height: 720 });
  await page.waitForFunction(() => !document.querySelector('.chat-history'));
  await ready();
  await page.screenshot({ path: output + '/compact.png', fullPage: true });
  assert.equal(await page.locator('.face-switcher').count(), 0);
  assert(await page.locator('.editor-form').evaluate((el) => el.clientHeight >= 200));
  await page.getByRole('combobox', { name: 'Layout', exact: true }).selectOption('transform');
  await ready();
  assert.equal(await page.locator('.workspace-editor canvas[data-preview-face]').count(), 2);
  await page.keyboard.press('Meta+i');
  await page.locator('figure[data-selected=true] canvas[data-preview-face="1"]').waitFor();
  await page.keyboard.press('Control+i');
  await page.locator('figure[data-selected=true] canvas[data-preview-face="0"]').waitFor();
  await page.keyboard.press('Meta+j');
  await page.waitForFunction(() => document.activeElement?.matches('.ai-composer textarea'));
  await button('Keyboard shortcuts').click();
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor();
  await page.keyboard.press('Escape');
  await page.screenshot({ path: output + '/compact-dual.png', fullPage: true });
  await reopen();
  await page.locator('.chat-history').waitFor();
  assert.equal(await page.locator('.workspace-editor').count(), 0);
  await button('Close chat').click();
  await button('Show editors').click();
  await ready();
  await page.getByRole('combobox', { name: 'Layout', exact: true }).selectOption('normal');
  await ready();
  await page.setViewportSize({ width: 1600, height: 1080 });
  await page.getByText('Drafts up to date', { exact: true }).waitFor();
  await page.route('**/api/editor/ai', async route => {
    const input = route.request().postDataJSON();
    const card = structuredClone(input.card);
    card.faces[0].name = 'Review Sentinel';
    card.rarity = card.rarity === 'rare' ? 'common' : 'rare';
    const result = await askAboutCard(input, async () => ({
      message: 'A new name and rarity.',
      options: [{ label: 'Redesign', reason: 'Two changes', card }],
    }));
    await route.fulfill({ json: result });
  });
  const title = page.getByLabel('Card name', { exact: true });
  const previous = await title.inputValue();
  await button('Card chat').click();
  const prompt = page.getByLabel('Ask AI to change this card');
  await prompt.fill('Redesign this card');
  await prompt.press('Enter');
  await button('Preview').click();
  await review.locator('canvas[data-rendered]').first().waitFor();
  assert.equal(await title.inputValue(), previous);
  await review.getByRole('button', { name: 'Apply to draft' }).click();
  await button('Undo this suggestion').waitFor();
  assert.equal(await title.inputValue(), 'Review Sentinel');
  await button('Undo this suggestion').click();
  assert.equal(await title.inputValue(), previous);
  await page.getByText('Drafts up to date', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await writeFile(
    output + '/results.json',
    JSON.stringify(
      {
        backendPersistence: true,
        independentNavigation: true,
        minimalGathering: true,
        scopedAI: true,
        dirtyConflict: true,
        sharedDrafts: true,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    'PASS workspace persistence, navigation, gathering, tabs, real core AI proposals and explicit-save boundary',
  );
} catch (e) {
  await page.screenshot({ path: output + '/failure.png', fullPage: true });
  console.log(errors);
  throw e;
} finally {
  await browser.close();
}
