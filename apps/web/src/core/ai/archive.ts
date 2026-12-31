import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { WorkspaceChat } from '@kindred-paths/shared';
import { getWorkspace, workspacePath } from '../workspace/store';
import { OperationError } from '../operations';
import type { CardThread } from './card-threads';

type Entry = { role: string; text: string; at?: string };
type Conversation = { id: string; kind: 'card' | 'collection'; title: string; cardIds: string[]; at: string; messages: Entry[] };

// Explicit transcript projection. Never send composer contents, draft snapshots, provider payloads or internal errors.
export function fromChat(chat: WorkspaceChat): Conversation {
  const messages = chat.messages.map(m => {
    const parts = m.blocks.map(b => b.type === 'text' ? b.text :
      b.type === 'card_link' && b.label ? '[' + b.cid + '|' + b.label + ']' : '[' + b.cid + ']');
    for (const id of m.actionIds ?? []) {
      const action = chat.actions.find(a => a.id === id);
      if (action) parts.push(action.kind + ' ' + action.cid + ' (' + action.status + ') — ' + action.reason);
    }
    return { role: m.role, at: m.at, text: parts.join('\n') };
  });
  return { id: chat.id, kind: 'collection', title: chat.title, cardIds: chat.cardIds,
    at: messages.at(-1)?.at ?? chat.createdAt ?? '', messages };
}

export function fromThread(thread: CardThread): Conversation {
  const messages = thread.turns.flatMap(({ question, result, chosen }) => [
    { role: 'user', text: question },
    { role: 'assistant', text: [result.message, ...result.options.map((o, i) =>
      (chosen === i ? 'Chosen · ' : '') + o.label + ' — ' + o.reason)].join('\n') },
  ]);
  return { id: thread.id, kind: 'card', title: thread.title, cardIds: [thread.cid], at: thread.at, messages };
}

async function archive() {
  const workspace = await getWorkspace();
  const conversations = workspace.chats.filter(c => c.messages.some(m => m.role === 'user')).map(fromChat);
  const dir = join(dirname(workspacePath()), 'card-threads');
  const files = await readdir(dir).catch(e => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  for (const file of files) {
    if (!/^[a-f0-9-]{36}\.json$/i.test(file)) continue;
    const thread: CardThread = JSON.parse(await readFile(join(dir, file), 'utf8'));
    if (file === thread.id + '.json' && thread.turns.length) conversations.push(fromThread(thread));
  }
  return conversations.sort((a, b) => b.at.localeCompare(a.at));
}

export async function savedConversations({ id, query, offset, limit }: {
  id?: string; query: string; offset: number; limit: number;
}) {
  const all = await archive();
  if (id) {
    const chat = all.find(c => c.id === id.replace(/^chat:/, ''));
    if (!chat) throw new OperationError('Chat not found', 404);
    const total = chat.messages.length;
    return { ...chat, total, messages: chat.messages.slice(offset, offset + limit), nextOffset: offset + limit < total ? offset + limit : null };
  }
  const needle = query.trim().toLowerCase();
  const rows = all.filter(c => [c.id, c.title, ...c.cardIds, ...c.messages.map(m => m.text)]
    .some(field => field.toLowerCase().includes(needle)));
  return { total: rows.length, chats: rows.slice(offset, offset + limit).map(({ messages, ...row }) =>
    ({ ...row, count: messages.length })), nextOffset: offset + limit < rows.length ? offset + limit : null };
}

// Resolve only literal references supplied in the current user message. Never follow references recursively.
export async function referencedChats(prompt: string) {
  const ids = new Set(Array.from(prompt.matchAll(/\bchat:([a-f0-9-]{36})\b/gi), match => match[1].toLowerCase()));
  if (!ids.size) return undefined;
  if (ids.size > 3) throw new OperationError('Reference up to three saved chats at once.');
  const all = await archive();
  return [...ids].map(id => {
    const chat = all.find(c => c.id === id);
    if (!chat) throw new OperationError('Could not find the referenced chat. Check its ID in Chats.');
    const text = chat.messages.map(m => m.role + ': ' + m.text).join('\n');
    return { id, title: chat.title, truncated: text.length > 12000, transcript: text.slice(-12000) };
  });
}
