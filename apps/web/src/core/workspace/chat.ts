import { correctionFor, proposeEdit } from '../ai/proposals';
import { referencedChats } from '../ai/archive';
import { balanceInstructions, balanceRequest, researchBalance } from '../ai/balance';
import { chatTitle } from '../ai/chat-title';
import { randomUUID } from 'node:crypto';
import {
  type ScryfallLookup, type SymbolProposal,
  ChatRequestSchema,
  ChatResultSchema,
  generateCardId,
  changedProperties,
  requireValidCard,
  isDraftDirty,
  canonical,
  type ChatRequest,
  type Workspace,
  type ChatAction,
} from '@kindred-paths/shared';
import { anthropicProvider, cardAIInstructions, listDesignDocuments, type AIProvider } from '../ai/provider';
import { readVersionedCard } from '../collection/mutations';
import { getCardByCid } from '../collection/cards';
import { OperationError } from '../operations';
import { workspaceTransaction } from './store';
import { defaultModel } from '../ai/models';
import { chatById, ensureDraft } from './operations';

/** Persist the conversation, release the lock during inference, and produce reviewable scoped proposals. */
export async function sendChatMessage(
  raw: ChatRequest,
  provider: AIProvider = anthropicProvider,
  signal?: AbortSignal,
): Promise<Workspace> {
  const input = ChatRequestSchema.parse(raw);
  const references = await referencedChats(input.prompt);
  const requestSignal = AbortSignal.any([AbortSignal.timeout(150000), ...(signal ? [signal] : [])]);
  const prepared = await workspaceTransaction(async (state) => {
    const chat = chatById(state, input.chatId);
    if (chat.messages.some((m) => m.id === input.requestId)) return { duplicate: true as const, state };
    if (chat.busy)
      throw new OperationError('This chat is already thinking. Other chats remain available.', 409);
    const cards = [];
    const versions: Record<string, string | null> = {},
      revisions: Record<string, number> = {};
    for (const cid of chat.cardIds) {
      const draft = await ensureDraft(state, cid),
        saved = await readVersionedCard(cid);
      versions[cid] = saved?.version ?? null;
      revisions[cid] = draft.revision;
      cards.push({
        cid,
        card: input.useDrafts || !saved ? draft.card : saved.card,
        dirty: isDraftDirty(draft),
        ...((input.useDrafts || !saved) && isDraftDirty(draft) ? {
          baseline: draft.baseline, isNew: draft.isNew, changedFields: changedProperties(draft.baseline, draft.card),
        } : {}),
        deleted: !!draft.card.tags?.deleted || !!saved?.card.tags?.deleted,
        staleDisk: draft.version !== (saved?.version ?? null),
        revision: draft.revision,
        diskVersion: versions[cid],
      });
    }
    // Freeze the model at send time. Older clients only provide a chat ID.
    const selectedModel = input.model === undefined ? chat.model : input.model;
    const context = {
      model: process.env.KP_DEMO === 'sample' ? 'sample' : selectedModel ?? defaultModel(),
      cardIds: [...chat.cardIds],
      versions,
      revisions,
      query: input.query,
      useDrafts: input.useDrafts,
    };
    const first = !chat.namedByUser && !chat.messages.some(m => m.role === 'user');
    chat.messages.push({
      id: input.requestId,
      role: 'user',
      at: new Date().toISOString(),
      blocks: [{ type: 'text', text: input.prompt }],
      context,
      status: 'running',
    });
    // A follow-up can be autosaved before a slow POST reaches this transaction.
    if (chat.prompt.trim() === input.prompt || chat.prompt === input.previousPrompt) chat.prompt = '';
    chat.busy = { requestId: input.requestId, started: Date.now(), pid: process.pid };
    return {
      duplicate: false as const, first,
      state,
      cards,
      context,
      history: chat.messages.slice(-30),
      priorActions: chat.actions.filter((a) =>
        chat.messages.slice(-30).some((m) => m.actionIds?.includes(a.id)),
      ),
    };
  });
  if (prepared.duplicate) return prepared.state;
  const naming = prepared.first ? chatTitle(input.prompt, provider === anthropicProvider, requestSignal, prepared.cards.length) : undefined;
  const documents: string[] = [];
  const symbols: SymbolProposal[] = [];
  const sources: ScryfallLookup[] = [];
  try {
    const balance = balanceRequest(input.prompt);
    if (balance && prepared.cards.length === 1)
      sources.push(...await researchBalance(prepared.cards[0].card, requestSignal));
    const sets = [
      ...new Set(
        prepared.cards.map((c) => c.card.tags?.set).filter((s): s is string => typeof s === 'string'),
      ),
    ];
    const availableDocuments = [...new Set((await Promise.all(sets.map(listDesignDocuments))).flat())];
    let result: ReturnType<typeof ChatResultSchema.parse> | undefined,
      actions: ChatAction[] = [],
      correction: ReturnType<typeof correctionFor> | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await provider({
        kind: 'chat',
        model: prepared.context.model,
        system:
          cardAIInstructions + (balance ? balanceInstructions() : '') +
          `\nThis is a persistent collection chat. Return {blocks:[],actions:[]}.
Blocks: {type:"text",text:"..."}, {type:"card_link",cid,label?}, {type:"card_preview",cid}. Omit unrelated keys. Use these to show real
cards rather than URLs or HTML. Actions: {type:"edit",cid,patches,reason} or {type:"edit",cid,card,reason}, {type:"delete",cid,reason},
{type:"create",card,reason}. Creation card is complete valid card data WITHOUT cid; the app assigns one.
Existing edit/delete targets MUST be main-card IDs. Never use an edit patch to change tags.deleted;
use the delete action. Selected cards are eligible, not automatically intended for editing. Deleted cards
cannot be edited. Return proposed changes; do not claim they are applied or saved. Prefer field-level text
patches. If alternatives are requested, describe them and propose only the user's chosen option later.`,
        prompt: JSON.stringify({
          prompt: input.prompt,
          references,
          mainCards: prepared.cards, recentComparisons: balance ? sources : undefined,
          currentSearch: input.query,
          searchUse: 'Only when the user refers to this search/results',
          availableDocuments,
          history: prepared.history.map(message => ({
            ...message, symbols: message.symbols?.map(({ code, rarity, action }) => ({ code, rarity, action })),
          })),
          priorActions: prepared.priorActions,
          correction,
        }),
        documents,
        sources, symbols,
        signal: requestSignal,
      });
      try {
        result = ChatResultSchema.parse(response);
        if (balance) {
          result.actions = [];
          symbols.length = 0;
          if (!sources.some(source => !source.error && source.cards.length))
            result.blocks = [{ type: 'text', text: 'Inconclusive. No Scryfall comparisons were available.' }];
        }
        if (!result.actions.length && !result.blocks.some(b => b.type !== 'text' || b.text.trim()))
          throw new Error('Answer the question or propose a change');
        actions = [];
        const targets = new Set<string>();
        for (const action of result.actions) {
          if (action.type === 'create') {
            const card = requireValidCard({ ...action.card, cid: generateCardId() });
            if (card.tags?.public !== undefined) throw new Error('Omit the public tag on new cards');
            if (card.tags?.deleted || card.faces.some((f) => ['New Card', 'Other Side'].includes(f.name)))
              throw new Error('New cards need names and must not be deleted');
            actions.push({
              id: randomUUID(),
              cid: card.cid,
              kind: 'create',
              after: card,
              reason: action.reason,
              baseRevision: 0,
              baseVersion: null,
              status: 'proposed',
            });
            continue;
          }
          const source = prepared.cards.find((c) => c.cid === action.cid);
          if (!source || source.deleted)
            throw new OperationError(
              'AI attempted to change a card outside its editable main cards.',
              403,
              'outside_scope',
            );
          if (targets.has(action.cid)) throw new Error('Combine patches into one action per card');
          targets.add(action.cid);
          const after =
            action.type === 'delete'
              ? { ...source.card, tags: { ...source.card.tags, deleted: true } }
              : proposeEdit(source.card, action).after;
          requireValidCard(after);
          if (action.type === 'edit' && !!after.tags?.deleted !== !!source.card.tags?.deleted)
            throw new Error('Use a delete action to remove a card');
          if (canonical(after) === canonical(source.card)) throw new Error('Do not propose unchanged cards');
          const conflict =
            source.staleDisk || (source.dirty && source.diskVersion !== null && !input.useDrafts);
          actions.push({
            id: randomUUID(),
            kind: action.type,
            cid: action.cid,
            reason: action.reason,
            before: source.card,
            after,
            patches: action.type === 'edit' ? action.patches : undefined,
            baseRevision: source.revision,
            baseVersion: source.diskVersion,
            status: conflict ? 'conflict' : 'proposed',
            warning: source.staleDisk
              ? 'The saved card changed outside this draft. Compare and rebase in the editor first.'
              : conflict
                ? 'Unsaved editor changes exist. Keep the draft, or ask again with “Use current drafts”.'
                : undefined,
          });
        }
        for (const block of result.blocks)
          if (block.type !== 'text' && !(await getCardByCid(block.cid)) && !prepared.state.drafts[block.cid])
            throw new Error('Display blocks must reference existing cards');
        break;
      } catch (e) {
        if (e instanceof OperationError && e.status === 403) throw e;
        result = undefined;
        correction = correctionFor(response, e);
      }
    }
    if (!result) throw new OperationError('AI proposals did not pass validation. No draft changed.', 422);
    if (requestSignal.aborted) throw new OperationError('Request cancelled', 499);
    const title = await naming;
    return workspaceTransaction(async (state) => {
      const chat = chatById(state, input.chatId);
      if (chat.busy?.requestId !== input.requestId) throw new OperationError('Request was superseded', 409);
      for (const action of actions)
        if (action.kind !== 'create' && action.status === 'proposed') {
          const draft = state.drafts[action.cid],
            disk = await readVersionedCard(action.cid);
          if (
            !chat.cardIds.includes(action.cid) ||
            !draft ||
            draft.revision !== action.baseRevision ||
            draft.card.tags?.deleted ||
            disk?.card.tags?.deleted ||
            (disk?.version ?? null) !== action.baseVersion
          ) {
            action.status = 'conflict';
            action.warning =
              'The selection, draft or saved card changed during this request. Ask again with current context.';
          }
        }
      if (title && !chat.namedByUser) chat.title = title;
      chat.actions.push(...actions);
      chat.messages.push({
        id: randomUUID(),
        role: 'assistant',
        at: new Date().toISOString(),
        blocks: result!.blocks,
        actionIds: actions.map((a) => a.id),
        documents: [...new Set(documents)],
        sources, symbols,
      });
      chat.messages.find((m) => m.id === input.requestId)!.status = 'done';
      delete chat.busy;
      return state;
    });
  } catch (error) {
    const title = await naming;
    return workspaceTransaction((state) => {
      const chat = chatById(state, input.chatId),
        message = chat.messages.find((m) => m.id === input.requestId);
      if (title && !chat.namedByUser) chat.title = title;
      if (message) {
        message.status = 'failed';
        message.error = (error as Error).message;
      }
      if (chat.busy?.requestId === input.requestId) delete chat.busy;
      return state;
    });
  }
}
