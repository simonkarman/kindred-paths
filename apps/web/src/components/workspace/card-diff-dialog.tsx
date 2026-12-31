import { Layout, type RecentCardChange } from '@kindred-paths/shared';
import { cardDiff } from '@/core/workspace/card-diff';
import { EditorDialog } from '../editor/dialog';

export function CardDiffDialog({ change, head, close, edit, revert, revision }: {
  change: RecentCardChange;
  head: string;
  close: () => void;
  edit?: () => void;
  revert?: () => void;
  revision?: string;
}) {
  const changes = cardDiff(change);
  return <EditorDialog title={change.name} wide onClose={close}>
    <div className="card-diff-key">
      <span>− {revision ? 'Previous' : 'Last commit'} · {head.slice(0, 8)}</span>
      <span>+ {revision ? 'Commit · ' + revision.slice(0, 8) : 'Saved file'}</span>
      <span>{change.cid}</span>
    </div>
    <div className="card-diff" tabIndex={0} role="region" aria-label="JSON changes">
      {changes.map(({ path, before, after }) => {
        const index = /^faces\[(\d+)\]/.exec(path)?.[1];
        const card = index !== undefined && change.after?.faces[Number(index)] ? change.after : change.before;
        return <section key={path}>
          <div>
            {index !== undefined && card && <strong>{new Layout(card.layout).faceLabel(Number(index))}</strong>}
            <code>{path}</code>
          </div>
          {before !== undefined && <pre className="removed"><span>−</span><code>{before}</code></pre>}
          {after !== undefined && <pre className="added"><span>+</span><code>{after}</code></pre>}
        </section>;
      })}
    </div>
    <div className="card-diff-actions">
      <button onClick={close}>Back to changes</button>
      {edit && change.after && <button onClick={edit}>Edit card</button>}
      {revert && <button onClick={revert}>{change.before ? 'Revert to HEAD' : 'Remove creation'}</button>}
    </div>
    {revert && <p className="field-help">Reverting opens a draft. Save the draft to update the file.</p>}
  </EditorDialog>;
}
