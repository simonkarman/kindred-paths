'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CloseEditors, CollapseEditors, EditorDrawer, EditorRail } from './editor-drawer';
import { CardDiffDialog } from './card-diff-dialog';
import { PublishPanel, useCollectionGit } from './collection-git';
import { useEditorView } from './editor-view';
import { SiteHeader } from '../site-header';
import { Files, MessageSquarePlus, Plus, History } from 'lucide-react';
import {
  isDraftDirty,
  type DraftSession,
  type RecentChanges,
  type Workspace,
  type WorkspaceCommand,
} from '@kindred-paths/shared';
import { IS_STATIC_EXPORT } from '@/lib/asset-path';
import { resumeThread, type CardThreads } from '../editor/card-conversation';
import { CreateCard } from '../editor/create-card';
import { CardEditor } from '../editor/card-editor';
import { PanelTabs } from '../editor/panel-tabs';
import { EditorDialog } from '../editor/dialog';
import { editorRequest } from '../editor/editor-host';
import { CollectionContext, useWorkspaceModel } from './model';
import { ChatDirectoryContext } from './chat-directory';
import { ChatListContext } from './chat-list';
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
  const [selection, setSelection] = useState<{ ids: string[]; chatId?: string; revision?: number }>();
  const [pickedNames, setPickedNames] = useState<Record<string, string>>({});
  const [selecting, setSelecting] = useState(false);
  const [closing, setClosing] = useState<{ cid: string; revision: number }>(),
    [saving, setSaving] = useState(false);
  const [remoteComparison, setRemoteComparison] = useState<Workspace>();
  const view = useEditorView(state);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [reviewId, setReviewId] = useState<string>();
  const [recent, setRecent] = useState<RecentChanges>(),
    [recentOpen, setRecentOpen] = useState(false);
  const review = recent?.changes.find(change => change.cid === reviewId);
  const git = useCollectionGit(enabled && !isolated, recentOpen);
  const [gitRevision, setGitRevision] = useState(0);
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
  }, [recentOpen, gitRevision]);
  const [comparison, setComparison] = useState<{
    cid: string;
    draftRevision: number;
    card: DraftSession['card'];
    version: string;
  }>();
  const chat = state?.chats.find(c => c.id === params.get('chat'));
  const closeChat = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete('chat');
    router.replace(pathname + (next.size ? '?' + next.toString() : ''));
  }, [params, pathname, router]);
  const showChat = (id: string) => {
    const next = new URLSearchParams(params);
    next.delete('thread');
    next.set('chat', id);
    router.replace(pathname + '?' + next.toString());
  };
  const runAndRefresh = useCallback(
    async (command: WorkspaceCommand) => {
      const next = await run(command);
      if (command.type === 'draft.save') { router.refresh(); void git.refresh(); }
      return next;
    },
    [run, router, git.refresh],
  );
  const [faceRequest, setFaceRequest] = useState<{ cid: string; index: number }>();
  const browsing = pathname === '/' || pathname === '/search';
  const [lastSearch, setLastSearch] = useState('/');
  useEffect(() => {
    if (browsing && !params.has('chat')) setLastSearch(pathname + (params.size ? '?' + params.toString() : ''));
  }, [browsing, pathname, params]);
  const activeEditor = view.hidden || !browsing ? undefined : view.active;
  const showEditor = useCallback(() => {

    setSelection(undefined);
    if (browsing && params.has('chat')) closeChat();
    if (pathname.startsWith('/card/')) router.replace(lastSearch);
    else if (!browsing) router.push(lastSearch);
  }, [browsing, pathname, lastSearch, router, params, closeChat]);
  const reveal = useCallback((next: Workspace, preview = false) => {
    if (next.activeEditor) view.open(next.activeEditor, preview);
    showEditor();
  }, [view.open, showEditor]);
  // A slow editor.open response must not bring the drawer back after Home.
  const pendingPreviews = useRef(new Set<string>());
  const openEditor = useCallback(
    (cid?: string, clone?: boolean, face?: number) => {
      const preview = !clone && face !== undefined;
      const pending = pendingPreviews.current;
      if (cid && preview) {
        setFaceRequest({ cid, index: face });
        if (pending.has(cid)) return;
        pending.add(cid);
      }
      void run({ type: 'editor.open', cid, clone }).then(next => {
        if (!preview || pending === pendingPreviews.current) reveal(next, preview);
      }).catch(() => {
        if (pathname.startsWith('/card/') && pending === pendingPreviews.current) router.replace(lastSearch);
      }).finally(() => { if (cid && preview) pending.delete(cid); });
    },
    [run, reveal, pathname, router, lastSearch],
  );
  const chooseCards = useCallback(() => setSelection({ ids: [] }), []);
  const changeCards = () => {
    if (!chat) return;
    setSelection({ ids: [...chat.cardIds], chatId: chat.id, revision: chat.scopeRevision });
    if (browsing) closeChat();
    else router.push(lastSearch);
  };
  const toggleSelection = useCallback((cid: string, name?: string) => {
    if (selecting) return;
    if (name) setPickedNames(names => ({ ...names, [cid]: name }));
    setSelection(s => {
      const ids = s?.ids ?? [];
      return { ...s, ids: ids.includes(cid) ? ids.filter(id => id !== cid) : [...ids, cid] };
    });
  }, [selecting]);
  const selectCards = useCallback((cards: { cid: string; name: string }[]) => {
    if (selecting) return;
    setPickedNames(names => ({ ...names, ...Object.fromEntries(cards.map(c => [c.cid, c.name])) }));
    setSelection(old => ({ ...old, ids: [...new Set([...(old?.ids ?? []), ...cards.map(c => c.cid)])] }));
  }, [selecting]);
  const startChat = async (ids: string[], chatId?: string, revision?: number) => {
    setSelecting(true);
    try {
      const updated = chatId ? await run({ type: 'chat.scope', chatId, cardIds: ids, expectedScopeRevision: revision! })
        : await run({ type: 'chat.create', cardIds: ids });
      setSelection(undefined);
      showChat(chatId ?? updated.activeChat!);
    } catch { /* The workspace error keeps the selection available for retry. */ }
    finally { setSelecting(false); }
  };
  const collectionActions = useMemo(() => enabled && !isolated ? {
    activeEditor, openEditor, chooseCards, selectCards, gathering: !!selection, selectedIds: selection?.ids ?? [], toggleSelection,
  } : null, [enabled, isolated, activeEditor, openEditor, chooseCards, selectCards, selection, toggleSelection]);
  const closeAll = () => {
    const restore = view.close();
    void run({ type: 'editors.dismiss', ids: view.ids }).catch(restore);
  };
  const close = (cid: string) => {
    const draft = current.current?.drafts[cid];
    if (!draft) return;
    if (isDraftDirty(draft)) {
      setClosing({ cid, revision: draft.revision });
      return;
    }
    const restore = view.close(cid);
    void run({ type: 'editor.close', cid, expectedRevision: draft.revision }).catch(restore);
  };
  const save = async (cid: string) => {
    const draft = current.current?.drafts[cid];
    if (!draft) return;
    setSaving(true);
    try {
      await runAndRefresh({ type: 'draft.save', cid, expectedRevision: draft.revision });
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
  const active = view.active && state?.drafts[view.active];
  if (IS_STATIC_EXPORT)
    return (
      <>
        <SiteHeader demo={demo} />
        {children}
      </>
    );
  const hasEditor = !!active && !!activeEditor && !isolated;
  const goHome = () => {
    const dismiss = hasEditor && !chat ? view.previews.filter(cid => {
      const draft = current.current?.drafts[cid];
      return draft && !isDraftDirty(draft) && !threads.get(cid)?.prompt.trim();
    }) : [];
    for (const cid of pendingPreviews.current) {
      if (!view.ids.includes(cid)) dismiss.push(cid);
    }
    pendingPreviews.current = new Set();
    view.hide(dismiss);
    if (dismiss.length) void run({ type: 'editors.dismiss', ids: dismiss }).catch(() => {});
  };
  return (
    <ChatListContext.Provider value={state}><CollectionContext.Provider value={collectionActions}>
      <SiteHeader demo={demo} onHome={goHome} actions={!isolated && (<>
        <span className="sr-only" role="status">
          {!state ? 'Opening workspace…' : model.syncing ? 'Syncing draft…' : 'Drafts up to date'}
        </span>
        <div className="workspace-tools">
          <button title="Create card" aria-label="Create" onClick={() => setCreating(true)}>
            <Plus size={16} /> <span>Create</span>
          </button>
          {browsing && !selection && !hasEditor && <button title="New Chat" aria-label="New Chat" disabled={selecting}
            onClick={() => void startChat([])}><MessageSquarePlus size={15} /><span>New Chat</span></button>}
          {browsing && hasEditor && !!view.ids.length && <button title="Chat about open cards" aria-label="Chat about open cards"
            disabled={selecting || view.ids.length > 100} onClick={() => void startChat(view.ids)}>
            <MessageSquarePlus size={16} /><span>Open cards</span> {view.ids.length}
          </button>}
          <button aria-label="Recent changes" title={'Recent changes · ' + git.label} className={git.label === 'No changes' ? 'git-clean' : undefined}
            onClick={() => {
              setRecentOpen(true);
            }}
          >
            <History size={16} /> <span>{git.label}</span>
          </button>
          {!!view.drafts.length && <button aria-label="Unsaved drafts" title="Unsaved drafts" onClick={() => setDraftsOpen(true)}>
            <Files size={16} /><span>Drafts</span> {view.drafts.length}
          </button>}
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
          {selection && browsing && !chat && <div className="selection-bar" aria-label="Card selection">
            <strong role="status">{selection.ids.length} selected</strong>
            <div className="selection-names">{selection.ids.map(cid => {
              const name = pickedNames[cid] || state?.drafts[cid]?.card.faces[0].name || cid;
              return <button key={cid} disabled={selecting} onClick={() => toggleSelection(cid)}
                aria-label={'Remove ' + name + ' from selection'}>{name} ×</button>;
            })}</div>
            {selection.ids.length > 100 && <span>Choose up to 100</span>}
            <button disabled={selecting} onClick={() => {
              setSelection(undefined);
              if (selection.chatId) showChat(selection.chatId);
            }}>Cancel</button>
            <button className="selection-start" disabled={selecting || selection.ids.length > 100 || (!selection.chatId && !selection.ids.length)}
              onClick={() => void startChat(selection.ids, selection.chatId, selection.revision)}>
              {selection.chatId ? 'Done' : 'Start chat'}
            </button>
          </div>}
          <div className="workspace-middle">
            <div className="workspace-collection">
              <ChatDirectoryContext.Provider value={{ state, showChat, newChat: () => void startChat([]), selecting,
                resume: async thread => {
                  const opened = await run({ type: 'editor.open', cid: thread.cid });
                  resumeThread(threads, thread);
                  reveal(opened);
                },
              }}>
                {children}
              </ChatDirectoryContext.Provider>
            </div>
            {!hasEditor && !selection && !chat && active && state && (
              <EditorRail closeAll={closeAll} drafts={view.ids.map(id => state.drafts[id])} active={active.card.cid}
                show={cid => { view.show(cid); showEditor(); }} />
            )}
            {browsing && active && state && (
              <EditorDrawer open={hasEditor}>
                {view.ids.length > 1 && <div className="editor-strip">
                  <CollapseEditors hide={view.hide} />
                  <PanelTabs
                    label="Open editors"
                    tabs={view.ids.map((cid) => ({
                      id: cid,
                      title: state.drafts[cid].card.faces[0].name || 'Untitled',
                      dirty: isDraftDirty(state.drafts[cid]),
                    }))}
                    active={active.card.cid}
                    onSelect={view.open}
                    onClose={close}
                  />
                  <CloseEditors closeAll={closeAll} />
                </div>}
                <CardEditor threads={threads}
                  leadingAction={view.ids.length === 1 && <CollapseEditors hide={view.hide} />}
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
              </EditorDrawer>
            )}
          </div>
          {chat && state && (
            <ChatPanel
              key={chat.id}
              workspace={state}
              chat={chat}
              query={browsing ? (params.get('q') ?? '') : undefined}
              onChangeCards={changeCards}
              close={closeChat}
              run={runAndRefresh}
              send={model.send}
              openEditor={openEditor}
            />
          )}
        </div>
      )}
      {draftsOpen && <EditorDialog title="Unsaved drafts" onClose={() => setDraftsOpen(false)}>
        <div className="chat-history-list">
          {view.drafts.map(({ card }) => <button key={card.cid} onClick={() => {
            setDraftsOpen(false);
            openEditor(card.cid);
          }}><strong>{card.faces[0].name || 'Untitled'}</strong><span>{card.cid}</span></button>)}
        </div>
      </EditorDialog>}
      {creating && <CreateCard close={() => setCreating(false)} create={async setup => {
        reveal(await run({ type: 'editor.open', setup }));
      }} />}
      {closing && state?.drafts[closing.cid] && (
        <EditorDialog title="Unsaved card" onClose={() => setClosing(undefined)}>
          <p>
            {state.drafts[closing.cid].card.faces[0].name} has unsaved changes shared by its editors and
            chats.
          </p>
          <div className="close-options">
            <button onClick={() => setClosing(undefined)}>Keep editing</button>
            <button disabled={saving} onClick={() => {
              void run({ type: 'editors.dismiss', ids: [closing.cid] })
                .then(() => { view.close(closing.cid); setClosing(undefined); })
                .catch(() => {});
            }}>Keep draft &amp; close</button>
            <button className="discard" disabled={saving}
              onClick={() =>
                void run({
                  type: 'editor.close',
                  cid: closing.cid,
                  expectedRevision: closing.revision,
                  discard: true,
                })
                  .then(() => { view.close(closing.cid); setClosing(undefined); })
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
                    view.close(closing.cid);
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
      {recentOpen && (
        <EditorDialog title="Recent collection changes" wide onClose={() => { if (!git.busy) setRecentOpen(false); }}>
          <PublishPanel git={git} recent={recent} inspect={setReviewId} onPublished={() => setGitRevision(v => v + 1)} />
          {!recent && <p role="status">Reading Git…</p>}
          {recent?.error && <p role="alert">{recent.error}</p>}
          {review && recent?.head && (
            <CardDiffDialog change={review} head={recent.head} close={() => setReviewId(undefined)}
              edit={() => {
                openEditor(review.cid);
                setReviewId(undefined);
                setRecentOpen(false);
              }}
              revert={() => {
                const draft = current.current?.drafts[review.cid];
                if (draft && isDraftDirty(draft) && !window.confirm(
                  'Replace this unsaved draft with the Git HEAD version? You can undo this draft operation in the editor.',
                )) return;
                void run({
                  type: 'git.revert',
                  cid: review.cid,
                  expectedRevision: draft?.revision,
                  expectedHead: recent.head!,
                }).then(next => {
                  setReviewId(undefined);
                  setRecentOpen(false);
                  reveal(next);
                }).catch(() => {
                  setReviewId(undefined);
                  setRecentOpen(false);
                });
              }}
            />
          )}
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
    </CollectionContext.Provider></ChatListContext.Provider>
  );
}
