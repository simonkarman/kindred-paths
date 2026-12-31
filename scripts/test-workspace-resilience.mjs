// Run after test-workspace.mjs against its isolated fixture server.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { sendChatMessage } from '../apps/web/src/core/workspace/chat.ts';
process.env.KP_COLLECTION_PATH = '/private/tmp/kindred-v2-editor-fixture';
process.env.KP_WORKSPACE_DIR = '/private/tmp/kp-v2-workspace';
process.env.KP_CACHE_DIR = '/private/tmp/kp-v2-editor-cache';
const base = process.env.KP_TEST_URL ?? 'http://127.0.0.1:4205';
const output = '/private/tmp/kp-workspace-ui';
const browser = await chromium.launch({ headless: process.env.KP_HEADED !== 'true' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1080 } });
page.setDefaultTimeout(45000);
page.on('dialog', (d) => d.accept());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const get = async () => (await page.request.get(base + '/api/workspace')).json();
const op = async (command) => {
  const response = await page.request.post(base + '/api/workspace', { data: command });
  assert(response.ok(), await response.text());
  return response.json();
};
const waitState = async (predicate) => {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const state = await get();
    if (predicate(state)) return state;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Backend state did not settle');
};
const settledName = (name) => waitState((s) => s.drafts[s.activeEditor]?.card.faces[0].name === name);
const ready = () =>
  page.waitForFunction(
    () => {
      const canvases = [...document.querySelectorAll('.workspace-editor canvas[data-preview-face]')];
      return (
        canvases.length && canvases.every((c) => c.dataset.input === c.dataset.rendered && c.dataset.mode)
      );
    },
    undefined,
    { timeout: 90000 },
  );
const input = () => page.getByRole('textbox', { name: 'Card name', exact: true });
const prompt = () => page.getByRole('textbox', { name: 'Message Kindred' });
const button = (name) => page.getByRole('button', { name, exact: true });
const directory = async () => {
  if (await button('Close chat').count()) await button('Close chat').click();
  await button('Chats').click();
  await button('New Chat').waitFor();
};
const newChat = async () => {
  const previous = (await get()).activeChat;
  await directory();
  await button('New Chat').click();
  await prompt().waitFor();
  return (await waitState(s => s.activeChat !== previous)).activeChat;
};
const selectChat = async id => {
  await directory();
  await page.locator(`[data-chat-id="${id}"]`).click();
  await prompt().waitFor();
};

try {
  const context = await (await page.request.get(base + '/api/editor/context')).json();
  assert.equal(
    context.collectionId,
    createHash('sha256').update(process.env.KP_COLLECTION_PATH).digest('hex'),
  );
  let state = await get();
  const cid = state.editors[0];
  assert(cid, 'Run workspace acceptance first');
  await op({ type: 'editor.open', cid });
  await page.goto(base + '/search?q=set:gld', { waitUntil: 'domcontentloaded' });
  await button('Show editors').click();
  await ready();
  // Sustained typing exceeding one wire batch must drain without losing commands.
  const batches = [];
  await page.route('**/api/workspace', async (route) => {
    if (route.request().method() === 'POST') {
      const c = route.request().postDataJSON();
      if (c.type === 'draft.apply') batches.push(c.commands.length);
    }
    await route.continue();
  });
  await input().fill('Burst ');
  await input().pressSequentially('a'.repeat(210), { delay: 1 });
  await settledName('Burst ' + 'a'.repeat(210));
  assert(batches.length && batches.every((n) => n <= 200), JSON.stringify(batches));
  await page.unroute('**/api/workspace');
  // A foreign writer wins its own version; the browser keeps its local draft for comparison.
  let collided = false;
  await page.route('**/api/workspace', async (route) => {
    const c = route.request().method() === 'POST' && route.request().postDataJSON();
    if (!collided && c.type === 'draft.apply') {
      collided = true;
      const remote = await get();
      await op({
        type: 'draft.apply',
        cid,
        expectedRevision: remote.drafts[cid].revision,
        commands: [{ type: 'set', patch: { property: 'name', value: 'Other window version' } }],
      });
    }
    await route.continue();
  });
  await input().fill('My local version');
  await button('Compare workspace drafts').waitFor();
  assert.equal(await input().inputValue(), 'My local version');
  assert.equal((await get()).drafts[cid].card.faces[0].name, 'Other window version');
  await page.unroute('**/api/workspace');
  await button('Compare workspace drafts').click();
  let release, captured;
  const capturedPromise = new Promise((r) => (captured = r)),
    gate = new Promise((r) => (release = r));
  await page.route('**/api/workspace', async (route) => {
    const c = route.request().method() === 'POST' && route.request().postDataJSON();
    if (c.type === 'draft.apply' && c.commands[0].type === 'replace') {
      captured();
      await gate;
    }
    await route.continue();
  });
  await button('Keep my local drafts').click();
  await capturedPromise;
  await button('Close Compare workspace drafts').click();
  await input().fill('Typed during resolution');
  release();
  await settledName('Typed during resolution');
  assert.equal(await input().inputValue(), 'Typed during resolution');
  await page.unroute('**/api/workspace');
  // Hard reload before prompt debounce; then an unaccepted send with newer typing and tab switching.
  const chatId = await newChat();
  await sendChatMessage({ chatId, requestId: crypto.randomUUID(), prompt: 'Initial question', useDrafts: false },
    async () => ({ blocks: [{ type: 'text', text: 'Ready.' }], actions: [] }));
  await prompt().fill('Recovered before debounce');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await prompt().waitFor();
  assert.equal(await prompt().inputValue(), 'Recovered before debounce');
  let failRelease, failCaptured;
  const failing = new Promise((r) => (failRelease = r)),
    requested = new Promise((r) => (failCaptured = r));
  await page.route('**/api/workspace/chat', async (route) => {
    failCaptured();
    await failing;
    await route.fulfill({ status: 503, json: { error: 'Simulated pre-acceptance failure' } });
  });
  await prompt().fill('Keep this unsent request');
  await button('Send message').click();
  await requested;
  await newChat();
  await selectChat(chatId);
  await prompt().fill('A newer thought');
  failRelease();
  await button('Append unsent message').waitFor();
  await newChat();
  await selectChat(chatId);
  await button('Append unsent message').waitFor();
  assert.equal(await prompt().inputValue(), 'A newer thought');
  await button('Append unsent message').click();
  assert((await prompt().inputValue()).includes('Keep this unsent request'));
  await page.unroute('**/api/workspace/chat');
  // Real core AI create, draft display, explicit Save, soft-delete and restore.
  const lifecycle = { createdId: '' };
  await page.route('**/api/workspace/chat', async (route) => {
    const request = route.request().postDataJSON();
    const next = await sendChatMessage(request, async () => {
      if (request.prompt === 'Create a new card') {
        const template = structuredClone((await get()).drafts[cid].baseline);
        delete template.cid;
        template.faces[0].name = 'Chat-born Herald';
        return {
          blocks: [{ type: 'text', text: 'A new card to review.' }],
          actions: [{ type: 'create', card: template, reason: 'New companion.' }],
        };
      }
      if (request.prompt === 'Show the draft')
        return { blocks: [{ type: 'card_preview', cid: lifecycle.createdId }], actions: [] };
      return {
        blocks: [{ type: 'text', text: 'Remove this card.' }],
        actions: [{ type: 'delete', cid: lifecycle.createdId, reason: 'No longer needed.' }],
      };
    });
    await route.fulfill({ json: next });
  });
  await prompt().fill('Create a new card');
  await button('Send message').click();
  await button('Apply to draft').click();
  await page.getByText('Applied · unsaved', { exact: true }).waitFor();
  state = await get();
  const createdId = state.chats.find((c) => c.id === chatId).cardIds[0];
  lifecycle.createdId = createdId;
  assert(state.drafts[createdId].isNew);
  await page.getByTitle('Created in this chat', { exact: true }).waitFor();
  await prompt().fill('Show the draft');
  await button('Send message').click();
  await button('Chat-born Herald · draft ↗').waitFor();
  await page.locator('.chat-card-reference canvas').waitFor();
  await button('Chat-born Herald · draft ↗').click();
  await page.waitForFunction(
    () => document.querySelector('input[aria-label="Card name"]')?.value === 'Chat-born Herald',
  );
  await ready();
  await button('Save').click();
  await waitState((s) => !s.drafts[createdId].isNew);
  await page.getByRole('link', { name: 'Chat-born Herald' }).first().click();
  await page.locator(`[data-editor-cid="${createdId}"]`).waitFor();
  const beforeSrc = await page.locator(`.index-row img[src*="${createdId}"]`).getAttribute('src');
  await input().fill('Chat-born Herald Revised');
  await settledName('Chat-born Herald Revised');
  await button('Save').click();
  await page.waitForFunction(
    ({ old, cid }) => {
      const current = document.querySelector(`.index-row img[src*="${cid}"]`)?.getAttribute('src');
      return current && current !== old;
    },
    { old: beforeSrc, cid: createdId },
  );
  await selectChat(chatId);
  await prompt().fill('Delete the new card');
  await button('Send message').click();
  await button('Apply to draft').click();
  await page.getByText('Pending deletion', { exact: true }).waitFor();
  assert.deepEqual((await get()).chats.find((c) => c.id === chatId).cardIds, []);
  await button('Close chat').click();
  await button('Show editors').click();
  // Generic editor Undo also restores the originating chat's membership.
  await button('Undo').first().click();
  await waitState((s) => s.chats.find((c) => c.id === chatId).cardIds.includes(createdId));
  await button('Redo').first().click();
  await selectChat(chatId);
  await page.getByText('Pending deletion', { exact: true }).waitFor();
  await button('Save card').last().click();
  await page.getByText('Deleted by this chat', { exact: true }).waitFor();
  await button('Restore').click();
  await button('Close chat').click();
  await button('Show editors').click();
  await waitState((s) => !s.drafts[createdId].card.tags.deleted);
  assert.equal((await get()).drafts[createdId].card.tags.deleted, undefined);
  const restored = (await get()).drafts[createdId].revision;
  await button('Save').click();
  await waitState(s => s.drafts[createdId].revision > restored);
  await page.screenshot({ path: output + '/creation-restored.png', fullPage: true });
  // Cleanup only the newly created fixture card: preserve soft-delete semantics.
  state = await get();
  state = await op({
    type: 'draft.apply',
    cid: createdId,
    expectedRevision: state.drafts[createdId].revision,
    commands: [
      {
        type: 'set',
        patch: { property: 'tags', value: { ...state.drafts[createdId].card.tags, deleted: true } },
      },
    ],
  });
  await op({ type: 'draft.save', cid: createdId, expectedRevision: state.drafts[createdId].revision });
  assert.deepEqual(errors, []);
  await writeFile(
    output + '/resilience.json',
    JSON.stringify(
      {
        batches,
        raceRecovery: true,
        promptRecovery: true,
        creationLifecycle: true,
        savedImagesRefresh: true,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    'PASS sustained typing, concurrent draft recovery, prompt failure recovery, create/preview/save/delete/undo/restore and saved image refresh',
  );
} catch (e) {
  await page.screenshot({ path: output + '/resilience-failure.png', fullPage: true });
  throw e;
} finally {
  await browser.close();
}
