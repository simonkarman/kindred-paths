'use client';
import { useState } from 'react';
import type { SerializedCard } from '@kindred-paths/shared';
import { LiveCardPreview } from '@/components/live-card-preview';

export function RendererLab({ cards }: { cards: SerializedCard[] }) {
  const [card, setCard] = useState(cards[0]);
  const [generation, setGeneration] = useState(0);
  const [json, setJson] = useState('');
  const [error, setError] = useState('');
  if (!card) return <p className="p-8">No golden cards available for the renderer lab.</p>;
  function text(face: number, key: 'name' | 'rules', value: string) {
    setCard(current => ({ ...current, faces: current.faces.map((f, i) => i !== face ? f : { ...f,
      [key]: key === 'rules' ? value ? [{ variant: 'ability', content: value }] : [] : value,
    }) }));
  }
  return <main data-draft={JSON.stringify(card)} data-generation={generation} className="mx-auto max-w-6xl p-6 lg:p-10">
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4"><div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-gold-600">Kindred Paths · Renderer lab</p>
      <h1 className="text-2xl font-semibold text-navy-700">A preview that keeps up with your ideas.</h1>
      <p className="mt-2 text-sm text-muted">Explore a card, type a change, and see both faces respond. Nothing here is saved.</p>
    </div></div>
    <div className="grid items-start gap-10 rounded-2xl border border-line bg-white p-6 shadow-sm lg:grid-cols-[minmax(280px,0.8fr)_minmax(400px,1.2fr)] lg:p-8">
      <section className="space-y-6">
        <select aria-label="Example card" className="w-full rounded-lg border border-line bg-canvas p-3 text-sm" value={card.cid}
          onChange={e => setCard(cards.find(c => c.cid === e.target.value)!)}>
          {cards.map(c => <option key={c.cid} value={c.cid}>{c.faces[0].name} · {c.isToken ? 'token' : c.layout}</option>)}
        </select>
        {card.faces.map((face, i) => <div key={i} className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">{i === 0 ? 'Main face' : 'Other face'}</p>
          <input aria-label={`Face ${i + 1} name`} className="w-full border-b border-line py-2 text-xl font-semibold outline-none focus:border-gold-500" value={face.name}
            onChange={e => text(i, 'name', e.target.value)} />
          <textarea aria-label={`Face ${i + 1} rules`} className="min-h-40 w-full resize-y rounded-lg border border-line bg-canvas p-3 text-sm leading-relaxed outline-none focus:border-gold-500"
            value={face.rules?.map(r => r.content).join('\n') ?? ''} onChange={e => text(i, 'rules', e.target.value)} placeholder="Rules text…" />
        </div>)}
        <button onClick={() => setCard(cards.find(c => c.cid === card.cid)!)} className="text-sm font-medium text-navy-600 underline underline-offset-4">Reset example</button>
        <details className="border-t border-line pt-4 text-sm text-muted"><summary className="cursor-pointer">Renderer diagnostics</summary>
          <textarea aria-label="Draft JSON" value={json} onChange={e => setJson(e.target.value)} className="mt-3 h-28 w-full border border-line p-2 font-mono text-xs" />
          <div className="mt-2 flex gap-4"><button onClick={() => {
            try { const next = JSON.parse(json); if (!next.faces?.length) throw new Error('Faces required'); setCard(next); setError(''); }
            catch (e) { setError(String(e)); }
          }}>Apply snapshot</button><button onClick={() => setGeneration(g => g + 1)}>Rebuild preview</button></div>
          {error && <p role="alert">{error}</p>}
        </details>
      </section>
      <aside className={`sticky top-6 mx-auto w-full ${card.faces.length === 1 ? 'max-w-[360px]' : 'max-w-xl'}`}><LiveCardPreview nativeSize key={generation} card={card} /></aside>
    </div>
  </main>;
}
