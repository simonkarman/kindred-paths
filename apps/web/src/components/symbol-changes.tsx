'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SymbolProposal } from '@kindred-paths/shared';
import { appFetch } from '@/lib/app-fetch';
import { EditorDialog } from './editor/dialog';

function SymbolChange({ item }: { item: SymbolProposal }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'review' | 'saving' | 'saved'>('review');
  const [error, setError] = useState('');
  const title = item.code + ' · ' + item.rarity;
  const action = item.action === 'remove' ? 'Remove custom override' : item.action === 'hide' ? 'Hide symbol' : 'Set symbol';
  const save = async () => {
    setState('saving');
    try {
      const response = await appFetch('/api/editor/symbols', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      setState('saved'); setOpen(false);
      window.dispatchEvent(new Event('kp-symbol-change'));
      router.refresh();
    } catch (e) { setState('review'); setError((e as Error).message); }
  };
  // eslint-disable-next-line @next/next/no-img-element
  const image = item.image && <img width="44" height="44" className="size-11 object-contain" src={item.image} alt={title} />;
  return <div className="my-3 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-sm">
    {image}<span>{title} · {action}</span>
    {state === 'saved' ? <span>Saved</span> : <button className="text-navy-700 underline" onClick={() => setOpen(true)}>Review symbol</button>}
    {open && <EditorDialog title={title} onClose={() => setOpen(false)}>
      <div className="my-5 flex items-center gap-4">
        {image}<p>{action} for all {item.rarity} cards in {item.code}, including published cards?</p>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="flex items-center justify-end gap-5">
        <button onClick={() => setOpen(false)}>Cancel</button>
        <button disabled={state === 'saving'} onClick={save} className="rounded bg-navy-700 px-4 py-2 text-white">
          {state === 'saving' ? 'Saving…' : 'Apply symbol change'}
        </button>
      </div>
    </EditorDialog>}
  </div>;
}

export function SymbolChanges({ items }: { items?: SymbolProposal[] }) {
  return items?.map(item => <SymbolChange key={item.code + item.rarity + item.version} item={item} />);
}
