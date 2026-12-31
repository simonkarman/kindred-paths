'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import type { Workspace } from '@kindred-paths/shared';
import type { CardThread, ThreadSummary } from '@/core/ai/card-threads';
import { ChatScreen } from '../chat-screen';
import { KindredReply, ScryfallSources } from '../kindred-reply';
import { editorRequest } from '../editor/editor-host';

type Directory = {
  state?: Workspace;
  showChat: (id: string) => void;
  newChat: () => void;
  selecting: boolean;
  resume: (thread: CardThread) => Promise<void>;
};
export const ChatDirectoryContext = createContext<Directory | null>(null);

export function ChatDirectory() {
  const directory = useContext(ChatDirectoryContext);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [viewing, setViewing] = useState<CardThread>();
  const [error, setError] = useState('');
  const enabled = !!directory;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void editorRequest<ThreadSummary[]>('/api/editor/threads', undefined, controller.signal)
      .then(setThreads).catch(() => { if (!controller.signal.aborted) setError('Could not load card conversations.'); });
    return () => controller.abort();
  }, [enabled]);
  if (!directory) return null;
  const { state, newChat, selecting, showChat, resume } = directory;
  if (!state) return <p role="status">Loading chats…</p>;
  const inspect = (id: string) => {
    setError('');
    void editorRequest<CardThread>('/api/editor/threads?id=' + encodeURIComponent(id))
      .then(setViewing).catch(() => setError('Could not open this conversation.'));
  };
  const collections = state.chats.map(chat => {
    const names = chat.cardIds.map(cid => state.drafts[cid]?.card.faces[0].name || cid).join(', ');
    return {
      id: chat.id, title: chat.title, detail: names || 'All cards', open: () => showChat(chat.id),
      kind: 'Collection', at: chat.messages.at(-1)?.at ?? chat.createdAt ?? '', busy: !!chat.busy,
    };
  });
  const cards = threads.map(t => ({
    ...t, kind: 'Card', detail: state.drafts[t.cid]?.card.faces[0].name || t.name, open: () => inspect(t.id), busy: false,
  }));
  const rows = [...collections, ...cards].sort((a, b) => b.at.localeCompare(a.at));
  const matches = rows.filter(row => (filter === 'All' || row.kind === filter)
    && (row.title + ' ' + row.detail).toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="chat-directory">
    <div><h1>Chats</h1><button onClick={newChat} disabled={selecting}><Plus size={16} /> New Chat</button></div>
    <input type="search" aria-label="Find chats" placeholder="Find a chat or card…" value={query} onChange={e => setQuery(e.target.value)} />
    <nav aria-label="Filter chats">{['All', 'Card', 'Collection'].map(kind =>
      <button key={kind} aria-pressed={kind === filter} onClick={() => setFilter(kind)}>{kind}</button>)}</nav>
    {matches.map(row => <button key={row.id} data-chat-id={row.id} onClick={row.open}>
      <span><strong>{row.title}</strong><small>{row.kind} · {row.detail}</small></span>
      <time dateTime={row.at}>{row.busy ? 'Thinking…' : row.at && new Date(row.at).toLocaleDateString(undefined, { dateStyle: 'medium' })}</time>
      <ChevronRight size={16} />
    </button>)}
    {!matches.length && <p>{rows.length ? 'No matching chats.' : 'No chats yet. Start here or select cards in the gallery.'}</p>}
    {!viewing && error && <p role="alert">{error}</p>}
    {viewing && <ChatScreen collection title={viewing.title} close={() => { setViewing(undefined); setError(''); }}>
      <section className="saved-thread">
        <div><strong>{viewing.name}</strong>
          <button onClick={() => void resume(viewing).catch(() => setError('Could not open this card. Its conversation is still available.'))}>
            Continue in editor ↗
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {viewing.turns.map(({ question, result, chosen }, index) => <article key={index}>
          <strong className="ai-result-heading">You</strong>
          <p className="ai-question">{question}</p>
          <strong className="ai-speaker">Kindred</strong>
          <KindredReply text={result.message} sources={result.sources} />
          <ScryfallSources sources={result.sources} />
          {result.options.map((option, i) => <details key={i}>
            <summary>{option.label}{chosen === i ? ' · Applied to draft' : ''}</summary>
            <KindredReply text={option.reason} />
            {option.patches.map((patch, j) => <div className="ai-field-change" key={j}>
              <span>{patch.property}</span>
              <pre>{typeof patch.value === 'string' ? patch.value : JSON.stringify(patch.value, null, 2) ?? '(removed)'}</pre>
            </div>)}
          </details>)}
        </article>)}
      </section>
    </ChatScreen>}
  </main>;
}
