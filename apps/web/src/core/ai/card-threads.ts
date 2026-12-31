import { dirname, join } from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { z } from 'zod';
import { EditorAIRequestSchema, type EditorAIResult } from '@kindred-paths/shared';
import { workspacePath } from '../workspace/store';
import { withOperationLock, writeAtomic } from '../storage';
import { OperationError } from '../operations';
import { requestEditorAI } from './editor';
import { chatTitle } from './chat-title';
import { anthropicProvider, type AIProvider } from './provider';

export type ThreadSummary = { id: string; cid: string; name: string; title: string; at: string };
export type CardThread = ThreadSummary & {
  archived?: boolean;
  turns: { question: string; result: EditorAIResult; chosen?: number }[];
};

const root = () => join(dirname(workspacePath()), 'card-threads');
const path = (id: string) => join(root(), z.string().uuid().parse(id) + '.json');

export async function readThread(id: string): Promise<CardThread> {
  const thread = JSON.parse(await readFile(path(id), 'utf8')) as CardThread;
  if (thread.id !== id || !Array.isArray(thread.turns)) throw new OperationError('Invalid card conversation');
  return thread;
}

export async function listThreads(): Promise<ThreadSummary[]> {
  const files = await readdir(root()).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const result = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const { id, cid, name, title, at } = await readThread(file.slice(0, -5));
    result.push({ id, cid, name, title, at });
  }
  return result.sort((a, b) => b.at.localeCompare(a.at));
}

const request = EditorAIRequestSchema.extend({
  thread: z.object({ id: z.string().uuid(), length: z.number().int().nonnegative() }).optional(),
});

export async function askAboutCard(raw: unknown, provider: AIProvider = anthropicProvider, signal?: AbortSignal) {
  const { thread, ...input } = request.parse(raw);
  if (!thread) return requestEditorAI(input, provider, signal);
  const { id, length } = thread;
  const { cid } = input.card;
  const check = async () => {
    const prior = await readThread(id).catch(error => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    if ((prior && prior.cid !== cid) || (prior?.turns.length ?? 0) !== length)
      throw new OperationError('Conversation changed. Reopen it from Chats before continuing.', 409);
    return prior;
  };
  const existing = await check();
  const naming = existing?.title ?? chatTitle(input.prompt, provider === anthropicProvider, signal);
  const result = await requestEditorAI(input, provider, signal);
  const title = await naming;
  // Recheck after inference. Never hold a storage lock across a model request.
  await withOperationLock(path(id), async () => {
    const prior = await check();
    const next: CardThread = {
      id, cid, name: input.card.faces[0].name, title, at: new Date().toISOString(),
      turns: [...(prior?.turns ?? []), { question: input.prompt, result }],
    };
    await writeAtomic(path(id), next);
  });
  return result;
}

export async function recordChoice(raw: unknown) {
  const { id, index, chosen } = z.object({
    id: z.string().uuid(), index: z.number().int().nonnegative(), chosen: z.number().int().nonnegative(),
  }).parse(raw);
  return withOperationLock(path(id), async () => {
    const thread = await readThread(id);
    const turn = thread.turns[index];
    if (!turn?.result.options[chosen] || turn.chosen !== undefined) throw new OperationError('Invalid choice', 409);
    turn.chosen = chosen;
    await writeAtomic(path(id), thread);
    return { ok: true };
  });
}
