'use client';
import { KindredReply, ScryfallSources, ToolHelp, Thinking, composerKey } from '../kindred-reply';
import { ChatScreen, ExpandChat, NextMessage } from '../chat-screen';
import { ModelPicker } from '../model-picker';
import { useEffect, useRef, useState } from 'react';
import { Send, Plus, ChevronDown, ChevronUp, X } from 'lucide-react';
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
import { LiveCardPreview } from '../live-card-preview';
import { EditorDialog } from '../editor/dialog';
import { PanelTabs } from '../editor/panel-tabs';
import { editorRequest } from '../editor/editor-host';
import { CardReference, WorkspaceCardImage } from './card-reference';
type Props = {
  workspace: Workspace;
  chat: WorkspaceChat;
  query?: string;
  gathering: boolean;
  selection: string[];
  onChangeCards: () => void;
  onNewChat: () => void;
  selecting: boolean;
  compactWithEditor: boolean;
  onFocusConversation: () => void;
  onDone: () => Promise<void>;
  onCancel?: () => void;
  onClear: () => void;
  pickedNames: Record<string, string>;
  onRemove: (cid: string) => void;
  run: (command: WorkspaceCommand) => Promise<Workspace>;
  send: (input: ChatRequest) => Promise<Workspace>;
  openEditor: (cid: string) => void;
};
export function ChatPanel({
  workspace,
  chat,
  query,
  gathering,
  selection,
  onChangeCards,
  onNewChat,
  selecting,
  compactWithEditor,
  onFocusConversation,
  onDone,
  onCancel,
  onClear,
  pickedNames,
  onRemove,
  run,
  send,
  openEditor: showCard,
}: Props) {
  const [full, setFull] = useState(false);
  const openEditor = (cid: string) => {
    setFull(false);
    showCard(cid);
  };
  const [prompt, setPrompt] = useState(chat.prompt),
    [pendingMessage, setPendingMessage] = useState<{ id: string; text: string }>(),
    [useDrafts, setUseDrafts] = useState(false);
  const [collapsed, setCollapsed] = useState(false),
    [inspecting, setInspecting] = useState<ChatAction>();
  const [renaming, setRenaming] = useState(false),
    [title, setTitle] = useState(chat.title),
    [error, setError] = useState(''),
    [unsent, setUnsent] = useState('');
  const sending = !!pendingMessage;
  const effectiveCollapsed = !full && (collapsed || compactWithEditor);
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
  }, [chat.messages.length, chat.busy, sending, effectiveCollapsed, full]);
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
  // A fast Enter immediately after Done must wait for that exact scope write.
  const committing = useRef<Promise<void> | null>(null);
  const commitSelection = () => {
    committing.current ??= onDone().finally(() => { committing.current = null; });
    return committing.current;
  };
  const submit = async () => {
    if (!prompt.trim() || chat.busy || sending)
      return;
    setCollapsed(false);
    if (compactWithEditor && !full) onFocusConversation();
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
      if (gathering) await commitSelection();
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
  const ids = gathering ? selection : chat.cardIds;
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
      className={`workspace-chat ${hasConversation && !effectiveCollapsed ? 'has-history' : ''}`}
      aria-label="Collection chat"
    >
      <PanelTabs
        tabs={workspace.chats.filter((c) => !c.closed).map((c) => ({ id: c.id, title: c.title }))}
        active={chat.id}
        label="Open chats"
        onSelect={(id) => act({ type: 'panel.select', panel: 'chat', id })}
        onClose={(chatId) => act({ type: 'chat.close', chatId })}
      />
      <div className="chat-surface">
        <div className="chat-heading">
          <button className="chat-title" onClick={() => setRenaming(true)} aria-label="Rename chat">
            {chat.title}
          </button>
          <ToolHelp />
          <span className="muted" aria-live="polite">{ids.length} selected</span>
          {gathering ? (
            <>
              <span className="gathering-label">{full ? 'Exit full screen to pick cards' : 'Tick cards above to include them in this chat'}</span>
              {!!ids.length && <button disabled={selecting} onClick={onClear}>Clear all</button>}
              <button
                className="selection-done"
                onClick={() => void commitSelection().catch((e) => setError(e.message))}
              >
                Done
              </button>
              {onCancel && <button onClick={onCancel}>Cancel</button>}
            </>
          ) : (
            <button className="selection-done" disabled={selecting} onClick={() => { setFull(false); setCollapsed(false); onChangeCards(); }}>Change cards</button>
          )}
          <span className="chat-heading-spacer" />
          {!full && <ExpandChat label="Full screen chat" open={() => { setCollapsed(false); setFull(true); }} />}
          <button onClick={onNewChat} aria-label="New chat">
            <Plus size={15} />
          </button>
          {hasConversation && !full && (
            <button
              onClick={() => {
                if (compactWithEditor) {
                  setCollapsed(false);
                  onFocusConversation();
                } else setCollapsed(!collapsed);
              }}
              aria-label={effectiveCollapsed ? 'Expand conversation' : 'Collapse conversation'}
            >
              {effectiveCollapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          )}
          <button onClick={() => act({ type: 'chat.close', chatId: chat.id })} aria-label="Close chat">
            <X size={15} />
          </button>
        </div>
        {hasConversation && !effectiveCollapsed && (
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
        <div className="chat-composer-row" hidden={collapsed && !gathering}>
          <div className="main-card-strip" aria-label="Main cards">
            {ids.map((cid) => {
              const draft = workspace.drafts[cid];
              const name = draft?.card.faces[0].name ?? pickedNames[cid] ?? cid;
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
                  {gathering && (
                    <button
                      className="remove-main-card"
                      aria-label={`Remove ${name} from selection`}
                      onClick={() => onRemove(cid)}
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="chat-composer">
            <div className="composer-context">
              <span>{gathering ? 'Done or send to confirm selection' : 'Main cards stay with this chat'}</span>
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
            {hasConversation && (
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
            {inspecting.before && (
              <div>
                <h3>Before</h3>
                <pre>{JSON.stringify(inspecting.before, null, 2)}</pre>
              </div>
            )}
            <div>
              <h3>Proposed · unsaved</h3>
              <LiveCardPreview card={inspecting.after} />
              <pre>{JSON.stringify(inspecting.after, null, 2)}</pre>
            </div>
          </div>
        </EditorDialog>
      )}
      {renaming && (
        <EditorDialog title="Rename chat" onClose={() => setRenaming(false)}>
          <input
            aria-label="Chat name"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                act({ type: 'chat.title', chatId: chat.id, title });
                setRenaming(false);
              }
            }}
          />
          <button
            onClick={() => {
              act({ type: 'chat.title', chatId: chat.id, title });
              setRenaming(false);
            }}
          >
            Rename
          </button>
        </EditorDialog>
      )}
    </section>
  );
  return full ? <ChatScreen title={chat.title} close={() => setFull(false)}>{panel}</ChatScreen> : panel;
}
