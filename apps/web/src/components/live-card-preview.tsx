'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SerializedCard } from '@kindred-paths/shared';
import { BrowserPreview, draftToRenderables, type Renderable, type SetMetadata, type PreviewResult } from '@kindred-paths/renderer/cardconjurer/browser';

function PreviewFace({ value, index, label, paused, selected, onSelect }: {
  value?: Renderable; index: number; label: string; paused?: string; selected?: boolean; onSelect?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<BrowserPreview | null>(null);
  const [status, setStatus] = useState('Preparing preview…');
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const preview = new BrowserPreview(canvas.current!, (result: PreviewResult) => {
      setReady(true); setFailed(false); setStatus('Live preview');
      canvas.current!.dataset.revision = String(result.revision);
      canvas.current!.dataset.rendered = result.source;
      canvas.current!.dataset.elapsedMs = String(result.elapsedMs);
      canvas.current!.dataset.mode = result.mode;
    }, error => { setFailed(true); setStatus(error.message); });
    session.current = preview;
    return () => { preview.dispose(); session.current = null; };
  }, []);
  useEffect(() => {
    if (value) { setStatus(ready ? 'Updating preview…' : 'Preparing preview…'); session.current?.update(value); }
    else { session.current?.invalidate(); setStatus(paused ? 'Preview paused · last image retained' : 'Loading preview context…'); }
    // ready is presentation state, not a rendering dependency.
  }, [value, paused]);
  return <figure className="min-w-0 flex-1" aria-label={`${label} preview`} data-selected={selected}>
    <div className="relative aspect-[2010/2814] overflow-hidden rounded-xl bg-white shadow-lg ring-1 ring-navy-200/50">
      {!ready && <div className="absolute inset-0 grid place-items-center p-5 text-center text-sm text-muted">{status}</div>}
      <canvas ref={canvas} data-preview-face={index} data-input={value ? JSON.stringify(value) : undefined} aria-label={`${label} card image`} className={`h-full w-full ${ready ? '' : 'invisible'}`} />
      {onSelect && <button type="button" className="absolute inset-0 rounded-xl" aria-label={`Edit ${label.toLowerCase()}`} aria-pressed={selected} onClick={onSelect} />}
    </div>
    <figcaption className="mt-3 flex flex-wrap justify-between gap-1 text-xs text-muted"><span>{label}</span><span role="status">{status}</span></figcaption>
    {failed && <button className="mt-2 text-xs font-medium text-navy-700 underline" onClick={() => {
      if (value) { setFailed(false); setStatus('Retrying preview…'); session.current?.update(value); }
    }}>Retry preview</button>}
  </figure>;
}

/** Takes the same draft snapshot for keyboard, UI and AI edits. Never saves or reads saved card renders. */
export function LiveCardPreview({ card, activeFace, onFaceSelect }: { card: SerializedCard; activeFace?: number; onFaceSelect?: (index: number) => void }) {
  const [context, setContext] = useState<{ key: string; sets: SetMetadata[] }>();
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);
  const contextKey = JSON.stringify({ tags: { set: card.tags?.set, author: card.tags?.author }, rarity: card.rarity });
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/renderer/context', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: contextKey, signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error('Could not load preview context'); return response.json(); })
      .then(sets => { setContext({ key: contextKey, sets }); setError(undefined); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [contextKey, retry]);
  const { values, renderError } = useMemo(() => {
    if (context?.key === contextKey) {
      try { return { values: draftToRenderables(card, context.sets), renderError: error }; }
      catch (e) { return { values: [] as Renderable[], renderError: e instanceof Error ? e.message : String(e) }; }
    }
    return { values: [] as Renderable[], renderError: error };
  }, [card, context, contextKey, error]);
  const count = ['modal', 'transform'].includes(card.layout) ? 2 : 1;
  return <div className="w-full" data-live-preview>
    <div className="flex items-start justify-center gap-4">
      {Array.from({ length: count }, (_, i) => <PreviewFace key={`${card.cid}-${i}`} value={values[i]} index={i} paused={renderError}
        selected={activeFace === i} onSelect={count > 1 && onFaceSelect ? () => onFaceSelect(i) : undefined}
        label={count === 2 ? i === 0 ? 'Front face' : 'Back face' : card.layout === 'adventure' ? 'Main face + adventure' : 'Card'} />)}
    </div>
    {renderError && <p role="alert" className="mt-3 text-sm text-amber-800">Preview paused: {renderError}. Your draft is still editable. <button className="underline" onClick={() => setRetry(r => r + 1)}>Retry preview</button></p>}
  </div>;
}
