/** Workspace wire contract. State is stored by the backend; editor commands stay isomorphic. */
import { z } from 'zod';
import { ModelIdSchema, type ScryfallLookup, type SymbolProposal } from './ai';
import { CardSetupSchema } from './card-setup';
import { CardIdSchema } from './card-id';
import {
  updateDraft,
  DraftCardSchema,
  FieldPatchSchema,
  editorProperties,
  type DraftSession,
  type FieldPatch,
} from './editor';
import type { SerializedCard } from './serialized-card';

export const DraftCommandSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('set'),
      patch: FieldPatchSchema,
      coalesce: z.string().max(200).optional(),
      at: z.number().optional(),
    })
    .strict(),
  z.object({ type: z.literal('patch'), patches: z.array(FieldPatchSchema).max(40) }).strict(),
  z
    .object({
      type: z.literal('revert'),
      property: z.enum(editorProperties),
      face: z.number().int().min(0).max(1).optional(),
    })
    .strict(),
  z.object({ type: z.literal('replace'), card: DraftCardSchema }).strict(),
  ...(['undo', 'redo', 'revertAll'] as const).map((type) => z.object({ type: z.literal(type) }).strict()),
]);
const id = z.string().uuid(),
  revision = z.number().int().nonnegative();
export const WorkspaceCommandSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('editor.open'), cid: CardIdSchema.optional(), clone: z.boolean().optional(), setup: CardSetupSchema.optional() })
    .strict(),
  z
    .object({
      type: z.literal('editor.close'),
      cid: CardIdSchema,
      expectedRevision: revision,
      discard: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('draft.apply'),
      cid: CardIdSchema,
      expectedRevision: revision,
      commands: z.array(DraftCommandSchema).min(1).max(200),
    })
    .strict(),
  z.object({ type: z.literal('editors.dismiss'), ids: z.array(CardIdSchema) }).strict(),
  z.object({ type: z.literal('draft.save'), cid: CardIdSchema, expectedRevision: revision }).strict(),
  z
    .object({
      type: z.literal('draft.rebase'),
      cid: CardIdSchema,
      expectedRevision: revision,
      expectedDiskVersion: z.string(),
      keepDraft: z.boolean(),
    })
    .strict(),
  z.object({ type: z.literal('chat.create'), cardIds: z.array(CardIdSchema).max(100).optional() }).strict(),
  z.object({ type: z.literal('chat.close'), chatId: id }).strict(),
  z.object({ type: z.literal('chat.reopen'), chatId: id }).strict(),
  z
    .object({
      type: z.literal('chat.scope'),
      chatId: id,
      expectedScopeRevision: revision,
      cardIds: z.array(CardIdSchema).max(100),
    })
    .strict(),
  z.object({ type: z.literal('chat.toggle'), chatId: id, cid: CardIdSchema, selected: z.boolean() }).strict(),
  z.object({ type: z.literal('chat.model'), chatId: id, model: ModelIdSchema.nullable() }).strict(),
  z.object({ type: z.literal('chat.prompt'), chatId: id, prompt: z.string().max(8000) }).strict(),
  z.object({ type: z.literal('chat.title'), chatId: id, title: z.string().trim().min(1).max(80) }).strict(),
  z
    .object({ type: z.literal('panel.select'), panel: z.enum(['editor', 'chat']), id: z.string().nullable() })
    .strict(),
  z.object({ type: z.literal('proposal.apply'), chatId: id, actionId: id }).strict(),
  z.object({ type: z.literal('proposal.reject'), chatId: id, actionId: id }).strict(),
  z.object({ type: z.literal('action.undo'), chatId: id, actionId: id }).strict(),
  z
    .object({
      type: z.literal('git.revert'),
      cid: CardIdSchema,
      expectedRevision: revision.optional(),
      expectedHead: z.string(),
    })
    .strict(),
]);
export type WorkspaceCommand = z.infer<typeof WorkspaceCommandSchema>;
export const ChatRequestSchema = z
  .object({
    chatId: id,
    requestId: id,
    previousPrompt: z.string().max(8000).optional(),
    model: ModelIdSchema.nullable().optional(),
    prompt: z.string().trim().min(1).max(8000),
    query: z.string().max(4000).optional(),
    useDrafts: z.boolean().default(false),
  })
  .strict();
export type ChatRequest = z.infer<typeof ChatRequestSchema>;
const displayBlock = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().max(12000) }).strict(),
  z
    .object({ type: z.literal('card_link'), cid: CardIdSchema, label: z.string().max(120).optional() })
    .strict(),
  z.object({ type: z.literal('card_preview'), cid: CardIdSchema }).strict(),
]);
export const ChatResultSchema = z
  .object({
    blocks: z.array(displayBlock).max(30),
    actions: z
      .array(
        z.discriminatedUnion('type', [
          z
            .object({
              type: z.literal('edit'),
              cid: CardIdSchema,
              patches: z.array(FieldPatchSchema).min(1).max(40).optional(),
              card: DraftCardSchema.strict().optional(),
              reason: z.string().max(2000),
            })
            .strict(),
          z
            .object({
              type: z.literal('create'),
              card: DraftCardSchema.omit({ cid: true }).strict(),
              reason: z.string().max(2000),
            })
            .strict(),
          z.object({ type: z.literal('delete'), cid: CardIdSchema, reason: z.string().max(2000) }).strict(),
        ]),
      )
      .max(30),
  })
  .strict();
export type ChatBlock = z.infer<typeof displayBlock>;
export type ChatAction = {
  id: string;
  kind: 'edit' | 'create' | 'delete';
  cid: string;
  reason: string;
  before?: SerializedCard;
  after: SerializedCard;
  patches?: FieldPatch[];
  baseRevision: number;
  baseVersion: string | null;
  status: 'proposed' | 'conflict' | 'applied' | 'rejected' | 'undone';
  warning?: string;
};
export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant' | 'context';
  at: string;
  blocks: ChatBlock[];
  actionIds?: string[];
  documents?: string[];
  sources?: ScryfallLookup[];
  symbols?: SymbolProposal[];
  context?: {
    model?: string;
    cardIds: string[];
    versions: Record<string, string | null>;
    revisions: Record<string, number>;
    query?: string;
    useDrafts: boolean;
  };
  status?: 'running' | 'done' | 'failed';
  error?: string;
};
export type WorkspaceChat = {
  createdAt?: string;
  namedByUser?: boolean;
  model?: string;
  id: string;
  title: string;
  cardIds: string[];
  scopeRevision: number;
  prompt: string;
  messages: ChatMessage[];
  actions: ChatAction[];
  closed: boolean;
  busy?: { requestId: string; pid: number; started: number };
};
export type Workspace = {
  schema: 1;
  revision: number;
  drafts: Record<string, DraftSession>;
  editors: string[];
  activeEditor: string | null;
  chats: WorkspaceChat[];
  activeChat: string | null;
  origins: Record<string, string>;
};
export type RecentCardChange = {
  cid: string;
  name: string;
  status: 'modified' | 'created' | 'missing';
  properties: string[];
  before?: SerializedCard;
  after?: SerializedCard;
};
export type RecentChanges = { head: string | null; changes: RecentCardChange[]; error?: string };

export type PendingDraftEdit = { expectedRevision: number; commands: import('./editor').DraftCommand[] };
/** Reconcile acknowledgements without silently rebasing local edits over another writer. */
export function mergeWorkspaceSnapshot(
  local: Workspace | undefined,
  server: Workspace,
  pending: Record<string, PendingDraftEdit>,
  saveAck?: { cid: string; expectedRevision: number },
): { state: Workspace; pending: Record<string, PendingDraftEdit>; conflict?: string } {
  if (local && server.revision < local.revision) return { state: local, pending };
  const next = structuredClone(server),
    queued = structuredClone(pending);
  for (const [cid, edit] of Object.entries(queued)) {
    const remote = next.drafts[cid];
    if (
      remote &&
      saveAck?.cid === cid &&
      edit.expectedRevision === saveAck.expectedRevision &&
      remote.revision === saveAck.expectedRevision + 1
    )
      edit.expectedRevision = remote.revision;
    if (!remote || remote.revision !== edit.expectedRevision)
      return {
        state: local ?? server,
        pending,
        conflict:
          'The backend draft changed while you were editing. Your local work is kept; compare the two versions before continuing.',
      };
    for (const command of edit.commands) next.drafts[cid] = updateDraft(next.drafts[cid], command);
  }
  return { state: next, pending: queued };
}
