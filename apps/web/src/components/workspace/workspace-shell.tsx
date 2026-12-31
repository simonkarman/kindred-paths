'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { SiteHeader } from '../site-header';
import { MessagesSquare, MessageSquare, Plus, History, PanelRightClose, PanelRightOpen } from 'lucide-react';
import {
  isDraftDirty,
  type DraftSession,
  type RecentChanges,
  type Workspace,
  type WorkspaceCommand,
} from '@kindred-paths/shared';
import { IS_STATIC_EXPORT } from '@/lib/asset-path';
import type { CardThreads } from '../editor/card-conversation';
import { CreateCard } from '../editor/create-card';
import { CardEditor } from '../editor/card-editor';
import { PanelTabs } from '../editor/panel-tabs';
import { EditorDialog } from '../editor/dialog';
import { editorRequest } from '../editor/editor-host';
import { CollectionContext, useWorkspaceModel } from './model';
import { ChatPanel } from './chat-panel';
import './workspace.css';
import '../editor/editor.css';

export function WorkspaceShell({ children, demo }: { children: React.ReactNode; demo?: string }) {
  const [creating, setCreating] = useState(false);
  const [threads] = useState<CardThreads>(() => new Map());
  const pathname = usePathname(),
    params = useSearchParams(),
    router = useRouter();
  const isolated = ['/editor', '/renderer-lab'].includes(pathname),
    enabled = !IS_STATIC_EXPORT;
  const model = useWorkspaceModel(enabled),
    { state, current, run } = model;
  const [editingSelection, setEditingSelection] = useState<{
    chatId: string;
    ids: string[];
    revision: number;
  }>();
  const [closing, setClosing] = useState<{ cid: string; revision: number }>(),
    [saving, setSaving] = useState(false);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px), (max-height: 760px)');
    const update = () => setCompact(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const [remoteComparison, setRemoteComparison] = useState<Workspace>();
  const [editorHidden, setEditorHidden] = useState(false),
    [historyOpen, setHistoryOpen] = useState(false);
  const [recent, setRecent] = useState<RecentChanges>(),
    [recentOpen, setRecentOpen] = useState(false);
  useEffect(() => {
    if (!recentOpen) return;
    const controller = new AbortController();
    setRecent(undefined);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    void editorRequest<RecentChanges>('/api/workspace/recent', undefined, signal)
      .then(data => { if (!controller.signal.aborted) setRecent(data); })
      .catch(() => {
        if (!controller.signal.aborted) setRecent({ head: null, changes: [],
          error: 'Could not load Git changes. Close this dialog and try again.' });
      });
    return () => controller.abort();
  }, [recentOpen]);
  const [comparison, setComparison] = useState<{
    cid: string;
    draftRevision: number;
    card: DraftSession['card'];
    version: string;
  }>();
  const chat = state?.chats.find((c) => c.id === state.activeChat && !c.closed);
  // Keep the first chat selection responsive while its writes are serialized.
  type Toggle = { chatId: string; cid: string; selected: boolean };
  const [pendingToggles, setPendingToggles] = useState<Toggle[]>([]);
  const [pickedNames, setPickedNames] = useState<Record<string, string>>({});
  const [finished, setFinished] = useState<string[]>([]);
  const started = !!chat?.messages.some((m) => m.role === 'user');
  const gathering = !!chat && ((!started && !finished.includes(chat.id)) || editingSelection?.chatId === chat.id);
  const selecting = !!chat && pendingToggles.some(toggle => toggle.chatId === chat.id);
  const selectedIds = useMemo(() => {
    if (editingSelection && editingSelection.chatId === chat?.id) return editingSelection.ids;
    const ids = new Set(chat?.cardIds);
    for (const toggle of pendingToggles) {
      if (toggle.chatId !== chat?.id) continue;
      if (toggle.selected) ids.add(toggle.cid);
      else ids.delete(toggle.cid);
    }
    return [...ids];
  }, [chat?.id, chat?.cardIds, editingSelection, pendingToggles]);
  const runAndRefresh = useCallback(
    async (command: WorkspaceCommand) => {
      const next = await run(command);
      if (command.type === 'draft.save') router.refresh();
      return next;
    },
    [run, router],
  );
  const act = useCallback(
    (command: WorkspaceCommand) => {
      void run(command).catch(() => {});
    },
    [run],
  );
  const [faceRequest, setFaceRequest] = useState<{ cid: string; index: number }>();
  const browsing = pathname === '/' || pathname === '/search';
  const [lastSearch, setLastSearch] = useState('/');
  useEffect(() => {
    if (browsing) setLastSearch(pathname + (params.size ? '?' + params.toString() : ''));
  }, [browsing, pathname, params]);
  const activeEditor = editorHidden || !browsing ? undefined : state?.activeEditor ?? undefined;
  const showEditor = useCallback(() => {
    setEditorHidden(false);
    if (pathname.startsWith('/card/')) router.replace(lastSearch);
    else if (!browsing) router.push(lastSearch);
  }, [browsing, pathname, lastSearch, router]);
  const openEditor = useCallback(
    (cid?: string, clone?: boolean, face?: number) => {
      if (cid && !clone && face !== undefined) setFaceRequest({ cid, index: face });
      void run({ type: 'editor.open', cid, clone }).then(showEditor).catch(() => {
        if (pathname.startsWith('/card/')) router.replace(lastSearch);
      });
    },
    [run, showEditor, pathname, router, lastSearch],
  );
  const newChat = useCallback(() => {
    if (window.matchMedia('(max-width: 760px)').matches) setEditorHidden(true);
    if (!browsing && !pathname.startsWith('/card/')) router.push(lastSearch);
    setEditingSelection(undefined);
    act({ type: 'chat.create' });
  }, [act, browsing, pathname, router, lastSearch]);
  const chooseCards = useCallback(() => {
    if (!chat) return newChat();
    if (window.matchMedia('(max-width: 760px)').matches) setEditorHidden(true);
    if (!browsing && !pathname.startsWith('/card/')) router.push(lastSearch);
    if (!gathering)
      setEditingSelection({ chatId: chat.id, ids: [...chat.cardIds], revision: chat.scopeRevision });
  }, [chat, gathering, newChat, browsing, pathname, router, lastSearch]);
  const toggleSelection = useCallback(
    (cid: string, name?: string) => {
      if (name) setPickedNames(names => ({ ...names, [cid]: name }));
      const active = current.current?.chats.find((c) => c.id === current.current?.activeChat);
      if (!active) return;
      if (editingSelection?.chatId === active.id)
        setEditingSelection(
          (s) => s && { ...s, ids: s.ids.includes(cid) ? s.ids.filter((id) => id !== cid) : [...s.ids, cid] },
        );
      else {
        const toggle = { chatId: active.id, cid, selected: !selectedIds.includes(cid) };
        setPendingToggles(items => [...items, toggle]);
        void run({ type: 'chat.toggle', ...toggle }).catch(() => {}).finally(() => {
          setPendingToggles(items => items.filter(item => item !== toggle));
        });
      }
    },
    [current, editingSelection, run, selectedIds],
  );
  const collectionActions = useMemo(
    () =>
      enabled && !isolated
        ? {
          activeEditor,
          openEditor,
          chooseCards,
          gathering,
          selectedIds,
          toggleSelection,
        }
        : null,
    [enabled, isolated, activeEditor, openEditor, chooseCards, gathering, selectedIds, toggleSelection],
  );
  const doneSelection = async () => {
    if (editingSelection && editingSelection.chatId === chat?.id) {
      await run({
        type: 'chat.scope',
        chatId: editingSelection.chatId,
        cardIds: editingSelection.ids,
        expectedScopeRevision: editingSelection.revision,
      });
      setEditingSelection(undefined);
    }
    if (chat && !started) setFinished(ids => [...new Set([...ids, chat.id])]);
  };
  const close = (cid: string) => {
    const draft = current.current?.drafts[cid];
    if (!draft) return;
    if (isDraftDirty(draft)) setClosing({ cid, revision: draft.revision });
    else act({ type: 'editor.close', cid, expectedRevision: draft.revision });
  };
  const save = async (cid: string) => {
    const draft = current.current?.drafts[cid];
    if (!draft) return;
    setSaving(true);
    try {
      await run({ type: 'draft.save', cid, expectedRevision: draft.revision });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };
  const compare = async (cid: string) => {
    try {
      const saved = await editorRequest<{ card: DraftSession['card']; version: string }>(
        `/api/editor/card/${cid}`,
      );
      setComparison({ cid, draftRevision: current.current!.drafts[cid].revision, ...saved });
    } catch (e) {
      model.setError((e as Error).message);
    }
  };
  const rebase = async (keepDraft: boolean) => {
    if (!comparison) return;
    await run({
      type: 'draft.rebase',
      cid: comparison.cid,
      expectedRevision: comparison.draftRevision,
      expectedDiskVersion: comparison.version,
      keepDraft,
    });
    setComparison(undefined);
  };
  const active = state?.activeEditor && state.drafts[state.activeEditor];
  if (IS_STATIC_EXPORT)
    return (
      <>
        <SiteHeader demo={demo} />
        {children}
      </>
    );
  const hasEditor = !!active && !!activeEditor && !isolated;
  return (
    <CollectionContext.Provider value={collectionActions}>
      <SiteHeader demo={demo} onHome={() => setEditorHidden(true)} actions={!isolated && (<>
        <span className="sr-only" role="status">
          {!state ? 'Opening workspace…' : model.syncing ? 'Syncing draft…' : 'Drafts up to date'}
        </span>
        <div className="workspace-tools">
          <button title="Create card" aria-label="Create" onClick={() => setCreating(true)}>
            <Plus size={16} /> <span>Create</span>
          </button>
          <button title="New chat" aria-label="New chat" onClick={newChat}>
            <MessageSquare size={15} /> <span>New chat</span>
          </button>
          <button aria-label="Recent changes" title="Recent changes"
            onClick={() => {
              setRecentOpen(true);
            }}
          >
            <History size={16} /> <span>Recent changes</span>
          </button>
          <button aria-label="Chats" title="Chat history" onClick={() => setHistoryOpen(true)}><MessagesSquare size={16} /><span>Chats</span></button>
          {state?.editors.length ? (
            <button
              onClick={() => hasEditor ? setEditorHidden(true) : showEditor()}
              aria-label={hasEditor ? 'Hide editors' : 'Show editors'}
            >
              {!hasEditor ? <PanelRightOpen size={15} /> : <PanelRightClose size={15} />}
              <span>{state.editors.length}</span>
            </button>
          ) : null}
        </div>
      </>)} />
      {isolated ? (
        children
      ) : (
        <div
          className={`workspace-shell ${hasEditor ? 'with-editor' : ''} ${browsing ? 'searching' : ''}`}
          data-workspace-revision={state?.revision}
        >
          {model.error && (
            <div className="workspace-error" role="alert">
              {model.error}
              {model.localConflict && (
                <>
                  <button
                    onClick={() => {
                      const a = document.createElement('a'),
                        url = URL.createObjectURL(
                          new Blob([JSON.stringify(current.current?.drafts, null, 2)], {
                            type: 'application/json',
                          }),
                        );
                      a.href = url;
                      a.download = 'kindred-local-drafts.json';
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                  >
                    Download local drafts
                  </button>
                  <button
                    onClick={() =>
                      void editorRequest<Workspace>('/api/workspace')
                        .then(setRemoteComparison)
                        .catch((e) => model.setError(e.message))
                    }
                  >
                    Compare workspace drafts
                  </button>
                </>
              )}
              <button onClick={() => model.setError('')} aria-label="Dismiss workspace error">
                ×
              </button>
            </div>
          )}
          <div className="workspace-middle">
            <div className="workspace-collection">{children}</div>
            {hasEditor && active && state && (
              <aside className="workspace-editor" aria-label="Card editors">
                <PanelTabs
                  label="Open editors"
                  tabs={state.editors.map((cid) => ({
                    id: cid,
                    title: state.drafts[cid].card.faces[0].name || 'Untitled',
                    dirty: isDraftDirty(state.drafts[cid]),
                  }))}
                  active={active.card.cid}
                  onSelect={(id) => act({ type: 'panel.select', panel: 'editor', id })}
                  onClose={close}
                />
                <CardEditor threads={threads}
                  key={active.card.cid}
                  faceRequest={faceRequest?.cid === active.card.cid ? faceRequest : undefined}
                  state={active}
                  onChange={(command) => model.change(active.card.cid, command)}
                  onSave={() => save(active.card.cid)}
                  onNew={() => setCreating(true)}
                  onClone={() => openEditor(active.card.cid, true)}
                  onClose={() => close(active.card.cid)}
                  onCompare={() => void compare(active.card.cid)}
                  saving={saving}
                  saveError={model.error}
                />
              </aside>
            )}
          </div>
          {chat && state && (
            <ChatPanel
              key={chat.id}
              workspace={state}
              chat={chat}
              query={browsing ? (params.get('q') ?? '') : undefined}
              gathering={gathering}
              compactWithEditor={compact && hasEditor}
              onFocusConversation={() => setEditorHidden(true)}
              selection={selectedIds}
              onNewChat={newChat}
              onChangeCards={chooseCards}
              pickedNames={pickedNames}
              selecting={selecting}
              onClear={() => {
                if (editingSelection?.chatId === chat.id) setEditingSelection({ ...editingSelection, ids: [] });
                else act({ type: 'chat.scope', chatId: chat.id, cardIds: [], expectedScopeRevision: chat.scopeRevision });
              }}
              onDone={doneSelection}
              onCancel={editingSelection?.chatId === chat.id ? () => setEditingSelection(undefined) : undefined}
              onRemove={toggleSelection}
              run={runAndRefresh}
              send={model.send}
              openEditor={openEditor}
            />
          )}
        </div>
      )}
      {creating && <CreateCard close={() => setCreating(false)} create={async setup => {
        await run({ type: 'editor.open', setup });
        showEditor();
      }} />}
      {closing && state?.drafts[closing.cid] && (
        <EditorDialog title="Unsaved card" onClose={() => setClosing(undefined)}>
          <p>
            {state.drafts[closing.cid].card.faces[0].name} has unsaved changes shared by its editors and
            chats.
          </p>
          <div className="close-options">
            <button onClick={() => setClosing(undefined)}>Keep editing</button>
            <button className="discard" disabled={saving}
              onClick={() =>
                void run({
                  type: 'editor.close',
                  cid: closing.cid,
                  expectedRevision: closing.revision,
                  discard: true,
                })
                  .then(() => setClosing(undefined))
                  .catch(() => {})
              }
            >
              Discard
            </button>
            <button disabled={saving}
              onClick={() =>
                void save(closing.cid)
                  .then(async () => {
                    const latest = current.current?.drafts[closing.cid];
                    if (!latest || isDraftDirty(latest)) return;
                    await run({ type: 'editor.close', cid: closing.cid, expectedRevision: latest.revision });
                    setClosing(undefined);
                  })
                  .catch(() => {})
              }
            >
              Save and close
            </button>
          </div>
        </EditorDialog>
      )}
      {comparison && (
        <EditorDialog title="Compare saved version" wide onClose={() => setComparison(undefined)}>
          <div className="proposal-comparison">
            <div>
              <h3>Saved</h3>
              <pre>{JSON.stringify(comparison.card, null, 2)}</pre>
            </div>
            <div>
              <h3>Your draft</h3>
              <pre>{JSON.stringify(state?.drafts[comparison.cid].card, null, 2)}</pre>
            </div>
          </div>
          <div className="close-options">
            <button onClick={() => setComparison(undefined)}>Keep editing</button>
            <button onClick={() => void rebase(false).catch(() => {})}>Load saved version</button>
            <button onClick={() => void rebase(true).catch(() => {})}>Keep my draft over this version</button>
          </div>
        </EditorDialog>
      )}
      {historyOpen && (
        <EditorDialog title="Chat history" onClose={() => setHistoryOpen(false)}>
          <div className="chat-history-list">
            {state?.chats.map((c) => (
              <button
                key={c.id}
                onClick={() =>
                  void run({ type: 'chat.reopen', chatId: c.id })
                    .then(() => setHistoryOpen(false))
                    .catch(() => {})
                }
              >
                <strong>{c.title}</strong>
                <span>
                  {c.messages.filter((m) => m.role === 'user').length} messages · {c.cardIds.length} main
                  cards {c.busy ? '· thinking' : ''}
                </span>
              </button>
            ))}
            {!state?.chats.length && <p>No conversations yet.</p>}
          </div>
        </EditorDialog>
      )}
      {recentOpen && (
        <EditorDialog title="Recent collection changes" wide onClose={() => setRecentOpen(false)}>
          <p>
            Saved cards compared with the last commit{recent?.head ? ` · ${recent.head.slice(0, 8)}` : ''}.
            Revert loads a draft. Save updates the card file.
          </p>
          {!recent && <p role="status">Reading Git…</p>}
          {recent?.error && <p role="alert">{recent.error}</p>}
          <div className="recent-list">
            {recent?.changes.map((change) => (
              <div key={change.cid}>
                <div>
                  <strong>{change.name}</strong>
                  <span>
                    {change.status} · {change.properties.join(', ')}
                  </span>
                </div>
                <button
                  onClick={() => {
                    openEditor(change.cid);
                    setRecentOpen(false);
                  }}
                >
                  Edit
                </button>
                <button
                  onClick={() => {
                    const draft = current.current?.drafts[change.cid];
                    if (
                      draft &&
                      isDraftDirty(draft) &&
                      !window.confirm(
                        'Replace this unsaved draft with the Git HEAD version? You can undo this draft operation in the editor.',
                      )
                    )
                      return;
                    void run({
                      type: 'git.revert',
                      cid: change.cid,
                      expectedRevision: draft?.revision,
                      expectedHead: recent.head!,
                    })
                      .then(() => {
                        setRecentOpen(false);
                        showEditor();
                      })
                      .catch(() => {});
                  }}
                >
                  {change.before ? 'Revert to HEAD' : 'Remove creation'}
                </button>
              </div>
            ))}
          </div>
          {recent && !recent.error && !recent.changes.length && <p>No card changes since Git HEAD.</p>}
        </EditorDialog>
      )}
      {remoteComparison && (
        <EditorDialog title="Compare workspace drafts" wide onClose={() => setRemoteComparison(undefined)}>
          <p>
            Another window changed the backend draft. Choose which version to keep; card files still require
            Save.
          </p>
          <div className="proposal-comparison">
            <div>
              <h3>Your local work</h3>
              <pre>
                {JSON.stringify(
                  Object.fromEntries(Object.entries(state?.drafts ?? {}).map(([cid, d]) => [cid, d.card])),
                  null,
                  2,
                )}
              </pre>
            </div>
            <div>
              <h3>Backend drafts</h3>
              <pre>
                {JSON.stringify(
                  Object.fromEntries(
                    Object.entries(remoteComparison.drafts).map(([cid, d]) => [cid, d.card]),
                  ),
                  null,
                  2,
                )}
              </pre>
            </div>
          </div>
          <div className="close-options">
            <button onClick={() => setRemoteComparison(undefined)}>Keep reviewing</button>
            <button
              onClick={() =>
                void model
                  .resolveLocal(remoteComparison, false)
                  .then(() => setRemoteComparison(undefined))
                  .catch(() => {})
              }
            >
              Load backend drafts
            </button>
            <button
              onClick={() =>
                void model
                  .resolveLocal(remoteComparison, true)
                  .then(() => setRemoteComparison(undefined))
                  .catch(() => {})
              }
            >
              Keep my local drafts
            </button>
          </div>
        </EditorDialog>
      )}
    </CollectionContext.Provider>
  );
}
