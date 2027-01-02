import { useEffect, useState } from 'react';
import { type DraftSession, type SerializedCard } from '@kindred-paths/shared';
import { appFetch } from '@/lib/app-fetch';
import { cardDiff } from '@/core/workspace/card-diff';
import { EditorDialog } from './dialog';

type History = { gitAvailable: boolean; versions: { at: string; label: string; card: SerializedCard }[] };

export function CardVersions({ state, close }: { state: DraftSession; close: () => void }) {
  const [history, setHistory] = useState<History>();
  const [error, setError] = useState(false);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    appFetch('/api/editor/versions?cid=' + state.card.cid, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        setHistory(await response.json());
      }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [state.card.cid]);
  const rows = [{ label: 'Saved baseline', at: '', card: state.baseline }, ...(history?.versions ?? [])];
  const entry = rows[index];
  const changes = cardDiff({ before: entry.card, after: state.card });
  return <EditorDialog title="Card history" wide onClose={close}>
    <p>{state.card.faces[0].name} · {state.card.cid}</p>
    {error ? <p role="alert">Could not load previous versions.</p> : !history ? <p>Loading history…</p> :
      !history.gitAvailable ? <p>Git history unavailable. Showing saved copies.</p> :
        rows.length === 1 && <p>No earlier versions found.</p>}
    <select className="version-picker" aria-label="Card version" value={index} onChange={event => setIndex(Number(event.target.value))}>
      {rows.map((row, i) => <option key={i} value={i}>
        {row.at && new Date(row.at).toLocaleString() + ' · '}{row.label}
      </option>)}
    </select>
    <p>{changes.length ? 'Changes from this version to the current draft' : 'Identical to the current draft'}</p>
    <div className="card-diff">
      {changes.map(change => <section key={change.path}>
        <code>{change.path}</code>
        {change.before !== undefined && <pre className="removed">− {change.before}</pre>}
        {change.after !== undefined && <pre className="added">+ {change.after}</pre>}
      </section>)}
    </div>
    <details><summary>Full card JSON</summary><pre className="card-data">{JSON.stringify(entry.card, null, 2)}</pre></details>
  </EditorDialog>;
}
