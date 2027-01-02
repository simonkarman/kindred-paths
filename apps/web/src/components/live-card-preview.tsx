'use client';
import { CardSkeleton } from './card-skeleton';
import { cardPreviewKey } from '@/lib/card-preview-key';
import { appFetch } from '@/lib/app-fetch';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Layout, type SerializedCard } from '@kindred-paths/shared';
import { BrowserPreview, draftToRenderables, type Renderable, type SetMetadata, type PreviewResult } from '@kindred-paths/renderer/cardconjurer/browser';

// Match the gallery URL so an already decoded card can cover renderer startup.
type PreviewMode = 'measure' | 'browse' | 'live';
type SavedImage = { card: SerializedCard; side: number; thumb: string; detail: string };
function SavedFace({ urls, selected, browse, onError }: {
  urls: SavedImage; selected?: boolean; browse: boolean; onError?: () => void;
}) {
  const [thumb, setThumb] = useState<'pending' | 'loaded' | 'failed'>('pending');
  const [detail, setDetail] = useState<'idle' | 'loading' | 'loaded'>('idle');
  // Keep the sharper image in place through the transition to live rendering.
  useEffect(() => {
    if (browse && selected && detail === 'idle') setDetail('loading');
  }, [browse, selected, detail]);
  if (thumb === 'failed') return null;
  return <>
    {thumb === 'pending' && detail !== 'loaded' && <CardSkeleton card={urls.card} side={urls.side} />}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="absolute inset-0 h-full w-full" src={urls.thumb} alt=""
      loading={selected ? 'eager' : 'lazy'} onLoad={() => setThumb('loaded')}
      onError={() => { setThumb('failed'); onError?.(); }} />
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {detail !== 'idle' && <img className={`absolute inset-0 h-full w-full ${detail === 'loaded' ? '' : 'opacity-0'}`}
      src={urls.detail} alt="" onLoad={() => setDetail('loaded')} />}
  </>;
}

function PreviewFace({ value, index, label, paused, selected, nativeSize, onSelect, saved, dirty, mode, onSavedError }: {
  saved?: SavedImage; dirty?: boolean; mode: PreviewMode; onSavedError?: () => void;
  value?: Renderable; index: number; label: string; paused?: string; nativeSize?: boolean; selected?: boolean; onSelect?: () => void;
}) {
  const deferred = mode !== 'live';
  const canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<BrowserPreview | null>(null);
  const [status, setStatus] = useState('Preparing preview…');
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (deferred) return;
    const display = canvas.current!;
    // Chromium can alias fine strokes when CSS shrinks a 2010px canvas to a small
    // panel. Downsample from the original once per edit or resize, at display density.
    // The diagnostics page still exposes the full native raster for pixel checks.
    const source = nativeSize ? display : document.createElement('canvas');
    const paint = () => {
      if (source === display || !display.clientWidth) return;
      const width = Math.min(source.width, Math.round(display.clientWidth * Math.max(2, window.devicePixelRatio)));
      const height = Math.round(width * source.height / source.width);
      if (display.width !== width) display.width = width;
      if (display.height !== height) display.height = height;
      const ctx = display.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(source, 0, 0, width, height);
    };
    const observer = new ResizeObserver(paint);
    if (!nativeSize) {
      observer.observe(display);
      window.addEventListener('resize', paint);
    }
    const preview = new BrowserPreview(source, (result: PreviewResult) => {
      paint();
      setReady(true); setFailed(false); setStatus('Live preview');
      canvas.current!.dataset.revision = String(result.revision);
      canvas.current!.dataset.rendered = result.source;
      canvas.current!.dataset.elapsedMs = String(result.elapsedMs);
      canvas.current!.dataset.mode = result.mode;
    }, error => { setFailed(true); setStatus(error.message); });
    session.current = preview;
    return () => { observer.disconnect(); window.removeEventListener('resize', paint); preview.dispose(); session.current = null; };
  }, [nativeSize, deferred]);
  useEffect(() => {
    if (deferred) return;
    if (value) { setStatus(ready ? 'Updating preview…' : 'Preparing preview…'); session.current?.update(value); }
    else { session.current?.invalidate(); setStatus(paused ? 'Preview paused · last image retained' : 'Loading preview context…'); }
    // ready is presentation state, not a rendering dependency.
  }, [value, paused, deferred]);
  return <figure className="min-w-0 flex-1" aria-label={`${label} preview`} data-selected={selected}>
    <div className="relative aspect-[2010/2814] overflow-hidden rounded-lg bg-white">
      {!ready && !deferred && <div className="absolute inset-0 grid place-items-center p-5 text-center text-sm text-muted">{status}</div>}
      {!ready && saved && <SavedFace key={saved.thumb} urls={saved} selected={selected} browse={mode === 'browse'} onError={onSavedError} />}
      {!ready && saved && dirty && (
        <span className="absolute left-2 top-2 rounded bg-white/95 px-2 py-1 text-xs text-muted">Saved version</span>
      )}
      <canvas ref={canvas} data-preview-face={index} data-input={value ? JSON.stringify(value) : undefined} aria-label={`${label} card image`} className={`h-full w-full ${ready ? '' : 'invisible'}`} />
      {onSelect && <button type="button" className="absolute inset-0 rounded-xl" aria-label={`Edit ${label.toLowerCase()}`} aria-pressed={selected} onClick={onSelect} />}
    </div>
    <figcaption data-attention={failed || !!paused} className="mt-3 flex flex-wrap justify-between gap-1 text-xs text-muted"><span>{label}</span><span role="status">{deferred ? 'Saved card' : status}</span></figcaption>
    {failed && <button className="mt-2 text-xs font-medium text-navy-700 underline" onClick={() => {
      if (value) { setFailed(false); setStatus('Retrying preview…'); session.current?.update(value); }
    }}>Retry preview</button>}
  </figure>;
}

/** Saved images are only placeholders. Live rendering always uses the current draft. */
export function LiveCardPreview({ card, savedCard, dirty, activeFace, onFaceSelect, nativeSize, mode = 'live', onSavedError }: {
  mode?: PreviewMode; onSavedError?: () => void;
  card: SerializedCard; savedCard?: SerializedCard; dirty?: boolean; nativeSize?: boolean;
  activeFace?: number; onFaceSelect?: (index: number) => void;
}) {
  const savedUrls = useMemo(() => {
    if (!savedCard || savedCard.cid !== card.cid) return [];
    const key = cardPreviewKey(savedCard);
    const sides = new Layout(savedCard.layout).isDualRenderLayout() ? 2 : 1;
    const detail = process.env.NEXT_PUBLIC_KP_HOSTED === '1' ? 'preview' : 'png';
    return Array.from({ length: sides }, (_, i) => ({
      card: savedCard, side: i,
      thumb: `/api/render/${savedCard.cid}/${i}?variant=thumb&v=${key}`,
      detail: `/api/render/${savedCard.cid}/${i}?variant=${detail}&v=${key}`,
    }));
  }, [savedCard, card.cid]);
  const [context, setContext] = useState<{ key: string; sets: SetMetadata[] }>();
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);
  const [symbolRevision, setSymbolRevision] = useState(0);
  useEffect(() => {
    const changed = () => setSymbolRevision(n => n + 1);
    window.addEventListener('kp-symbol-change', changed);
    return () => window.removeEventListener('kp-symbol-change', changed);
  }, []);
  const contextKey = JSON.stringify({ tags: { set: card.tags?.set, author: card.tags?.author }, rarity: card.rarity });
  useEffect(() => {
    if (mode !== 'live') return;
    const controller = new AbortController();
    appFetch('/api/renderer/context', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: contextKey, signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error('Could not load preview context'); return response.json(); })
      .then(sets => { setContext({ key: contextKey, sets }); setError(undefined); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [contextKey, retry, mode, symbolRevision]);
  const { values, renderError } = useMemo(() => {
    if (context?.key === contextKey) {
      try { return { values: draftToRenderables(card, context.sets), renderError: error }; }
      catch (e) { return { values: [] as Renderable[], renderError: e instanceof Error ? e.message : String(e) }; }
    }
    return { values: [] as Renderable[], renderError: error };
  }, [card, context, contextKey, error]);
  const count = new Layout(card.layout).isDualRenderLayout() ? 2 : 1;
  return <div className="w-full" data-live-preview>
    <div className="flex items-start justify-center gap-4">
      {Array.from({ length: count }, (_, i) => <PreviewFace key={`${card.cid}-${i}-${symbolRevision}`} value={values[i]} index={i} paused={renderError}
        saved={savedUrls[i]} dirty={dirty} mode={mode} onSavedError={onSavedError}
        nativeSize={nativeSize} selected={count === 1 || activeFace === i} onSelect={count > 1 && onFaceSelect ? () => onFaceSelect(i) : undefined}
        label={count === 2 ? i === 0 ? 'Front face' : 'Back face' : card.layout === 'adventure' ? 'Main face + adventure' : 'Card'} />)}
    </div>
    {renderError && <p role="alert" className="mt-3 text-sm text-amber-800">Preview paused: {renderError}. Your draft is still editable. <button className="underline" onClick={() => setRetry(r => r + 1)}>Retry preview</button></p>}
  </div>;
}
