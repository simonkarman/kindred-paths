'use client';
import { createContext, useContext, useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import type { Workspace } from '@kindred-paths/shared';

export const ChatDirectoryContext = createContext<{
  state?: Workspace; showChat: (id: string) => void; newChat: () => void; selecting: boolean;
    } | null>(null);

export function ChatDirectory() {
  const directory = useContext(ChatDirectoryContext);
  const [query, setQuery] = useState('');
  if (!directory) return null;
  const { state, newChat, selecting, showChat } = directory;
  if (!state) return <p role="status">Loading chats…</p>;
  const rows = state.chats.map(chat => {
    const names = chat.cardIds.map(cid => state.drafts[cid]?.card.faces[0].name || cid).join(', ');
    return {
      id: chat.id, title: chat.title, detail: names || 'Collection', open: () => showChat(chat.id),
      at: chat.messages.at(-1)?.at ?? chat.createdAt ?? '', busy: !!chat.busy,
    };
  }).sort((a, b) => b.at.localeCompare(a.at));
  const matches = rows.filter(row => (row.title + ' ' + row.detail).toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="chat-directory">
    <div><h1>Chats</h1><button onClick={newChat} disabled={selecting}><Plus size={16} /> New Chat</button></div>
    <input type="search" aria-label="Find chats" placeholder="Find a chat or card…" value={query} onChange={e => setQuery(e.target.value)} />
    {matches.map(row => <button key={row.id} data-chat-id={row.id} onClick={row.open}>
      <span><strong>{row.title}</strong><small>{row.detail}</small></span>
      <time dateTime={row.at}>{row.busy ? 'Thinking…' : row.at && new Date(row.at).toLocaleDateString(undefined, { dateStyle: 'medium' })}</time>
      <ChevronRight size={16} />
    </button>)}
    {!matches.length && <p>{rows.length ? 'No matching chats.' : 'No chats yet. Start here or select cards in the gallery.'}</p>}
  </main>;
}
