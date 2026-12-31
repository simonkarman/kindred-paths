import { useCallback, useEffect, useRef, useState } from 'react';
import { Checkpoints } from './checkpoints';
import { ChevronRight } from 'lucide-react';
import type { RecentChanges } from '@kindred-paths/shared';
import type { CollectionStatus } from '@/core/workspace/publish';
import { editorRequest } from '../editor/editor-host';

const endpoint = '/api/workspace/publish';
export function useCollectionGit(enabled: boolean, open: boolean) {
  const [status, setStatus] = useState<CollectionStatus>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    pending.current?.abort();
    const controller = (pending.current = new AbortController());
    try {
      const result = await editorRequest<CollectionStatus>(
        endpoint,
        undefined,
        AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
      );
      if (!controller.signal.aborted) {
        setStatus(result);
        setError('');
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        setError((e as Error).message);
        setStatus(undefined);
      }
    }
  }, [enabled]);
  useEffect(() => {
    void refresh();
    if (!enabled) return;
    if (open) return () => pending.current?.abort();
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener('focus', onVisible);
    const interval = window.setInterval(onVisible, 30000);
    return () => {
      pending.current?.abort();
      window.removeEventListener('focus', onVisible);
      window.clearInterval(interval);
    };
  }, [open, enabled, refresh]);
  const label = !status
    ? 'Recent changes'
    : status.files.length
      ? 'Recent changes · ' + status.files.length
      : status.ahead
        ? status.ahead + ' unpushed'
        : 'No changes';
  return { status, error, label, refresh, busy, setBusy };
}

export function PublishPanel({
  git,
  recent,
  inspect,
  onPublished,
}: {
  git: ReturnType<typeof useCollectionGit>;
  recent?: RecentChanges;
  inspect: (cid: string) => void;
  onPublished: () => void;
}) {
  const { status, error, busy, setBusy, refresh } = git;
  const [choice, choose] = useState<{ token: string; paths: Set<string> }>();
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  if (!status) return <p role="status">{error || 'Checking collection files…'}</p>;
  const { files, token, branch, upstream, ahead, blocked } = status;
  const cards = new Map(recent?.head === status.head ? recent.changes.map(c => [c.cid, c]) : []);
  const selected = choice?.token === token ? choice.paths : new Set<string>();
  const partial = new Set(files.filter((f) => f.partial).map((f) => f.group || f.path));
  const available = files.filter((f) => !partial.has(f.group || f.path));
  const publish = async (pushOnly: boolean) => {
    if (busy) return;
    setBusy(true);
    setNotice('');
    setFailure('');
    try {
      const result = await editorRequest<{ notice: string }>(endpoint, {
        token,
        paths: pushOnly ? [] : [...selected],
        message,
      });
      setNotice(result.notice);
      if (!pushOnly) setMessage('');
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      onPublished();
      await refresh();
      setBusy(false);
    }
  };
  return (
    <section className="publish-panel">
      <div className="publish-row">
        <strong>
          {branch} {upstream && '→ ' + upstream}
        </strong>
        {!upstream && <span>{process.env.NEXT_PUBLIC_KP_HOSTED === '1' ? 'Saved on AWS' : 'No upstream · local commits only'}</span>}
        {!!ahead && (
          <span>
            Push includes {ahead} pending {ahead === 1 ? 'commit' : 'commits'}
          </span>
        )}
        {!!ahead && (
          <button className="quiet-button" disabled={busy || !!blocked} onClick={() => void publish(true)}>
            Push pending
          </button>
        )}
      </div>
      {!files.length && !busy && !notice && <p>No uncommitted changes.</p>}
      {!!files.length && (
        <>
          <label>
            <input
              type="checkbox"
              disabled={busy || !available.length}
              checked={!!available.length && selected.size === available.length}
              onChange={(e) =>
                choose({ token, paths: new Set(e.target.checked ? available.map((f) => f.path) : []) })
              }
            />{' '}
            Select all{' '}
            <span>
              {selected.size} of {files.length} {files.length === 1 ? 'file' : 'files'} selected
            </span>
          </label>
          {!!cards.size && <p className="diff-hint">Open a card to review its saved changes. Check files to include them in the commit.</p>}
          <div className="publish-files">
            {files.map((f) => {
              const linked = f.group ? files.filter((other) => other.group === f.group) : [f];
              const change = f.group && cards.get(f.group);
              const disabled = partial.has(f.group || f.path);
              return (
                <div className="publish-file" key={f.path}>
                  <input
                    type="checkbox"
                    aria-label={f.path}
                    disabled={disabled || busy}
                    checked={selected.has(f.path)}
                    onChange={(e) => {
                      const paths = new Set(selected);
                      for (const file of linked)
                        if (e.target.checked) paths.add(file.path);
                        else paths.delete(file.path);
                      choose({ token, paths });
                    }}
                  />
                  <span>
                    {disabled
                      ? 'Partial'
                      : f.status.includes('D')
                        ? 'Deleted'
                        : f.status === '??' || f.status.includes('A')
                          ? 'Added'
                          : 'Modified'}
                  </span>
                  {change ? (
                    <button className="review-file" disabled={busy} onClick={() => inspect(change.cid)}
                      aria-label={'Review changes to ' + change.name} title={f.path}>
                      <span>
                        <strong>{change.name}</strong>
                        <code>{f.path}{linked.length > 1 ? ' · linked' : ''}</code>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  ) : <code>{f.path}{linked.length > 1 ? ' · linked' : ''}</code>}
                </div>
              );
            })}
          </div>
          {!!partial.size && <p>Resolve partially staged files in Git before selecting them.</p>}
          <div className="publish-row">
            <input
              type="text"
              aria-label="Commit message"
              placeholder="Describe this commit…"
              maxLength={4000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={busy}
            />
            <button
              className="save-button"
              disabled={busy || !!blocked || !selected.size || !message.trim()}
              onClick={() => void publish(false)}
            >
              {upstream ? 'Commit and push' : process.env.NEXT_PUBLIC_KP_HOSTED === '1' ? 'Commit changes' : 'Commit locally'}
            </button>
          </div>
        </>
      )}
      <Checkpoints key={status.head} />
      {blocked && <p role="alert">{blocked}</p>}
      {failure && <p role="alert">{failure}</p>}
      {(busy || notice) && <p role="status">{busy ? 'Updating Git…' : notice}</p>}
    </section>
  );
}
