'use client';
import { appFetch } from '@/lib/app-fetch';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Card,
  cardFromSetup,
  canonical,
  rebaseDraft,
  changedProperties,
  DraftCardSchema,
  cloneDraft,
  createDraft,
  isDraftDirty,
  savedDraft,
  updateDraft,
  type DraftSession,
  type DraftCommand,
} from '@kindred-paths/shared';
import type { CardThreads } from './card-conversation';
import { CreateCard } from '../editor/create-card';
import { CardEditor } from './card-editor';
import { PanelTabs } from './panel-tabs';
import { EditorDialog } from './dialog';

export async function editorRequest<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await appFetch(
    path,
    body === undefined
      ? { cache: 'no-store', signal }
      : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      },
  );
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? 'Request failed');
  return value;
}
export function EditorHost({ cards }: { cards: { cid: string; name: string }[] }) {
  const [creating, setCreating] = useState(false);
  const [threads] = useState<CardThreads>(() => new Map());
  const cardOptions = useMemo(() => cards.map(card => <option key={card.cid} value={card.cid}>{card.name}</option>), [cards]);
  const [drafts, setDrafts] = useState<DraftSession[]>([]),
    [active, setActive] = useState(''),
    [closing, setClosing] = useState<string>(),
    [saving, setSaving] = useState<string>(),
    [error, setError] = useState('');
  const [comparison, setComparison] = useState<{ card: DraftSession['card']; version: string }>();
  const [hydrated, setHydrated] = useState(false);
  const inFlightSaves = useRef(new Set<string>());
  const initialized = useRef(false);
  const backupKey = useRef('');
  const current = useRef(drafts);
  current.current = drafts;
  const add = (draft: DraftSession) => {
    setDrafts((all) => (all.some((d) => d.card.cid === draft.card.cid) ? all : [...all, draft]));
    setActive(draft.card.cid);
  };
  const open = async (cid: string) => {
    if (!cid) return;
    const existing = current.current.find((d) => d.card.cid === cid);
    if (existing) {
      setActive(cid);
      return;
    }
    try {
      const value = await editorRequest<{ card: DraftSession['card']; version: string }>(
        `/api/editor/card/${cid}`,
      );
      add(createDraft(value.card, value.version));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    void (async () => {
      const context = await editorRequest<{ collectionId: string }>('/api/editor/context');
      backupKey.current = `kindred:isolated-editor:${context.collectionId}`;
      const cid = new URLSearchParams(window.location.search).get('cid');
      let restored = false;
      try {
        const backup = JSON.parse(sessionStorage.getItem(backupKey.current) ?? 'null');
        if (
          backup?.drafts?.length &&
          backup.drafts.every((d: DraftSession) => DraftCardSchema.safeParse(d.card).success)
        ) {
          current.current = backup.drafts;
          setDrafts(backup.drafts);
          setActive(backup.active);
          restored = true;
        }
      } catch {
        /* A damaged backup must not prevent opening saved cards. */
      }
      if (cid) await open(cid);
      else if (!restored) add(createDraft(Card.new('normal').toJson()));
      setHydrated(true);
    })().catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(backupKey.current, JSON.stringify({ drafts, active }));
    } catch {
      setError('Browser draft recovery is unavailable. Keep this page open until your changes are saved.');
    }
  }, [drafts, active, hydrated]);
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (current.current.some(isDraftDirty)) event.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    return () => window.removeEventListener('beforeunload', unload);
  }, []);
  const save = async (cid = active) => {
    if (inFlightSaves.current.has(cid)) return false;
    const draft = current.current.find((d) => d.card.cid === cid);
    if (!draft) return false;
    inFlightSaves.current.add(cid);
    setSaving(cid);
    setError('');
    try {
      const result = await editorRequest<{ card: DraftSession['card']; version: string }>(
        '/api/editor/save',
        { card: draft.card, expectedVersion: draft.version },
      );
      setDrafts((all) =>
        all.map((d) => (d.card.cid === cid ? savedDraft(d, result.card, result.version) : d)),
      );
      return canonical(current.current.find((d) => d.card.cid === cid)?.card) === canonical(result.card);
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      inFlightSaves.current.delete(cid);
      setSaving(undefined);
    }
  };
  const remove = (cid: string) => {
    setDrafts((all) => {
      const next = all.filter((d) => d.card.cid !== cid);
      if (active === cid) setActive(next.at(-1)?.card.cid ?? '');
      return next;
    });
    setClosing(undefined);
  };
  const close = (cid: string) => {
    const draft = current.current.find((d) => d.card.cid === cid);
    if (draft && isDraftDirty(draft)) setClosing(cid);
    else remove(cid);
  };
  const draft = drafts.find((d) => d.card.cid === active);
  const compare = async () => {
    if (!draft || draft.isNew) {
      setError('This card has no saved version yet.');
      return;
    }
    try {
      setComparison(await editorRequest(`/api/editor/card/${draft.card.cid}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const resolveComparison = (keepDraft: boolean) => {
    if (!comparison) return;
    setDrafts((all) =>
      all.map((d) =>
        d.card.cid === comparison.card.cid
          ? rebaseDraft(d, comparison.card, comparison.version, keepDraft)
          : d,
      ),
    );
    setComparison(undefined);
    setError('');
  };
  const change = (command: DraftCommand) => {
    setDrafts((all) => {
      try {
        return all.map((d) => (d.card.cid === active ? updateDraft(d, command) : d));
      } catch (e) {
        queueMicrotask(() => setError((e as Error).message));
        return all;
      }
    });
  };
  return (
    <main className="standalone-editor">
      {creating && <CreateCard close={() => setCreating(false)} create={setup => { add(createDraft(cardFromSetup(setup))); }} />}
      <div className="standalone-toolbar">
        <div>
          <h1>Card editor</h1>
          <Link className="text-button text-xs" href="/search">
            Collection ↗
          </Link>
        </div>
        <div>
          <select aria-label="Open a card" value="" onChange={(e) => void open(e.target.value)}>
            <option value="">Open a card…</option>
            {cardOptions}
          </select>
          <button className="small-button" onClick={() => setCreating(true)}>
            New card
          </button>
        </div>
      </div>
      <section className="standalone-surface" aria-label="Card editors">
        <PanelTabs
          label="Open editors"
          tabs={drafts.map((d) => ({
            id: d.card.cid,
            title: d.card.faces[0].name || 'Untitled',
            dirty: isDraftDirty(d),
          }))}
          active={active}
          onSelect={setActive}
          onClose={close}
        />
        {draft ? (
          <CardEditor threads={threads}
            key={active}
            state={draft}
            onChange={change}
            onSave={() =>
              save()
                .then(() => {})
                .catch(() => {})
            }
            onNew={() => setCreating(true)}
            onClone={() => add(cloneDraft(draft.card))}
            onClose={() => close(active)}
            onCompare={() => void compare()}
            saving={saving === active}
            saveError={error}
          />
        ) : (
          <div className="rounded-xl border border-line bg-white p-10 text-center">
            <p>Open a card or start something new.</p>
            {error && <p role="alert">{error}</p>}
          </div>
        )}
      </section>
      {comparison && (
        <EditorDialog title="Compare saved version" wide onClose={() => setComparison(undefined)}>
          <p>
            Your draft and the current saved card differ in:{' '}
            {changedProperties(
              comparison.card,
              drafts.find((d) => d.card.cid === comparison.card.cid)!.card,
            ).join(', ') || 'no fields'}
            .
          </p>
          <div className="saved-comparison">
            <div>
              <strong>Saved on disk</strong>
              <pre>{JSON.stringify(comparison.card, null, 2)}</pre>
            </div>
            <div>
              <strong>Your draft</strong>
              <pre>
                {JSON.stringify(drafts.find((d) => d.card.cid === comparison.card.cid)!.card, null, 2)}
              </pre>
            </div>
          </div>
          <div className="close-options">
            <button className="small-button" onClick={() => setComparison(undefined)}>
              Keep editing
            </button>
            <button className="small-button" onClick={() => resolveComparison(false)}>
              Load saved version
            </button>
            <button className="save-button" onClick={() => resolveComparison(true)}>
              Keep my draft over this version
            </button>
          </div>
        </EditorDialog>
      )}
      {closing && (
        <EditorDialog title="Keep your changes?" onClose={() => setClosing(undefined)}>
          <p>This card has an unsaved draft.</p>
          <div className="close-options">
            <button className="small-button" onClick={() => setClosing(undefined)}>
              Keep editing
            </button>
            <button className="discard" onClick={() => remove(closing)}>
              Discard
            </button>
            <button
              className="save-button"
              disabled={!!saving}
              onClick={() =>
                void save(closing)
                  .then((clean) => {
                    if (clean) remove(closing);
                    else {
                      setClosing(undefined);
                      setError('The snapshot was saved; newer edits are still in your draft.');
                    }
                  })
                  .catch(() => setClosing(undefined))
              }
            >
              Save & close
            </button>
          </div>
        </EditorDialog>
      )}
    </main>
  );
}
