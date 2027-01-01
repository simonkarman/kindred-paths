'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useChatList } from './chat-list';
import { ChevronRight, Plus } from 'lucide-react';
import type { Workspace } from '@kindred-paths/shared';
import type { CardThread } from '@/core/ai/card-threads';
import { SuggestionDiff } from '../suggestion-diff';
import { CopyChat } from '../copy-chat';
import { ChatScreen } from '../chat-screen';
import { SymbolChanges } from '../symbol-changes';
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
  const { rows, error: listError } = useChatList();
  const router = useRouter();
  const thread = useSearchParams().get('thread');
  const [viewing, setViewing] = useState<CardThread>();
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    setViewing(undefined);
    if (!thread) return;
    const controller = new AbortController();
    void editorRequest<CardThread>('/api/editor/threads?id=' + encodeURIComponent(thread), undefined, controller.signal)
      .then(setViewing).catch(() => { if (!controller.signal.aborted) setError('Could not open this conversation.'); });
    return () => controller.abort();
  }, [thread]);
  if (!directory) return null;
  const { state, newChat, selecting, showChat, resume } = directory;
  if (!state) return <p role="status">Loading chats…</p>;
  const matches = rows.filter(row => (filter === 'All' || row.kind === filter)
    && (row.title + ' ' + row.detail + ' chat:' + row.id).toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="chat-directory">
    <div><h1>Chats</h1><button onClick={newChat} disabled={selecting}><Plus size={16} /> New Chat</button></div>
    <input type="search" aria-label="Find chats" placeholder="Find a chat, card or chat ID…" value={query} onChange={e => setQuery(e.target.value)} />
    <nav aria-label="Filter chats">{['All', 'Card', 'Collection'].map(kind =>
      <button key={kind} aria-pressed={kind === filter} onClick={() => setFilter(kind)}>{kind}</button>)}</nav>
    {matches.map(row => <div key={row.id} className="chat-entry"><button data-chat-id={row.id} onClick={() =>
      row.kind === 'Card' ? router.replace('/chats?thread=' + row.id) : showChat(row.id)}>
      <span><strong>{row.title}</strong><small>{row.kind} · {row.detail}</small></span>
      <time dateTime={row.at}>{row.busy ? 'Thinking…' : row.at && new Date(row.at).toLocaleDateString(undefined, { dateStyle: 'medium' })}</time>
      <ChevronRight size={16} />
    </button><CopyChat id={row.id} compact /></div>)}
    {!matches.length && <p>{rows.length ? 'No matching chats.' : 'No chats yet. Start here or select cards in the gallery.'}</p>}
    {listError && <p role="alert">{listError}</p>}
    {!viewing && error && <p role="alert">{error}</p>}
    {viewing && thread === viewing.id && <ChatScreen collection active={thread} title={viewing.title} close={() => router.replace('/chats')}>
      <section className="saved-thread">
        <div><strong>{viewing.name}</strong>
          <CopyChat id={viewing.id} />
          {viewing.archived ? <small>Archived · Harbor demo</small> : <button onClick={() => void resume(viewing).catch(() => setError('Could not open this card. Its conversation is still available.'))}>
            Continue in editor ↗
          </button>}
        </div>
        {error && <p role="alert">{error}</p>}
        {viewing.turns.map(({ question, result, chosen }, index) => <article key={index}>
          <strong className="ai-result-heading">You</strong>
          <p className="ai-question">{question}</p>
          <strong className="ai-speaker">Kindred</strong>
          <KindredReply text={result.message} sources={result.sources} />
          <SymbolChanges items={result.symbols} />
          <ScryfallSources sources={result.sources} />
          {result.options.map((option, i) => <details key={i}>
            <summary>{option.label}{chosen === i ? ' · Applied to draft' : ''}</summary>
            <KindredReply text={option.reason} />
            {result.before && option.after ? <SuggestionDiff before={result.before} after={option.after} /> : option.patches.map((patch, j) => <div className="ai-field-change" key={j}>
              <span>{patch.property}</span>
              <pre>{typeof patch.value === 'string' ? patch.value : JSON.stringify(patch.value, null, 2) ?? '(removed)'}</pre>
            </div>)}
          </details>)}
        </article>)}
      </section>
    </ChatScreen>}
  </main>;
}
