'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  updateDraft,
  mergeWorkspaceSnapshot,
  canonical,
  type Workspace,
  type WorkspaceCommand,
  type DraftCommand,
  type ChatRequest,
} from '@kindred-paths/shared';
import { editorRequest } from '../editor/editor-host';

export type CollectionActions = {
  activeEditor?: string;
  openEditor: (cid?: string, clone?: boolean, face?: number) => void;
  chooseCards: () => void;
  selectCards: (cards: { cid: string; name: string }[]) => void;
  gathering: boolean;
  selectedIds: string[];
  toggleSelection: (cid: string, name?: string) => void;
};
export const CollectionContext = createContext<CollectionActions | null>(null);
export const useCollectionActions = () => useContext(CollectionContext);
type Pending = { expectedRevision: number; commands: DraftCommand[] };
/** Optimistic local commands use the same reducer as the backend. Only transport is batched. */
export function useWorkspaceModel(enabled: boolean) {
  const [state, setState] = useState<Workspace>(),
    [error, setError] = useState(''),
    [syncing, setSyncing] = useState(false);
  const current = useRef<Workspace | undefined>(undefined),
    pending = useRef(new Map<string, Pending>()),
    chain = useRef(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    requests = useRef(0),
    alive = useRef(true);
  const install = useCallback(
    (server: Workspace, authoritative = false, saveAck?: { cid: string; expectedRevision: number }) => {
      if (!alive.current || (!authoritative && requests.current > 0)) return;
      const merged = mergeWorkspaceSnapshot(
        current.current,
        server,
        Object.fromEntries(pending.current),
        saveAck,
      );
      if (merged.conflict) {
        setError(merged.conflict);
        return false;
      }
      pending.current = new Map(Object.entries(merged.pending));
      const next = merged.state;
      if (current.current)
        for (const [cid, draft] of Object.entries(next.drafts)) {
          if (canonical(draft) === canonical(current.current.drafts[cid]))
            next.drafts[cid] = current.current.drafts[cid];
        }
      current.current = next;
      setState(next);
      return true;
    },
    [],
  );
  const serialized = useCallback(<T, >(work: () => Promise<T>): Promise<T> => {
    requests.current += 1;
    setSyncing(true);
    const task = chain.current.then(work);
    chain.current = task.then(
      () => {},
      () => {},
    );
    return task
      .catch((e) => {
        setError(e.message);
        throw e;
      })
      .finally(() => {
        requests.current -= 1;
        if (alive.current) setSyncing(requests.current > 0);
      });
  }, []);
  const flushNow = useCallback(async () => {
    clearTimeout(timer.current);
    while (pending.current.size) {
      const [cid, edit] = pending.current.entries().next().value!;
      pending.current.delete(cid);
      try {
        const next = await editorRequest<Workspace>('/api/workspace', {
          type: 'draft.apply',
          cid,
          expectedRevision: edit.expectedRevision,
          commands: edit.commands.slice(0, 200),
        });
        const remaining = [...edit.commands.slice(200), ...(pending.current.get(cid)?.commands ?? [])];
        if (remaining.length)
          pending.current.set(cid, {
            expectedRevision: next.drafts[cid].revision,
            commands: remaining,
          });
        install(next, true);
      } catch (e) {
        const newer = pending.current.get(cid);
        pending.current.set(cid, {
          expectedRevision: edit.expectedRevision,
          commands: [...edit.commands, ...(newer?.commands ?? [])],
        });
        throw e;
      }
    }
  }, [install]);
  const run = useCallback(
    (command: WorkspaceCommand) =>
      serialized(async () => {
        await flushNow();
        const next = await editorRequest<Workspace>('/api/workspace', command);
        const accepted = install(
          next,
          true,
          command.type === 'draft.save'
            ? { cid: command.cid, expectedRevision: command.expectedRevision }
            : undefined,
        );
        if (accepted !== false) setError('');
        return next;
      }),
    [serialized, flushNow, install],
  );
  const change = useCallback(
    (cid: string, command: DraftCommand) => {
      const before = current.current;
      if (!before?.drafts[cid]) return;
      try {
        const edit = pending.current.get(cid) ?? {
          expectedRevision: before.drafts[cid].revision,
          commands: [],
        };
        // The same timestamp gives client/backend matching typing coalescence.
        const timed = command.type === 'set' ? { ...command, at: Date.now() } : command;
        const next = {
          ...before,
          drafts: { ...before.drafts, [cid]: updateDraft(before.drafts[cid], timed) },
        };
        edit.commands.push(timed);
        pending.current.set(cid, edit);
        current.current = next;
        setState(next);
        setSyncing(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => void serialized(flushNow).catch(() => {}), 180);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [serialized, flushNow],
  );
  const send = useCallback(
    async (input: ChatRequest) => {
      // Release the client command queue during inference so other chats/editors stay usable.
      await serialized(flushNow);
      const request = editorRequest<Workspace>('/api/workspace/chat', input);
      const poll = setInterval(() => {
        if (!pending.current.size && !requests.current)
          void editorRequest<Workspace>('/api/workspace')
            .then((next) => install(next))
            .catch(() => {});
      }, 800);
      try {
        const next = await request;
        await serialized(async () => {
          await flushNow();
          install(await editorRequest<Workspace>('/api/workspace'), true);
        });
        return next;
      } catch (e) {
        setError((e as Error).message);
        throw e;
      } finally {
        clearInterval(poll);
      }
    },
    [serialized, flushNow, install],
  );
  useEffect(() => {
    alive.current = true;
    if (!enabled) return;
    void editorRequest<Workspace>('/api/workspace')
      .then((next) => install(next))
      .catch((e) => setError(e.message));
    const interval = setInterval(() => {
      if (!pending.current.size && !requests.current)
        void editorRequest<Workspace>('/api/workspace')
          .then((next) => install(next))
          .catch((e) => setError(e.message));
    }, 5000);
    const unload = (e: BeforeUnloadEvent) => {
      if (pending.current.size || requests.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    return () => {
      alive.current = false;
      clearInterval(interval);
      clearTimeout(timer.current);
      window.removeEventListener('beforeunload', unload);
    };
  }, [enabled, install]);
  const reload = useCallback(
    async (discardLocal = false) => {
      if (discardLocal) pending.current.clear();
      const next = await editorRequest<Workspace>('/api/workspace');
      if (pending.current.size)
        throw new Error('Local changes are waiting. Compare and choose which version to keep first.');
      install(next, true);
      setError('');
    },
    [install],
  );
  const resolveLocal = useCallback(
    (compared: Workspace, keep: boolean) =>
      serialized(async () => {
        if (keep) {
          for (const cid of [...pending.current.keys()]) {
            const remote = compared.drafts[cid];
            if (!remote)
              throw new Error(
                'This draft was removed elsewhere. Download the local draft before loading the backend workspace.',
              );
            const local = current.current!;
            const submitted = pending.current.get(cid)!;
            pending.current.delete(cid);
            try {
              const next = await editorRequest<Workspace>('/api/workspace', {
                type: 'draft.apply',
                cid,
                expectedRevision: remote.revision,
                commands: [{ type: 'replace', card: local.drafts[cid].card }],
              });
              const newer = pending.current.get(cid);
              if (newer) pending.current.set(cid, { ...newer, expectedRevision: next.drafts[cid].revision });
              install(next, true);
            } catch (error) {
              const newer = pending.current.get(cid);
              pending.current.set(cid, {
                ...submitted,
                commands: [...submitted.commands, ...(newer?.commands ?? [])],
              });
              throw error;
            }
          }
        } else pending.current.clear();
        install(await editorRequest<Workspace>('/api/workspace'), true);
        setError('');
      }),
    [serialized, install],
  );
  const localConflict = useMemo(() => !!error && pending.current.size > 0, [error, state]);
  return { state, current, error, setError, syncing, run, change, send, reload, localConflict, resolveLocal };
}
