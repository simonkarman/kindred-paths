import { randomUUID } from 'node:crypto';
import {
  Card,
  cardFromSetup,
  WorkspaceCommandSchema,
  createDraft,
  cloneDraft,
  updateDraft,
  savedDraft,
  rebaseDraft,
  isDraftDirty,
  canonical,
  changedProperties,
  type Workspace,
  type WorkspaceChat,
  type WorkspaceCommand,
  type DraftSession,
  type ChatAction,
  type SerializedCard,
} from '@kindred-paths/shared';
import { readVersionedCard, saveCard } from '../collection/mutations';
import { OperationError } from '../operations';
import { workspaceTransaction } from './store';
import { getRecentChanges } from './git';
export { getWorkspace } from './store';
export { getRecentChanges } from './git';

export function chatById(state: Workspace, id: string): WorkspaceChat {
  const chat = state.chats.find((c) => c.id === id);
  if (!chat) throw new OperationError('Chat not found', 404);
  return chat;
}
export function draftById(state: Workspace, cid: string, revision?: number): DraftSession {
  const draft = state.drafts[cid];
  if (!draft) throw new OperationError('Draft not found', 404);
  if (revision !== undefined && revision !== draft.revision)
    throw new OperationError(
      'This draft changed in another window. Your local edits are kept; compare the workspace draft before retrying.',
      409,
      'draft_conflict',
    );
  return draft;
}
export function contextEvent(chat: WorkspaceChat, text: string): void {
  chat.messages.push({
    id: randomUUID(),
    role: 'context',
    at: new Date().toISOString(),
    blocks: [{ type: 'text', text }],
  });
}
function editorVisible(state: Workspace, cid: string): void {
  if (!state.editors.includes(cid)) state.editors.push(cid);
  state.activeEditor = cid;
}
export async function ensureDraft(state: Workspace, cid: string): Promise<DraftSession> {
  const saved = await readVersionedCard(cid);
  const draft = state.drafts[cid];
  if (!draft) {
    if (!saved) throw new OperationError('Card not found', 404);
    state.drafts[cid] = createDraft(saved.card, saved.version);
  } else if (saved && !isDraftDirty(draft) && draft.version !== saved.version) {
    state.drafts[cid] = rebaseDraft(draft, saved.card, saved.version, false);
  }
  return state.drafts[cid];
}
async function selectedCards(state: Workspace, cardIds: string[]) {
  const ids = [...new Set(cardIds)];
  for (const cid of ids)
    if (
      (await ensureDraft(state, cid)).card.tags?.deleted ||
      (await readVersionedCard(cid))?.card.tags?.deleted
    )
      throw new OperationError('Restore deleted cards before attaching them');
  return ids;
}
function dropUnpersisted(state: Workspace, cid: string): void {
  delete state.drafts[cid];
  delete state.origins[cid];
  state.editors = state.editors.filter((id) => id !== cid);
  if (state.activeEditor === cid) state.activeEditor = state.editors.at(-1) ?? null;
  for (const chat of state.chats) {
    if (chat.cardIds.includes(cid)) {
      chat.cardIds = chat.cardIds.filter((id) => id !== cid);
      chat.scopeRevision += 1;
      contextEvent(chat, 'An unsaved creation was discarded. No card file was created.');
    }
    for (const action of chat.actions)
      if (action.cid === cid && action.status === 'applied') action.status = 'undone';
  }
}
function actionById(chat: WorkspaceChat, id: string): ChatAction {
  const action = chat.actions.find((a) => a.id === id);
  if (!action) throw new OperationError('Change not found', 404);
  return action;
}
export async function applyChatAction(
  state: Workspace,
  chat: WorkspaceChat,
  action: ChatAction,
): Promise<void> {
  if (action.status !== 'proposed')
    throw new OperationError(action.warning ?? 'This proposal is no longer available');
  if (action.kind === 'create') {
    if (state.drafts[action.cid] || (await readVersionedCard(action.cid)))
      throw new OperationError('Creation identity already exists', 409);
    state.drafts[action.cid] = createDraft(action.after);
    state.origins[action.cid] = chat.id;
    chat.cardIds.push(action.cid);
    chat.scopeRevision += 1;
  } else {
    if (!chat.cardIds.includes(action.cid))
      throw new OperationError('Attach this card to the chat before changing it', 403, 'outside_scope');
    const draft = draftById(state, action.cid);
    const disk = await readVersionedCard(action.cid);
    if (
      draft.revision !== action.baseRevision ||
      (disk?.version ?? null) !== action.baseVersion ||
      draft.card.tags?.deleted ||
      disk?.card.tags?.deleted
    ) {
      action.status = 'conflict';
      action.warning =
        'This card changed after the proposal. Keep your draft or ask again using current drafts.';
      return;
    }
    state.drafts[action.cid] = updateDraft(draft, { type: 'replace', card: action.after });
    if (action.kind === 'delete') {
      chat.cardIds = chat.cardIds.filter((cid) => cid !== action.cid);
      chat.scopeRevision += 1;
      for (const other of state.chats)
        if (other.id !== chat.id && other.cardIds.includes(action.cid))
          contextEvent(other, `${action.before!.faces[0].name} is pending deletion in “${chat.title}”.`);
    }
  }
  action.status = 'applied';
}
async function undoAction(state: Workspace, chat: WorkspaceChat, action: ChatAction): Promise<void> {
  if (action.status !== 'applied') throw new OperationError('Only an applied change can be undone');
  const draft = draftById(state, action.cid);
  if (canonical(draft.card) !== canonical(action.after))
    throw new OperationError(
      'Later changes exist. Undo them in the editor or compare recent changes first.',
      409,
    );
  if (action.kind === 'create' && !(await readVersionedCard(action.cid))) {
    dropUnpersisted(state, action.cid);
    action.status = 'undone';
    return;
  }
  const before = action.before ?? { ...draft.card, tags: { ...draft.card.tags, deleted: true } };
  state.drafts[action.cid] = updateDraft(draft, { type: 'replace', card: before });
  if (action.kind === 'delete' && !chat.cardIds.includes(action.cid)) {
    chat.cardIds.push(action.cid);
    chat.scopeRevision += 1;
  }
  if (action.kind === 'create') {
    chat.cardIds = chat.cardIds.filter((cid) => cid !== action.cid);
    chat.scopeRevision += 1;
  }
  action.status = 'undone';
  contextEvent(chat, 'Undo applied to the draft. Save explicitly to update the collection.');
}
/** Reconcile editor undo/revert/rebase with the chat that owns a deletion. */
function reconcileCardActions(state: Workspace, cid: string): void {
  const draft = state.drafts[cid];
  if (!draft) return;
  for (const chat of state.chats)
    for (const action of chat.actions) {
      if (action.cid !== cid || !['applied', 'undone'].includes(action.status)) continue;
      const previousStatus = action.status;
      if (canonical(draft.card) === canonical(action.after)) action.status = 'applied';
      else if (action.before && canonical(draft.card) === canonical(action.before)) action.status = 'undone';
      if (action.kind !== 'delete') continue;
      if (!draft.card.tags?.deleted && action.status === 'applied') action.status = 'undone';
      if (
        previousStatus === 'applied' &&
        action.status === 'undone' &&
        !draft.card.tags?.deleted &&
        !chat.cardIds.includes(cid)
      ) {
        chat.cardIds.push(cid);
        chat.scopeRevision += 1;
        contextEvent(chat, `${draft.card.faces[0].name} was restored in its draft.`);
      } else if (
        previousStatus === 'undone' &&
        draft.card.tags?.deleted &&
        action.status === 'applied' &&
        chat.cardIds.includes(cid)
      ) {
        chat.cardIds = chat.cardIds.filter((id) => id !== cid);
        chat.scopeRevision += 1;
      }
    }
}
/** All workspace UI domain operations are available as one typed, backend-callable command function. */
export async function applyWorkspaceCommand(raw: WorkspaceCommand): Promise<Workspace> {
  const command = WorkspaceCommandSchema.parse(raw);
  // Git inspection can be relatively slow; do it outside the workspace write lock.
  const recent = command.type === 'git.revert' ? await getRecentChanges() : undefined;
  return workspaceTransaction(async (state) => {
    switch (command.type) {
      case 'editor.open': {
        let draft = command.cid
          ? await ensureDraft(state, command.cid)
          : createDraft(command.setup ? cardFromSetup(command.setup) : Card.new('normal').toJson());
        if (command.clone) draft = cloneDraft(draft.card);
        state.drafts[draft.card.cid] = draft;
        editorVisible(state, draft.card.cid);
        break;
      }
      case 'editors.dismiss': {
        // Only remove these tabs from the resume list. All drafts, including new cards, survive.
        const dismissed = new Set(command.ids);
        state.editors = state.editors.filter(cid => !dismissed.has(cid));
        if (state.activeEditor && dismissed.has(state.activeEditor)) state.activeEditor = state.editors.at(-1) ?? null;
        break;
      }
      case 'editor.close': {
        const draft = draftById(state, command.cid, command.expectedRevision);
        if (isDraftDirty(draft) && !command.discard)
          throw new OperationError(
            'This draft has unsaved changes. Save or explicitly discard it before closing.',
            409,
            'unsaved',
          );
        if (command.discard) {
          const saved = await readVersionedCard(command.cid);
          if (saved) {
            state.drafts[command.cid] = rebaseDraft(draft, saved.card, saved.version, false);
            for (const chat of state.chats)
              for (const action of chat.actions)
                if (
                  action.cid === command.cid &&
                  action.status === 'applied' &&
                  canonical(action.after) !== canonical(saved.card)
                ) {
                  action.status = 'undone';
                  if (
                    action.kind === 'delete' &&
                    !saved.card.tags?.deleted &&
                    !chat.cardIds.includes(command.cid)
                  ) {
                    chat.cardIds.push(command.cid);
                    chat.scopeRevision += 1;
                  }
                }
          } else dropUnpersisted(state, command.cid);
        }
        state.editors = state.editors.filter((cid) => cid !== command.cid);
        if (state.activeEditor === command.cid) state.activeEditor = state.editors.at(-1) ?? null;
        break;
      }
      case 'draft.apply': {
        let draft = draftById(state, command.cid, command.expectedRevision);
        for (const edit of command.commands) {
          if (edit.type === 'replace' && edit.card.cid !== command.cid)
            throw new OperationError('A draft identity cannot change');
          draft = updateDraft(draft, edit);
        }
        state.drafts[command.cid] = draft;
        break;
      }
      case 'draft.save': {
        const draft = draftById(state, command.cid, command.expectedRevision);
        const saved = await saveCard({ card: draft.card, expectedVersion: draft.version });
        state.drafts[command.cid] = savedDraft(draft, saved.card, saved.version);
        break;
      }
      case 'draft.rebase': {
        const draft = draftById(state, command.cid, command.expectedRevision),
          saved = await readVersionedCard(command.cid);
        if (!saved || saved.version !== command.expectedDiskVersion)
          throw new OperationError('The saved version changed again. Compare once more.', 409);
        state.drafts[command.cid] = rebaseDraft(draft, saved.card, saved.version, command.keepDraft);
        break;
      }
      case 'chat.create': {
        const chat: WorkspaceChat = {
          id: randomUUID(),
          title: 'New Chat',
          createdAt: new Date().toISOString(),
          cardIds: await selectedCards(state, command.cardIds ?? []),
          scopeRevision: 0,
          prompt: '',
          messages: [],
          actions: [],
          closed: false,
        };
        state.chats.push(chat);
        state.activeChat = chat.id;
        break;
      }
      case 'chat.close': {
        const chat = chatById(state, command.chatId);
        chat.closed = true;
        if (state.activeChat === chat.id)
          state.activeChat = state.chats.findLast((c) => !c.closed)?.id ?? null;
        break;
      }
      case 'chat.reopen': {
        const chat = chatById(state, command.chatId);
        chat.closed = false;
        state.activeChat = chat.id;
        break;
      }
      case 'chat.toggle': {
        const chat = chatById(state, command.chatId);
        if (chat.messages.some((m) => m.role === 'user'))
          throw new OperationError('Use Change cards to update a started chat');
        const draft = await ensureDraft(state, command.cid),
          disk = await readVersionedCard(command.cid);
        if (command.selected && (draft.card.tags?.deleted || disk?.card.tags?.deleted))
          throw new OperationError('Restore deleted cards before attaching them');
        chat.cardIds = command.selected
          ? [...new Set([...chat.cardIds, command.cid])]
          : chat.cardIds.filter((cid) => cid !== command.cid);
        if (chat.cardIds.length > 100) throw new OperationError('Use at most100 main cards in one chat');
        chat.scopeRevision += 1;
        break;
      }
      case 'chat.model':
        chatById(state, command.chatId).model = command.model ?? undefined;
        break;
      case 'chat.prompt':
        chatById(state, command.chatId).prompt = command.prompt;
        break;
      case 'chat.title':
        chatById(state, command.chatId).namedByUser = true;
        chatById(state, command.chatId).title = command.title;
        break;
      case 'chat.scope': {
        const chat = chatById(state, command.chatId);
        if (chat.scopeRevision !== command.expectedScopeRevision)
          throw new OperationError('This chat selection changed. Reload it before replacing it.', 409);
        const ids = await selectedCards(state, command.cardIds);
        if (canonical(chat.cardIds) !== canonical(ids) && chat.messages.length)
          contextEvent(
            chat,
            `Main cards updated: ${ids.map((cid) => state.drafts[cid].card.faces[0].name).join(', ') || 'none'}.`,
          );
        chat.cardIds = ids;
        chat.scopeRevision += 1;
        break;
      }
      case 'panel.select': {
        if (command.panel === 'editor') {
          if (command.id && !state.editors.includes(command.id)) throw new OperationError('Editor not open');
          state.activeEditor = command.id;
        } else {
          if (command.id && chatById(state, command.id).closed) throw new OperationError('Chat is closed');
          state.activeChat = command.id;
        }
        break;
      }
      case 'proposal.apply': {
        const chat = chatById(state, command.chatId);
        await applyChatAction(state, chat, actionById(chat, command.actionId));
        break;
      }
      case 'proposal.reject': {
        const action = actionById(chatById(state, command.chatId), command.actionId);
        if (!['proposed', 'conflict'].includes(action.status))
          throw new OperationError('Proposal is no longer pending');
        action.status = 'rejected';
        break;
      }
      case 'action.undo': {
        const chat = chatById(state, command.chatId);
        await undoAction(state, chat, actionById(chat, command.actionId));
        break;
      }
      case 'git.revert': {
        if (!recent?.head || recent.head !== command.expectedHead)
          throw new OperationError('Git HEAD changed. Refresh recent changes first.', 409);
        const change = recent.changes.find((c) => c.cid === command.cid);
        if (!change) throw new OperationError('No Git change remains for this card');
        let draft = state.drafts[command.cid];
        if (draft && command.expectedRevision === undefined)
          throw new OperationError('A draft was opened while reviewing. Refresh recent changes first.', 409);
        if (draft) draftById(state, command.cid, command.expectedRevision);
        if (!draft && command.expectedRevision !== undefined)
          throw new OperationError('Draft is no longer open', 409);
        if (!draft) {
          const saved = await readVersionedCard(command.cid);
          draft = createDraft(saved?.card ?? change.before!, saved?.version ?? null);
        }
        const target: SerializedCard = change.before ?? {
          ...draft.card,
          tags: { ...draft.card.tags, deleted: true },
        };
        state.drafts[command.cid] = updateDraft(draft, { type: 'replace', card: target });
        editorVisible(state, command.cid);
        break;
      }
    }
    if (
      'cid' in command &&
      command.cid &&
      ['draft.apply', 'draft.rebase', 'editor.close', 'git.revert'].includes(command.type)
    )
      reconcileCardActions(state, command.cid);
    return state;
  });
}
export function actionFields(action: ChatAction): string[] {
  return action.before ? changedProperties(action.before, action.after) : ['New card'];
}
