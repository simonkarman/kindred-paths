import assert from 'node:assert/strict';
import { beforeEach, afterEach, test } from 'node:test';
import { cardVersions } from '../git';
import { collectionStatus, publishChanges } from '../publish';
import { writeFile, mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Card, cloneDraft, isDraftDirty, type SerializedCard, type Workspace } from '@kindred-paths/shared';
import { applyWorkspaceCommand as op, getWorkspace, getRecentChanges } from '../operations';
import { askAboutCard, listThreads, readThread, recordChoice } from '../../ai/card-threads';
import { chatTitle } from '../../ai/chat-title';
import { sendChatMessage } from '../chat';
import { workspacePath, workspaceTransaction } from '../store';
import { readVersionedCard, saveCard } from '../../collection/mutations';
let dir: string, cards: SerializedCard[];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kp-workspace-test-'));
  process.env.KP_COLLECTION_PATH = join(dir, 'collection');
  process.env.KP_CACHE_DIR = join(dir, 'cache');
  process.env.KP_WORKSPACE_DIR = join(dir, 'workspace');
  await mkdir(join(dir, 'collection', 'cards'), { recursive: true });
  cards = ['First Sentinel', 'Second Sentinel', 'Research Sentinel'].map((name) => {
    const card = Card.new('normal').toJson();
    card.faces[0].name = name;
    return card;
  });
  for (const card of cards) await saveCard({ card, expectedVersion: null });
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
const createChat = async (ids = [cards[0].cid]) => {
  const s = await op({ type: 'chat.create' });
  const id = s.activeChat!;
  await op({ type: 'chat.scope', chatId: id, cardIds: ids, expectedScopeRevision: 0 });
  return id;
};
const request = (chatId: string, prompt = 'Rename this card') => ({
  chatId,
  requestId: randomUUID(),
  prompt,
  useDrafts: false,
});
const rename = (cid = cards[0].cid, name = 'Short Sentinel') => ({
  blocks: [],
  actions: [{ type: 'edit', cid, patches: [{ property: 'name', value: name }], reason: 'Shorter name' }],
});
const action = (s: Workspace, id: string) => s.chats.find((c) => c.id === id)!.actions.at(-1)!;

test('chats/prompts/scopes and one shared draft persist on the backend, saves remain explicit', async () => {
  const id = await createChat();
  await op({ type: 'chat.prompt', chatId: id, prompt: 'Unfinished thought' });
  let s = await op({ type: 'editor.open', cid: cards[0].cid });
  s = await op({
    type: 'draft.apply',
    cid: cards[0].cid,
    expectedRevision: s.drafts[cards[0].cid].revision,
    commands: [{ type: 'set', patch: { property: 'name', value: 'Unsaved Name' } }],
  });
  assert.equal((await readVersionedCard(cards[0].cid))!.card.faces[0].name, 'First Sentinel');
  const disk = JSON.parse(await readFile(workspacePath(), 'utf8'));
  assert.equal(disk.chats[0].prompt, 'Unfinished thought');
  assert.equal(disk.drafts[cards[0].cid].card.faces[0].name, 'Unsaved Name');
  assert.equal(Object.keys((await getWorkspace()).drafts).length, 1);
  s = await op({ type: 'draft.save', cid: cards[0].cid, expectedRevision: s.drafts[cards[0].cid].revision });
  assert(!isDraftDirty(s.drafts[cards[0].cid]));
  assert.equal((await readVersionedCard(cards[0].cid))!.card.faces[0].name, 'Unsaved Name');
});
test('AI cannot edit research cards, and search context never expands scope', async () => {
  const id = await createChat();
  const s = await sendChatMessage({ ...request(id), query: 'type:creature' }, async (input) => {
    const p = JSON.parse(input.prompt);
    assert.equal(p.currentSearch, 'type:creature');
    assert.equal(p.mainCards.length, 1);
    return rename(cards[2].cid);
  });
  assert.equal(s.chats[0].actions.length, 0);
  assert.match(s.chats[0].messages[0].error!, /outside/);
  assert.equal((await readVersionedCard(cards[2].cid))!.card.faces[0].name, cards[2].faces[0].name);
});
test('proposal details and rejected/applied statuses are included in later model context', async () => {
  const id = await createChat();
  let s = await sendChatMessage(request(id), async () => rename());
  await op({ type: 'proposal.reject', chatId: id, actionId: action(s, id).id });
  s = await sendChatMessage(request(id, 'Make that proposed name shorter'), async (input) => {
    const history = JSON.parse(input.prompt).priorActions;
    assert.equal(history[0].after.faces[0].name, 'Short Sentinel');
    assert.equal(history[0].status, 'rejected');
    return { blocks: [{ type: 'text', text: 'How about Short?' }], actions: [] };
  });
  assert.equal(s.chats[0].messages.at(-1)?.role, 'assistant');
});
test('dirty drafts require explicit current-draft context; changes during generation/review are guarded', async () => {
  const id = await createChat();
  let s = await getWorkspace();
  await op({
    type: 'draft.apply',
    cid: cards[0].cid,
    expectedRevision: s.drafts[cards[0].cid].revision,
    commands: [{ type: 'set', patch: { property: 'name', value: 'Manual Name' } }],
  });
  s = await sendChatMessage(request(id), async () => rename());
  assert.equal(action(s, id).status, 'conflict');
  await assert.rejects(op({ type: 'proposal.apply', chatId: id, actionId: action(s, id).id }), /Unsaved/);
  s = await sendChatMessage({ ...request(id), useDrafts: true }, async (input) => {
    assert.equal(JSON.parse(input.prompt).mainCards[0].card.faces[0].name, 'Manual Name');
    return rename();
  });
  const proposal = action(s, id);
  assert.equal(proposal.status, 'proposed');
  await op({
    type: 'draft.apply',
    cid: cards[0].cid,
    expectedRevision: s.drafts[cards[0].cid].revision,
    commands: [{ type: 'set', patch: { property: 'name', value: 'Newest Name' } }],
  });
  s = await op({ type: 'proposal.apply', chatId: id, actionId: proposal.id });
  assert.equal(action(s, id).status, 'conflict');
  assert.equal(s.drafts[cards[0].cid].card.faces[0].name, 'Newest Name');
});
test('scope removal during generation invalidates a captured proposal', async () => {
  const id = await createChat();
  const s = await sendChatMessage(request(id), async () => {
    const current = await getWorkspace();
    await op({
      type: 'chat.scope',
      chatId: id,
      expectedScopeRevision: current.chats[0].scopeRevision,
      cardIds: [],
    });
    return rename();
  });
  assert.equal(action(s, id).status, 'conflict');
  assert.equal(s.chats[0].cardIds.length, 0);
});
test('externally deleted cards cannot be attached, proposed for editing, or accepted through cached drafts', async () => {
  const id = await createChat();
  let s = await sendChatMessage(request(id), async () => rename());
  const proposed = action(s, id);
  const saved = (await readVersionedCard(cards[0].cid))!;
  await saveCard({
    card: { ...saved.card, tags: { ...saved.card.tags, deleted: true } },
    expectedVersion: saved.version,
  });
  s = await op({ type: 'proposal.apply', chatId: id, actionId: proposed.id });
  assert.equal(action(s, id).status, 'conflict');
  await assert.rejects(
    op({
      type: 'chat.scope',
      chatId: id,
      expectedScopeRevision: s.chats[0].scopeRevision,
      cardIds: [cards[0].cid],
    }),
    /Restore/,
  );
  s = await sendChatMessage(request(id), async () => rename());
  assert.match(s.chats[0].messages.at(-1)?.error ?? '', /outside/);
});
test('create, explicit save, soft-delete and restore retain origin and never remove card files', async () => {
  const id = await createChat([]);
  const { cid: ignored, ...newCard } = cards[1];
  void ignored;
  let s = await sendChatMessage(request(id, 'Create a companion'), async () => ({
    blocks: [],
    actions: [{ type: 'create', card: newCard, reason: 'Companion' }],
  }));
  const creation = action(s, id);
  assert.notEqual(creation.cid, cards[1].cid);
  assert.equal(await readVersionedCard(creation.cid), undefined);
  s = await op({ type: 'proposal.apply', chatId: id, actionId: creation.id });
  assert(s.chats[0].cardIds.includes(creation.cid));
  assert.equal(s.origins[creation.cid], id);
  // A current unsaved creation is the only source available; it needs no needless conflict pause.
  s = await sendChatMessage(request(id), async () => rename(creation.cid));
  assert.equal(action(s, id).status, 'proposed');
  s = await op({ type: 'draft.save', cid: creation.cid, expectedRevision: s.drafts[creation.cid].revision });
  assert.equal(s.origins[creation.cid], id);
  s = await sendChatMessage(request(id, 'Remove it'), async () => ({
    blocks: [],
    actions: [{ type: 'delete', cid: creation.cid, reason: 'No longer needed' }],
  }));
  const removal = action(s, id);
  s = await op({ type: 'proposal.apply', chatId: id, actionId: removal.id });
  assert(!s.chats[0].cardIds.includes(creation.cid));
  assert.equal((await readVersionedCard(creation.cid))?.card.tags?.deleted, undefined);
  await op({ type: 'draft.save', cid: creation.cid, expectedRevision: s.drafts[creation.cid].revision });
  assert.equal((await readVersionedCard(creation.cid))?.card.tags?.deleted, true);
  s = await op({ type: 'action.undo', chatId: id, actionId: removal.id });
  assert(s.chats[0].cardIds.includes(creation.cid));
  assert.equal(s.drafts[creation.cid].card.tags?.deleted, undefined);
  assert.equal(
    (await readVersionedCard(creation.cid))?.card.tags?.deleted,
    true,
    'Restore remains a draft until Save',
  );
});
test('concurrent chats run independently, duplicate request IDs do not resend, and interrupted requests recover', async () => {
  const first = await createChat([cards[0].cid]),
    second = await createChat([cards[1].cid]);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const input = request(first);
  const one = sendChatMessage(input, async () => {
    started();
    await held;
    return rename();
  });
  await ready;
  let s = await sendChatMessage(request(second), async () => rename(cards[1].cid));
  assert(s.chats.find((c) => c.id === first)!.busy);
  assert(!s.chats.find((c) => c.id === second)!.busy);
  let calls = 0;
  await sendChatMessage(input, async () => {
    calls += 1;
    return rename();
  });
  assert.equal(calls, 0);
  release();
  await one;
  await workspaceTransaction((state) => {
    const chat = state.chats[0];
    chat.busy = { requestId: input.requestId, pid: process.pid, started: Date.now() - 190000 };
  });
  s = await getWorkspace();
  assert(!s.chats[0].busy);
  assert.equal(s.chats[0].messages.find((m) => m.id === input.requestId)?.status, 'failed');
});
test('discard and Git revert cannot bypass revision checks; discarded revisions never reset', async () => {
  let s = await op({ type: 'editor.open', cid: cards[0].cid });
  const old = s.drafts[cards[0].cid].revision;
  s = await op({
    type: 'draft.apply',
    cid: cards[0].cid,
    expectedRevision: old,
    commands: [{ type: 'set', patch: { property: 'name', value: 'Manual' } }],
  });
  await assert.rejects(
    op({ type: 'editor.close', cid: cards[0].cid, expectedRevision: old, discard: true }),
    /changed/,
  );
  s = await op({
    type: 'editor.close',
    cid: cards[0].cid,
    expectedRevision: s.drafts[cards[0].cid].revision,
    discard: true,
  });
  assert(s.drafts[cards[0].cid].revision > old);
  await assert.rejects(
    op({ type: 'draft.apply', cid: cards[0].cid, expectedRevision: old, commands: [{ type: 'undo' }] }),
    /changed/,
  );
  const git = (...args: string[]) =>
    promisify(execFile)('git', ['-C', process.env.KP_COLLECTION_PATH!, ...args]);
  await git('init', '-q');
  await git('add', 'cards');
  await git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.test',
    'commit',
    '-qm',
    'Fixture baseline',
    '--no-gpg-sign',
  );
  assert.deepEqual((await getRecentChanges()).changes, []);
  const saved = (await readVersionedCard(cards[0].cid))!;
  await saveCard({ card: { ...saved.card, rarity: 'rare' }, expectedVersion: saved.version });
  const recent = await getRecentChanges();
  assert.equal(recent.changes.length, 1, JSON.stringify(recent));
  await assert.rejects(
    op({ type: 'git.revert', cid: cards[0].cid, expectedHead: recent.head! }),
    /draft was opened/,
  );
  s = await op({
    type: 'git.revert',
    cid: cards[0].cid,
    expectedHead: recent.head!,
    expectedRevision: s.drafts[cards[0].cid].revision,
  });
  assert.equal(s.drafts[cards[0].cid].card.rarity, 'common');
  assert.equal((await readVersionedCard(cards[0].cid))?.card.rarity, 'rare');
  const second = (await readVersionedCard(cards[1].cid))!;
  second.card.faces[0].name = 'Lumière Sentinel';
  await saveCard({ card: second.card, expectedVersion: second.version });
  await git('add', 'cards');
  const created = Card.new('normal').toJson();
  created.faces[0].name = 'Untracked Sentinel';
  await saveCard({ card: created, expectedVersion: null });
  const changes = (await getRecentChanges()).changes;
  assert.equal(changes.length, 3);
  assert.equal(changes.find(c => c.cid === created.cid)?.status, 'created');
  assert.equal(changes.find(c => c.cid === cards[1].cid)?.status, 'modified');
});
test('cloning gets a fresh identity and closing a chat preserves its conversation', async () => {
  const id = await createChat();
  let s = await op({ type: 'editor.open', cid: cards[0].cid, clone: true });
  assert.notEqual(s.activeEditor, cards[0].cid);
  assert.equal(cloneDraft({ ...cards[0], tags: { public: true } }).card.tags?.public, undefined);
  assert(s.drafts[s.activeEditor!].isNew);
  await sendChatMessage(request(id), async () => ({
    blocks: [{ type: 'card_link', cid: cards[2].cid }],
    actions: [],
  }));
  await op({ type: 'chat.close', chatId: id });
  s = await op({ type: 'chat.reopen', chatId: id });
  assert.equal(s.chats[0].messages.length, 2);
  assert.equal(s.activeChat, id);
});

test('editor undo/redo/revert restores deletion membership and action status', async () => {
  const id = await createChat();
  let s = await sendChatMessage(request(id, 'Delete it'), async () => ({
    blocks: [],
    actions: [{ type: 'delete', cid: cards[0].cid, reason: 'Remove' }],
  }));
  const removal = action(s, id);
  s = await op({ type: 'proposal.apply', chatId: id, actionId: removal.id });
  s = await op({
    type: 'draft.apply',
    cid: cards[0].cid,
    expectedRevision: s.drafts[cards[0].cid].revision,
    commands: [{ type: 'undo' }],
  });
  assert(s.chats[0].cardIds.includes(cards[0].cid));
  assert.equal(action(s, id).status, 'undone');
  assert(!isDraftDirty(s.drafts[cards[0].cid]));
  s = await op({
    type: 'draft.apply',
    cid: cards[0].cid,
    expectedRevision: s.drafts[cards[0].cid].revision,
    commands: [{ type: 'redo' }],
  });
  assert(!s.chats[0].cardIds.includes(cards[0].cid));
  assert.equal(action(s, id).status, 'applied');
  s = await op({
    type: 'draft.apply',
    cid: cards[0].cid,
    expectedRevision: s.drafts[cards[0].cid].revision,
    commands: [{ type: 'revertAll' }],
  });
  assert(s.chats[0].cardIds.includes(cards[0].cid));
  assert.equal(action(s, id).status, 'undone');
  s = await op({
    type: 'chat.scope',
    chatId: id,
    expectedScopeRevision: s.chats[0].scopeRevision,
    cardIds: [],
  });
  s = await op({
    type: 'draft.apply',
    cid: cards[0].cid,
    expectedRevision: s.drafts[cards[0].cid].revision,
    commands: [{ type: 'set', patch: { property: 'name', value: 'Later manual edit' } }],
  });
  assert.deepEqual(s.chats[0].cardIds, [], 'Historical deletion undo must not undo an explicit scope choice');
});

test('client snapshots reject old polling results and never rebase pending edits over another writer', async () => {
  const { mergeWorkspaceSnapshot, updateDraft, savedDraft } = await import('@kindred-paths/shared');
  const base = await op({ type: 'editor.open', cid: cards[0].cid }),
    cid = cards[0].cid;
  const commands = [{ type: 'set' as const, patch: { property: 'name' as const, value: 'Local text' } }];
  const local = structuredClone(base);
  local.drafts[cid] = updateDraft(local.drafts[cid], commands[0]);
  const pending = { [cid]: { expectedRevision: base.drafts[cid].revision, commands } };
  const remote = structuredClone(base);
  remote.revision += 1;
  remote.drafts[cid] = updateDraft(remote.drafts[cid], {
    type: 'set',
    patch: { property: 'name', value: 'Remote text' },
  });
  const merged = mergeWorkspaceSnapshot(local, remote, pending);
  assert(merged.conflict);
  assert.equal(merged.state.drafts[cid].card.faces[0].name, 'Local text');
  const outdated = mergeWorkspaceSnapshot(remote, base, {});
  assert.equal(outdated.state.drafts[cid].card.faces[0].name, 'Remote text');
  const ownSaved = structuredClone(base);
  ownSaved.revision += 1;
  ownSaved.drafts[cid] = savedDraft(base.drafts[cid], base.drafts[cid].card, 'next-disk-version');
  const acknowledged = mergeWorkspaceSnapshot(local, ownSaved, pending, {
    cid,
    expectedRevision: base.drafts[cid].revision,
  });
  assert(!acknowledged.conflict);
  assert.equal(acknowledged.state.drafts[cid].card.faces[0].name, 'Local text');
  assert.equal(acknowledged.state.drafts[cid].version, 'next-disk-version');
  assert.equal(acknowledged.pending[cid].expectedRevision, ownSaved.drafts[cid].revision);
});

test('model choice belongs to the chat, persists and is captured for each request', async () => {
  const first = await createChat(), second = await createChat();
  const model = 'claude-haiku-5-5';
  await op({ type: 'chat.model', chatId: first, model });
  await op({ type: 'chat.close', chatId: first });
  const state = await op({ type: 'chat.reopen', chatId: first });
  assert.equal(state.chats.find(c => c.id === first)?.model, model);
  assert.equal(state.chats.find(c => c.id === second)?.model, undefined);
  const next = await sendChatMessage(request(first), async input => {
    assert.equal(input.model, model);
    return rename();
  });
  assert.equal(next.chats.find(c => c.id === first)?.messages[0].context?.model, model);
  await assert.rejects(op({ type: 'chat.model', chatId: first, model: 'not a model' }));
  const reset = await op({ type: 'chat.model', chatId: first, model: null });
  const chat = reset.chats.find(c => c.id === first)!;
  assert.equal(chat.model, undefined);
  assert.equal(chat.messages[0].context?.model, model);
});

test('a late send preserves the next message and uses the model selected when Enter was pressed', async () => {
  const id = await createChat();
  await op({ type: 'chat.model', chatId: id, model: 'claude-haiku-4-5' });
  await op({ type: 'chat.prompt', chatId: id, prompt: 'A new follow-up' });
  const result = await sendChatMessage({
    ...request(id), model: 'claude-sonnet-4-6', previousPrompt: 'Rename',
  }, async input => {
    assert.equal(input.model, 'claude-sonnet-4-6');
    return rename();
  });
  const chat = result.chats.find(c => c.id === id)!;
  assert.equal(chat.prompt, 'A new follow-up');
  assert.equal(chat.model, 'claude-haiku-4-5');
  assert.equal(chat.messages[0].context?.model, 'claude-sonnet-4-6');
});

test('card setup seeds each face without saving and respects layout rules', async () => {
  const state = await op({ type: 'editor.open', setup: { layout: 'transform', faces: [
    { name: 'Shield', preset: 'Equipment' }, { name: 'Warden', preset: 'Human' },
  ] } });
  const draft = state.drafts[state.activeEditor!];
  assert.deepEqual(draft.card.faces[0].subtypes, ['equipment']);
  assert.equal(draft.card.faces[0].pt, undefined);
  assert.deepEqual(draft.card.faces[1].subtypes, ['human']);
  assert.deepEqual(draft.card.faces[1].pt, { power: 2, toughness: 2 });
  assert.equal(draft.card.faces[1].manaCost, undefined);
  assert.ok(draft.isNew);
  assert.ok(!(await readVersionedCard(draft.card.cid)));
  await assert.rejects(() => op({ type: 'editor.open', setup: { layout: 'adventure', faces: [
    { name: '', preset: 'Creature' }, { name: '', preset: 'Equipment' },
  ] } }), /Invalid type/);
});

test('chat creation captures selection atomically and names the first exchange only', async () => {
  const state = await op({ type: 'chat.create', cardIds: [cards[0].cid, cards[1].cid] });
  const chat = state.chats[0];
  assert.equal(chat.title, 'New Chat');
  assert.equal(chat.cardIds.length, 2);
  const answer = async () => ({ blocks: [{ type: 'text', text: 'OK' }], actions: [] });
  const first = await sendChatMessage(request(chat.id, 'Compare two sentinels'), answer);
  assert.equal(first.chats[0].title, 'Compare two sentinels');
  const second = await sendChatMessage(request(chat.id, 'Follow up'), answer);
  assert.equal(second.chats[0].title, first.chats[0].title);
  const other = await createChat();
  const renamed = await sendChatMessage(request(other), async () => {
    await op({ type: 'chat.title', chatId: other, title: 'My title' });
    return answer();
  });
  assert.equal(renamed.chats.at(-1)?.title, 'My title');
  await assert.rejects(() => op({ type: 'chat.create', cardIds: ['missing1'] }), /not found/);
  assert.equal((await getWorkspace()).chats.length, 2);
});

test('card conversations persist separately, reject stale replies and preserve a chosen option', async () => {
  const id = randomUUID();
  const ask = (length: number, card = cards[0]) => askAboutCard({
    card, prompt: 'A new name', revision: 1, mode: 'options', face: 0, thread: { id, length },
  }, async () => ({ message: 'Consider this.', options: [
    { label: 'Dawn Guard', reason: 'Short', patches: [{ property: 'name', value: 'Dawn Guard' }] },
  ] }));
  await ask(0);
  await recordChoice({ id, index: 0, chosen: 0 });
  await assert.rejects(() => ask(0), /Conversation changed/);
  await assert.rejects(() => ask(1, cards[1]), /Conversation changed/);
  await ask(1);
  const thread = await readThread(id);
  assert.equal(thread.turns.length, 2);
  assert.equal(thread.turns[0].chosen, 0);
  assert.equal((await listThreads())[0].title, 'A new name');
  assert.equal((await getWorkspace()).chats.length, 0);
  assert.equal((await readVersionedCard(cards[0].cid))?.card.faces[0].name, 'First Sentinel');
});

test('publish selected files literally, preserve other staged changes and retry a failed push', async () => {
  const root = join(dir, 'collection'),
    remote = join(dir, 'remote.git');
  const git = async (...args: string[]) =>
    (await promisify(execFile)('git', ['-C', root, ...args])).stdout.trim();
  await git('init', '-b', 'main');
  await git('config', 'user.name', 'Kindred Test');
  await git('config', 'user.email', 'test@example.org');
  await git('config', 'commit.gpgsign', 'false');
  await git('add', 'cards');
  await git('commit', '-m', 'Initial');
  await git('init', '--bare', remote);
  await git('remote', 'add', 'origin', remote);
  await git('push', '-u', 'origin', 'main');
  const path = 'notes [1].md';
  await writeFile(join(root, path), 'one');
  await writeFile(join(root, 'other.md'), 'other');
  await git('add', 'other.md');
  const request = { token: (await collectionStatus()).token, paths: [path], message: 'One' };
  await writeFile(join(root, path), 'edited');
  await assert.rejects(publishChanges(request), /changed/);
  request.token = (await collectionStatus()).token;
  await assert.rejects(publishChanges({ ...request, paths: ['../private'] }), /whole changed/);
  assert.match((await publishChanges(request)).notice, /Pushed/);
  assert.equal(await git('show', 'origin/main:' + path), 'edited');
  assert.equal(await git('diff', '--cached', '--name-only'), 'other.md');
  await git('remote', 'set-url', '--push', 'origin', join(dir, 'missing.git'));
  const { notice } = await publishChanges({
    ...request,
    token: (await collectionStatus()).token,
    paths: ['other.md'],
  });
  assert.match(notice, /local/);
  assert.equal((await collectionStatus()).ahead, 1);
  await git('remote', 'set-url', '--push', 'origin', remote);
  await publishChanges({ token: (await collectionStatus()).token, paths: [], message: '' });
  assert.equal(await git('rev-parse', 'origin/main'), await git('rev-parse', 'HEAD'));
  const card = (await git('ls-files', 'cards')).split('\n')[0];
  const renamed = card.replace('cards/', 'cards/renamed-');
  await git('mv', card, renamed);
  const rename = { ...request, token: (await collectionStatus()).token, paths: [card] };
  await assert.rejects(publishChanges(rename), /both paths/);
  await publishChanges({ ...rename, paths: [card, renamed] });
  assert.equal((await collectionStatus()).files.length, 0);
});

test('review complete redesigns and patches independently, preserving the existing save boundary', async () => {
  const [a, b] = cards;
  const id = await createChat([a.cid, b.cid]);
  const after = structuredClone(a);
  after.faces[0].name = 'Dawn Watcher';
  after.rarity = a.rarity === 'rare' ? 'common' : 'rare';
  const s = await sendChatMessage(request(id), async () => ({
    blocks: [], actions: [{ type: 'edit', cid: a.cid, card: after, reason: 'Redesign' }, ...rename(b.cid).actions],
  }));
  assert.deepEqual(s.chats[0].actions.map(a => a.status), ['proposed', 'proposed']);
  const [first, second] = s.chats[0].actions;
  assert.equal(s.drafts[a.cid].card.faces[0].name, a.faces[0].name);
  await op({ type: 'proposal.apply', chatId: id, actionId: first.id });
  const result = await op({ type: 'proposal.reject', chatId: id, actionId: second.id });
  assert.equal(result.drafts[a.cid].card.faces[0].name, 'Dawn Watcher');
  assert.equal(result.drafts[b.cid].card.faces[0].name, b.faces[0].name);
  assert.equal((await readVersionedCard(a.cid))!.card.faces[0].name, a.faces[0].name);
});

test('correct invalid collection proposals as one response without leaking partial actions or swapping targets', async () => {
  const [a, b] = cards;
  const id = await createChat([a.cid, b.cid]);
  let attempts = 0;
  const state = await sendChatMessage(request(id), async ({ prompt }) => {
    attempts += 1;
    if (attempts === 1) return {
      blocks: [], actions: [...rename(a.cid).actions, { type: 'edit', cid: b.cid, card: a, reason: 'Bad ID' }],
    };
    const { correction } = JSON.parse(prompt);
    assert.match(correction.rejected, /Bad ID/);
    assert.match(correction.problem, /original card ID/);
    return rename(b.cid, 'Corrected');
  });
  assert.equal(attempts, 2);
  assert.equal(state.chats[0].actions.length, 1);
  assert.equal(action(state, id).cid, b.cid);
  assert.equal(action(state, id).after.faces[0].name, 'Corrected');
  assert.equal(JSON.stringify(state).includes('Bad ID'), false);
});

test('saved chat references bridge both chat types without disclosing unsent text or drafts', async () => {
  const { savedConversations, referencedChats } = await import('../../ai/archive');
  const chatId = await createChat();
  await sendChatMessage(request(chatId, 'Review the lighthouse'), async () => ({
    blocks: [{ type: 'text', text: 'Consider vigilance' }], actions: [],
  }));
  await op({ type: 'chat.prompt', chatId, prompt: 'private composer' });
  await createChat();
  const id = randomUUID();
  await askAboutCard({
    card: cards[0], prompt: 'Discuss chat:' + chatId, revision: 1, mode: 'change', face: 0, thread: { id, length: 0 },
  }, async input => {
    assert.match(input.prompt, /Consider vigilance/);
    assert.doesNotMatch(input.prompt, /private composer/);
    return { message: 'Keep vigilance', options: [] };
  });
  const page = { query: '', offset: 0, limit: 1 };
  const chats = await savedConversations(page);
  assert.equal(chats.total, 2);
  assert.equal(chats.nextOffset, 1);
  assert.equal((await savedConversations({ ...page, query: 'lighthouse' })).total, 1);
  const thread = await savedConversations({ ...page, id: 'chat:' + id, offset: 1 });
  assert.match(JSON.stringify(thread), /Keep vigilance/);
  assert.doesNotMatch(JSON.stringify(thread), /private composer|baseline|before/);
  assert.equal(await referencedChats('No references'), undefined);
  await assert.rejects(referencedChats('chat:' + randomUUID()), /Could not find/);
});

test('short questions and multi-card chats get a first-message title without a model call', async t => {
  const prior = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test';
  t.after(() => {
    if (prior === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prior;
  });
  const api = t.mock.method(globalThis, 'fetch', async () => Response.json({
    content: [{ type: 'text', text: 'I cannot determine the title' }],
  }));
  assert.equal(await chatTitle('  Are these balanced? ', true, undefined, 3), 'Are these balanced');
  assert.equal(await chatTitle('Compare these three?', true), 'Compare these three');
  const prompt = 'Which of these cards would work best together in our draft?';
  assert.equal(await chatTitle(prompt, true, undefined, 3), 'Which of these cards would work best together');
  assert.equal(api.mock.callCount(), 0);
  assert.equal(await chatTitle(prompt, true), 'Which of these cards would work best together');
});

test('card history includes Git and intermediate saves without crossing card IDs', async () => {
  const git = (...args: string[]) => promisify(execFile)('git', ['-C', join(dir, 'collection'), ...args]);
  await git('init');
  await git('add', 'cards');
  await git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-m', 'Initial cards');
  const { cid } = cards[0];
  const saved = (await readVersionedCard(cid))!;
  saved.card.faces[0].name = 'Second name';
  const updated = await saveCard({ card: saved.card, expectedVersion: saved.version });
  updated.card.faces[0].name = 'Current name';
  await saveCard({ card: updated.card, expectedVersion: updated.version });
  const result = await cardVersions(cid);
  assert.equal(result.gitAvailable, true);
  assert.deepEqual(result.versions.map(row => row.card.faces[0].name).sort(), ['First Sentinel', 'Second name']);
  assert.ok(result.versions.some(row => row.label.includes('Initial cards')));
  await assert.rejects(cardVersions('../cards'));
});
