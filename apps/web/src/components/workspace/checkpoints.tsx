import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { RecentCardChange, RecentChanges } from '@kindred-paths/shared';
import type { Checkpoint } from '@/core/workspace/git';
import { editorRequest } from '../editor/editor-host';
import { CardDiffDialog } from './card-diff-dialog';

const path = '/api/workspace/history';
function Revision({ item }: { item: Checkpoint }) {
  const [results, setResults] = useState<RecentChanges>();
  const [view, setView] = useState<RecentCardChange>();
  const [error, setError] = useState('');
  return <details onToggle={event => {
    if (!event.currentTarget.open || results) return;
    setError('');
    void editorRequest<RecentChanges>(path + '?revision=' + item.revision).then(setResults)
      .catch(() => setError('Could not read this revision. Close and reopen to retry.'));
  }}>
    <summary><time dateTime={item.date}>{item.date.slice(0, 10)}</time>{item.subject}</summary>
    {error && <p role="alert">{error}</p>}
    {!error && !results && <p>Reading card changes…</p>}
    {results?.changes.map(change => <button key={change.cid} onClick={() => setView(change)}>
      {change.name}<span>{change.status}</span><ChevronRight size={14} />
    </button>)}
    {view && <CardDiffDialog change={view} head={item.previous} revision={item.revision} close={() => setView(undefined)} />}
  </details>;
}

export function Checkpoints() {
  const [rows, setRows] = useState<Checkpoint[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    void editorRequest<Checkpoint[]>(path).then(setRows).catch(() => setError(true));
  }, []);
  if (error) return <p>Could not load card history.</p>;
  if (!rows.length) return null;
  return <div className="card-checkpoints">
    <strong>Card history</strong>
    {rows.map(item => <Revision key={item.revision} item={item} />)}
  </div>;
}
