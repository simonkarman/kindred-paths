'use client';
import { KindredReply, ScryfallSources, ToolHelp, Thinking, composerKey } from '../kindred-reply';
import { ChatScreen, NextMessage } from '../chat-screen';
import { ModelPicker } from '../model-picker';
import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import {
  changedProperties,
  canonical,
  isDraftDirty,
  type Workspace,
  type WorkspaceChat,
  type ChatAction,
  type ChatRequest,
  type WorkspaceCommand,
} from '@kindred-paths/shared';
import { SuggestionDiff } from '../suggestion-diff';
import { LiveCardPreview } from '../live-card-preview';
import { EditorDialog } from '../editor/dialog';
import { editorRequest } from '../editor/editor-host';
import { CardReference, WorkspaceCardImage } from './card-reference';
type Props = {
  workspace: Workspace;
  chat: WorkspaceChat;
  query?: string;
  onChangeCards: () => void;
  close: () => void;
  run: (command: WorkspaceCommand) => Promise<Workspace>;
  send: (input: ChatRequest) => Promise<Workspace>;
  openEditor: (cid: string) => void;
};
export function ChatPanel({
  workspace,
  chat,
  query,
  onChangeCards,
  close,
  run,
  send,
  openEditor,
}: Props) {
  const [prompt, setPrompt] = useState(chat.prompt),
    [pendingMessage, setPendingMessage] = useState<{ id: string; text: string }>(),
    [useDrafts, setUseDrafts] = useState(false);
  const [inspecting, setInspecting] = useState<ChatAction>();
  const [renaming, setRenaming] = useState(false),
    [title, setTitle] = useState(chat.title),
    [renameError, setRenameError] = useState(''),
    [savingTitle, setSavingTitle] = useState(false),
    [error, setError] = useState(''),
    [unsent, setUnsent] = useState('');
  const sending = !!pendingMessage;
  const latestPrompt = useRef(prompt);
  latestPrompt.current = prompt;
  const promptDirty = useRef(false),
    history = useRef<HTMLDivElement>(null);
  const changePrompt = (text: string) => {
    promptDirty.current = true;
    setPrompt(text);
  };
  const backupKey = `kindred:chat-composer:${chat.id}`;
  useEffect(() => {
    try {
      const pending = JSON.parse(sessionStorage.getItem(backupKey + ':pending') ?? 'null') as {
        id: string;
        text: string;
      } | null;
      const accepted = pending && chat.messages.some((m) => m.id === pending.id);
      const backup = sessionStorage.getItem(backupKey);
      const recovered = sessionStorage.getItem(backupKey + ':unsent');
      if (recovered && recovered !== backup && recovered !== chat.prompt) setUnsent(recovered);
      if (accepted) {
        sessionStorage.removeItem(backupKey + ':pending');
        if (backup === pending.text) sessionStorage.removeItem(backupKey);
      } else if (pending && pending.text !== backup && pending.text !== chat.prompt) setUnsent(pending.text);
      if (backup !== null && backup !== chat.prompt && !(accepted && backup === pending.text)) {
        setPrompt(backup);
        promptDirty.current = true;
      }
    } catch {
      /* Unload guard covers unavailable storage. */
    }
    const unload = (e: BeforeUnloadEvent) => {
      if (promptDirty.current) e.preventDefault();
    };
    const recover = () => {
      try {
        const text = sessionStorage.getItem(backupKey + ':unsent');
        if (text && text !== latestPrompt.current) setUnsent(text);
      } catch {
        /* Text remains in backend or memory. */
      }
    };
    window.addEventListener('kindred:composer-recovery', recover);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('kindred:composer-recovery', recover);
    };
  }, [backupKey]);
  useEffect(() => {
    if (!promptDirty.current) return;
    try {
      sessionStorage.setItem(backupKey, prompt);
    } catch {
      /* Unload guard retains pending text. */
    }
  }, [prompt, backupKey]);
  useEffect(() => {
    try {
      if (unsent) sessionStorage.setItem(backupKey + ':unsent', unsent);
    } catch {
      /* Composer backup is best-effort when storage is unavailable. */
    }
  }, [unsent, backupKey]);
  const act = (command: WorkspaceCommand) => void run(command).catch((e) => setError(e.message));
  useEffect(() => {
    if (!sending && !promptDirty.current) setPrompt(chat.prompt);
  }, [chat.prompt, sending]);
  useEffect(() => {
    const panel = history.current;
    if (!panel) return;
    const last = panel.lastElementChild;
    // Show the start of a long reply, including the first card preview.
    if (last instanceof HTMLElement && last.matches('.assistant') && last.offsetHeight > panel.clientHeight)
      panel.scrollTop += last.getBoundingClientRect().top - panel.getBoundingClientRect().top - 8;
    else panel.scrollTop = panel.scrollHeight;
  }, [chat.messages.length, chat.busy, sending]);
  useEffect(() => {
    if (!promptDirty.current) return;
    const timer = setTimeout(() => {
      void run({ type: 'chat.prompt', chatId: chat.id, prompt })
        .then(() => {
          if (latestPrompt.current === prompt) {
            promptDirty.current = false;
            try {
              if (sessionStorage.getItem(backupKey) === prompt) sessionStorage.removeItem(backupKey);
            } catch {
              /* Optional backup. */
            }
          }
        })
        .catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(timer);
  }, [prompt, chat.id, run, backupKey]);
  const submit = async () => {
    if (!prompt.trim() || chat.busy || sending)
      return;
    setError('');
    const text = prompt,
      requestId = crypto.randomUUID();
    setPendingMessage({ id: requestId, text });
    try {
      try {
        sessionStorage.setItem(backupKey + ':pending', JSON.stringify({ id: requestId, text }));
        sessionStorage.setItem(backupKey, text);
      } catch {
        /* Backend prompt remains available after acceptance. */
      }
      promptDirty.current = false;
      setPrompt('');
      await send({ chatId: chat.id, requestId, model: chat.model ?? null, previousPrompt: chat.prompt, prompt: text, query, useDrafts });
      try {
        const pending = JSON.parse(sessionStorage.getItem(backupKey + ':pending') ?? 'null');
        if (pending?.id === requestId) sessionStorage.removeItem(backupKey + ':pending');
        if (sessionStorage.getItem(backupKey) === text) sessionStorage.removeItem(backupKey);
        if (sessionStorage.getItem(backupKey + ':unsent') === text)
          sessionStorage.removeItem(backupKey + ':unsent');
      } catch {
        /* Optional backup. */
      }
    } catch (e) {
      setError((e as Error).message);
      const stored = await editorRequest<Workspace>('/api/workspace').catch(() => undefined);
      try {
        const pending = JSON.parse(sessionStorage.getItem(backupKey + ':pending') ?? 'null');
        if (pending?.id === requestId) sessionStorage.removeItem(backupKey + ':pending');
      } catch {
        /* Recovery is retained below. */
      }
      if (!stored?.chats.find((c) => c.id === chat.id)?.messages.some((m) => m.id === requestId)) {
        try {
          sessionStorage.setItem(backupKey + ':unsent', text);
          window.dispatchEvent(new Event('kindred:composer-recovery'));
        } catch {
          /* Current component also retains this message below. */
        }
        if (!latestPrompt.current.trim()) {
          setPrompt(text);
          promptDirty.current = true;
        } else if (latestPrompt.current !== text) {
          setUnsent(text);
          try {
            sessionStorage.setItem(backupKey + ':unsent', text);
          } catch {
            /* Retained in memory. */
          }
        }
      }
    } finally {
      setPendingMessage(undefined);
    }
  };
  const ids = chat.cardIds;
  const hasConversation = sending || chat.messages.some((m) => m.role === 'user');
  const status = (action: ChatAction) => {
    if (action.status !== 'applied') return action.status;
    const draft = workspace.drafts[action.cid];
    if (!draft || canonical(draft.card) !== canonical(action.after)) return 'Changed later';
    if (action.kind === 'delete')
      return draft && isDraftDirty(draft) ? 'Pending deletion' : 'Deleted by this chat';
    return draft && isDraftDirty(draft) ? 'Applied · unsaved' : 'Saved';
  };
  const panel = (
    <section
      className={`workspace-chat ${hasConversation ? 'has-history' : ''}`}
      aria-label="Collection chat"
    >
      <div className="chat-surface">
        <div className="chat-heading">
          <ToolHelp />
          <span className="muted" aria-live="polite">{ids.length} selected</span>
          <button className="selection-done" onClick={onChangeCards}>Change cards</button>
          <span className="chat-heading-spacer" />
          <button onClick={() => { setTitle(chat.title); setRenameError(''); setRenaming(true); }}>Rename chat</button>
        </div>
        {!hasConversation && <div className="conversation-intro">
          <h2>{ids.length ? 'What would you like to explore?' : 'Ask about your collection'}</h2>
          <p>{ids.length ? 'Compare these cards, check wording or request edits. Review each proposal before applying it.'
            : 'Ask for research or a new design. Choose cards to request changes to existing ones.'}</p>
        </div>}
        {hasConversation && (
          <div className="chat-history" ref={history}>
            {chat.messages.map((message) => (
              <article key={message.id} className={`chat-message ${message.role}`}>
                <span className="message-speaker">
                  {message.role === 'user' ? 'You' : message.role === 'assistant' ? 'Kindred' : 'Context'}
                </span>
                <div className="message-content">
                  {message.blocks.map((block, i) =>
                    block.type === 'text' ? (
                      message.role === 'assistant' ? <KindredReply key={i} text={block.text} sources={message.sources} /> : <p key={i}>{block.text}</p>
                    ) : (
                      <CardReference
                        key={i}
                        block={block}
                        draft={workspace.drafts[block.cid]}
                        onOpen={openEditor}
                      />
                    ),
                  )}
                  <ScryfallSources sources={message.sources} />
                  {message.context && (
                    <details className="request-context">
                      <summary>
                        {message.context.model && [message.context.model, ' · ']}{message.context.cardIds.length} main {message.context.cardIds.length === 1 ? 'card' : 'cards'} ·{' '}
                        {message.context.useDrafts ? 'current drafts' : 'saved versions'}
                        {message.context.query ? ' · search included as reference' : ''}
                      </summary>
                      <p>
                        {message.context.cardIds.join(', ') || 'No existing edit targets'}
                        {message.context.query && ` · Search: ${message.context.query}`}
                      </p>
                    </details>
                  )}
                  {message.documents?.length ? (
                    <p className="loaded-documents">Read set notes: {message.documents.join(', ')}</p>
                  ) : null}
                  {message.actionIds?.map((id) => {
                    const action = chat.actions.find((a) => a.id === id)!;
                    const draft = workspace.drafts[action.cid];
                    return (
                      <div className="chat-change" key={id} data-action-status={action.status}>
                        <div>
                          <strong>{action.after.faces[0].name}</strong>{' '}
                          <span className="change-badge">
                            {action.kind === 'create'
                              ? 'Create'
                              : action.kind === 'delete'
                                ? 'Remove'
                                : changedProperties(action.before!, action.after).join(', ')}
                          </span>
                          <span className="action-status">{status(action)}</span>
                        </div>
                        <KindredReply text={action.reason} />
                        {action.before && action.status === 'proposed' &&
                          <SuggestionDiff before={action.before} after={action.after} />}
                        {action.warning && action.status === 'conflict' && (
                          <p role="alert">{action.warning}</p>
                        )}
                        <div className="change-controls">
                          <button onClick={() => setInspecting(action)}>Review</button>
                          {action.status === 'proposed' && (
                            <button
                              className="primary-text"
                              onClick={() => act({ type: 'proposal.apply', chatId: chat.id, actionId: id })}
                            >
                              Apply to draft
                            </button>
                          )}
                          {['proposed', 'conflict'].includes(action.status) && (
                            <button
                              onClick={() => act({ type: 'proposal.reject', chatId: chat.id, actionId: id })}
                            >
                              Keep unchanged
                            </button>
                          )}
                          {action.status === 'conflict' && (
                            <button
                              onClick={() => {
                                setUseDrafts(true);
                                setPrompt('Please try my last request again using the current drafts.');
                                promptDirty.current = true;
                              }}
                            >
                              Use current drafts
                            </button>
                          )}
                          {action.status === 'applied' && (
                            <>
                              <button onClick={() => openEditor(action.cid)}>Open editor</button>
                              {draft && isDraftDirty(draft) && (
                                <button
                                  onClick={() =>
                                    act({
                                      type: 'draft.save',
                                      cid: action.cid,
                                      expectedRevision: draft.revision,
                                    })
                                  }
                                >
                                  Save card
                                </button>
                              )}
                              <button
                                onClick={() => act({ type: 'action.undo', chatId: chat.id, actionId: id })}
                              >
                                {action.kind === 'delete' ? 'Restore' : 'Undo'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {message.status === 'failed' && (
                    <p role="alert">
                      {message.error}{' '}
                      <button
                        onClick={() => {
                          setPrompt(
                            message.blocks
                              .filter((b) => b.type === 'text')
                              .map((b) => b.text)
                              .join('\n'),
                          );
                          promptDirty.current = true;
                        }}
                      >
                        Retry message
                      </button>
                    </p>
                  )}
                </div>
              </article>
            ))}
            {pendingMessage && !chat.messages.some(message => message.id === pendingMessage.id) && (
              <article className="chat-message user">
                <span className="message-speaker">You</span>
                <div className="message-content"><p>{pendingMessage.text}</p></div>
              </article>
            )}
            {(chat.busy || sending) && <Thinking />}
          </div>
        )}
        <div className="chat-composer-row">
          <div className="main-card-strip" aria-label="Main cards">
            {ids.map((cid) => {
              const draft = workspace.drafts[cid];
              const name = draft?.card.faces[0].name ?? cid;
              return (
                <div className="main-card" key={cid}>
                  <span className="picked-name">{name}</span>
                  <div className="main-card-visual">
                    <WorkspaceCardImage cid={cid} draft={draft} />
                  </div>
                  <button
                    className="open-main-card"
                    onClick={() => openEditor(cid)}
                    title={`${name}${workspace.origins[cid] === chat.id ? ' · Created here' : ''} · open editor`}
                    aria-label={`Edit selected ${name}`}
                  />
                  {workspace.origins[cid] === chat.id && (
                    <span className="origin-badge" title="Created in this chat">
                      +
                    </span>
                  )}
                  {draft && isDraftDirty(draft) && <span className="main-card-dirty" title="Unsaved draft" />}
                </div>
              );
            })}
          </div>
          <div className="chat-composer">
            <div className="composer-context">
              <span>{ids.length ? 'Only selected cards can be edited' : 'No cards selected'}</span>
              <span title={query}>
                {query
                  ? `Search: ${query} · only used when you refer to it`
                  : 'Can explore the whole collection and read set notes'}
              </span>
            </div>
            {(sending || chat.busy) && <NextMessage />}
            <div className="chat-input-row">
              <textarea
                aria-label="Message Kindred"
                rows={1}
                onBlur={() => {
                  if (promptDirty.current) act({ type: 'chat.prompt', chatId: chat.id, prompt });
                }}
                value={prompt}
                onChange={event => changePrompt(event.target.value)}
                placeholder={
                  ids.length
                    ? `Ask about ${ids.length === 1 ? 'this card' : `these ${ids.length} cards`}…`
                    : 'Ask about the collection, or create a card…'
                }
                title="Enter sends · ⌘/Ctrl + Enter adds a line"
                onKeyDown={event => composerKey(event, submit, changePrompt)}
              />
              <ModelPicker label="Chat model" value={chat.model}
                onChange={model => act({ type: 'chat.model', chatId: chat.id, model: model ?? null })} />
              <button
                className="chat-send"
                aria-label="Send message"
                disabled={!prompt.trim() || !!chat.busy || sending}
                onClick={() => void submit()}
              >
                <Send size={17} />
              </button>
            </div>
            {!!ids.length && (
              <label className="use-drafts">
                <input type="checkbox" checked={useDrafts} onChange={(e) => setUseDrafts(e.target.checked)} />{' '}
                Use current drafts for this request
              </label>
            )}
            {unsent && (
              <button
                onClick={() => {
                  setPrompt((p) => (p ? p + '\n' + unsent : unsent));
                  promptDirty.current = true;
                  try {
                    if (sessionStorage.getItem(backupKey + ':unsent') === unsent)
                      sessionStorage.removeItem(backupKey + ':unsent');
                  } catch {
                    /* Optional backup. */
                  }
                  setUnsent('');
                }}
              >
                Append unsent message
              </button>
            )}
            {error && (
              <p className="workspace-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      </div>
      {inspecting && (
        <EditorDialog title="Review proposed change" wide onClose={() => setInspecting(undefined)}>
          <KindredReply text={inspecting.reason} />
          <div className="proposal-comparison">
            <div>
              <h3>{inspecting.before ? 'Changes to review' : 'New card'}</h3>
              {inspecting.before
                ? <SuggestionDiff before={inspecting.before} after={inspecting.after} />
                : <pre>{JSON.stringify(inspecting.after, null, 2)}</pre>}
            </div>
            <div>
              <h3>Proposed · unsaved</h3>
              <LiveCardPreview card={inspecting.after} />
            </div>
          </div>
        </EditorDialog>
      )}
      {renaming && (
        <EditorDialog title="Rename chat" initialFocus="name" onClose={() => !savingTitle && setRenaming(false)}>
          <form className="rename-chat" onSubmit={async (event) => {
            event.preventDefault();
            if (!title.trim() || savingTitle || title.trim() === chat.title) return;
            setSavingTitle(true);
            try {
              await run({ type: 'chat.title', chatId: chat.id, title: title.trim() });
              setRenaming(false);
            } catch (e) {
              setRenameError((e as Error).message);
            } finally {
              setSavingTitle(false);
            }
          }}>
            <label>
              Chat name
              <input
                data-dialog-field="name"
                value={title}
                maxLength={80}
                required
                disabled={savingTitle}
                onFocus={e => e.currentTarget.select()}
                onChange={e => { setTitle(e.target.value); setRenameError(''); }}
              />
            </label>
            {renameError && <p role="alert">{renameError}</p>}
            <div>
              <button type="button" disabled={savingTitle} onClick={() => setRenaming(false)}>Cancel</button>
              <button className="save-button" disabled={savingTitle || !title.trim() || title.trim() === chat.title}>
                {savingTitle ? 'Renaming…' : 'Rename'}
              </button>
            </div>
          </form>
        </EditorDialog>
      )}
    </section>
  );
  const exit = () => {
    // Escape can unmount the textarea before blur or the debounced save.
    if (promptDirty.current) act({ type: 'chat.prompt', chatId: chat.id, prompt: latestPrompt.current });
    close();
  };
  return <ChatScreen active={chat.id} title={chat.title} close={exit} collection>{panel}</ChatScreen>;
}
