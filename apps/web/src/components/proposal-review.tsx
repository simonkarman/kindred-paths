'use client';
import { useState } from 'react';
import type { SerializedCard } from '@kindred-paths/shared';
import { EditorDialog } from './editor/dialog';
import { KindredReply } from './kindred-reply';
import { LiveCardPreview } from './live-card-preview';
import { SuggestionDiff } from './suggestion-diff';

export function ProposalReview({ before, after, reason, apply, label = 'Review' }: {
  before?: SerializedCard;
  after: SerializedCard;
  reason: string;
  apply?: () => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <button className="text-button" onClick={() => setOpen(true)}>{label}</button>
    {open && <EditorDialog title="Review proposed change" wide onClose={close}>
      <div className="proposal-comparison">
        <div>
          <h3>{after.faces.map(face => face.name).join(' // ')}</h3>
          <KindredReply text={reason} />
          {before
            ? <SuggestionDiff before={before} after={after} />
            : <details><summary>New card data</summary><pre>{JSON.stringify(after, null, 2)}</pre></details>}
        </div>
        <LiveCardPreview card={after} />
      </div>
      <div className="proposal-actions">
        <button className="text-button" onClick={close}>Back to chat</button>
        {apply && <button className="small-button" onClick={() => { close(); apply(); }}>Apply to draft</button>}
      </div>
    </EditorDialog>}
  </>;
}
