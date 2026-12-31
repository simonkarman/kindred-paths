'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import type { Workspace } from '@kindred-paths/shared';
import type { ThreadSummary } from '@/core/ai/card-threads';

export const ChatListContext = createContext<Workspace | undefined>(undefined);

export function useChatList() {
  const state = useContext(ChatListContext);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [error, setError] = useState('');
  const enabled = !!state;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetch('/api/editor/threads', { signal: controller.signal, cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error();
      setThreads(await response.json());
    }).catch(() => { if (!controller.signal.aborted) setError('Could not load card conversations.'); });
    return () => controller.abort();
  }, [enabled]);
  if (!state) return { rows: [], error };
  const collections = state.chats.filter(chat => chat.messages.some(m => m.role === 'user')).map(chat => {
    const names = chat.cardIds.map(cid => state.drafts[cid]?.card.faces[0].name || cid).join(', ');
    return {
      id: chat.id, title: chat.title, detail: names || 'All cards',
      kind: 'Collection', at: chat.messages.at(-1)?.at ?? chat.createdAt ?? '', busy: !!chat.busy,
    };
  });
  const cards = threads.map(t => ({
    ...t, kind: 'Card', detail: state.drafts[t.cid]?.card.faces[0].name || t.name, busy: false,
  }));
  return { rows: [...collections, ...cards].sort((a, b) => b.at.localeCompare(a.at)), error };
}

export function RecentChats({ active }: { active?: string }) {
  const { rows, error } = useChatList();
  return <nav className="conversation-list" aria-label="Recent chats">
    <Link href="/chats" className="all-chats">All chats ↗</Link>
    {rows.map(row => <Link key={row.id} href={'/chats?' + (row.kind === 'Card' ? 'thread' : 'chat') + '=' + row.id}
      aria-current={row.id === active ? 'page' : undefined}>
      <strong>{row.title}</strong><small>{row.kind} · {row.detail}</small>
    </Link>)}
    {error && <p>{error}</p>}
    {!error && !rows.length && <p>Conversations appear here after the first message.</p>}
  </nav>;
}
