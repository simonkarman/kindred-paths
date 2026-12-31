/** Browser-only entry point. No Node imports or PNG encoding on the interactive path. */
import { positionArt, type ArtFit } from './art-placement.js';
import { applyText, driveRender } from './driver.js';
import { computePlaneswalkerData } from './planeswalker-data.js';
import type { CCContext } from './frame.js';
import type { Renderable } from './renderable.js';
export { draftToRenderables } from './renderable.js';
export type { Renderable, SetMetadata } from './renderable.js';

/** Everything that can affect frame selection or geometry; uncertain changes rebuild. */
export function structureKey(r: Renderable): string {
  const { name, rules, manaCost, typeLine, pt, loyalty, loyaltyAbilities, adventure, transform, mdfc, artPlacement, ...structure } = r;
  void artPlacement; void name; void typeLine; void loyalty; void loyaltyAbilities;
  const pw = computePlaneswalkerData(r);
  return JSON.stringify({
    ...structure, pt: !!pt, hasRules: r.isToken || r.supertype === 'basic' ? r.hasRules : undefined,
    // CC inspects hybrid syntax as well as derived colors. Generic quantities stay warm.
    manaShape: manaCost.replace(/\{\d+\}/g, ''),
    landRules: r.types.includes('land') ? rules : undefined,
    planeswalker: pw && { size: pw.size, geometry: pw.abilities.map(a => [a.height, a.startHeight, a.cost]) },
    adventure: adventure && { color: adventure.color, type: adventure.type, manaShape: adventure.manaCost.replace(/\{\d+\}/g, '') },
    transform: transform?.side,
    mdfc: mdfc && { side: mdfc.side, color: mdfc.otherFrameColor },
  });
}

export type PreviewResult = { revision: number; mode: 'build' | 'text'; elapsedMs: number; source: string };
type Host = { fit?: ArtFit; frame: HTMLIFrameElement; ctx: CCContext; dispose: () => void };

/** Bound asynchronous CC work; disposal rejects immediately and frees the caller's queue. */
function bounded<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => finish(new Error('Preview disposed'));
    const timer = setTimeout(() => finish(new Error('Preview timed out. Retry to reload its assets.')), 30000);
    function finish(error?: unknown, value?: T) {
      clearTimeout(timer); signal.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(value as T);
    }
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    promise.then(value => finish(undefined, value), error => finish(error));
  });
}

async function boot(bootstrapUrl: string, signal: AbortSignal): Promise<Host> {
  const frame = document.createElement('iframe');
  frame.title = 'Card rendering engine';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1000px;height:1000px;visibility:hidden;pointer-events:none';
  function dispose() { signal.removeEventListener('abort', dispose); frame.remove(); }
  signal.addEventListener('abort', dispose, { once: true });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => done(new Error('Preview engine timed out')), 30000);
      function done(error?: Error) {
        clearTimeout(timer); signal.removeEventListener('abort', abort); if (error) reject(error); else resolve();
      }
      function abort() { done(new Error('Preview disposed')); }
      signal.addEventListener('abort', abort, { once: true });
      frame.onload = () => done();
      frame.onerror = () => done(new Error('Could not load preview engine'));
      frame.src = bootstrapUrl;
      document.body.append(frame);
    });
    // CardConjurer's untyped global API is contained at this single host boundary.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sandbox = frame.contentWindow as any;
    if (!sandbox?.kpReady) throw new Error('Preview engine failed to initialize');
    await bounded(sandbox.kpReady, signal);
    // CC's UI debouncers must never redraw outside our explicit rendering transaction.
    sandbox.clearTimeout(sandbox.writingText);
    sandbox.clearTimeout(sandbox.autoFrameTimer);
    sandbox.drawTextBuffer = () => {};
    sandbox.autoFrameBuffer = () => {};
    // Explicit failures belong to the host; CC otherwise silently swaps missing assets for blank.png.
    sandbox.art.onerror = null;
    sandbox.setSymbol.onerror = null;
    sandbox.watermark.onerror = null;
    if (signal.aborted) throw new Error('Preview disposed');
    // Dense rules retry the same words at nearby font sizes. Native measureText calls
    // repeatedly flush browser text work; cache exact metrics within this private host.
    const textContext = sandbox.lineContext as CanvasRenderingContext2D;
    const measure = textContext.measureText.bind(textContext);
    const metrics = new Map<string, TextMetrics>();
    sandbox.document.fonts.addEventListener('loading', () => metrics.clear());
    sandbox.document.fonts.addEventListener('loadingdone', () => metrics.clear());
    textContext.measureText = (text: string) => {
      const key = JSON.stringify([text, textContext.font, textContext.direction, textContext.fontKerning,
        textContext.fontStretch, textContext.fontVariantCaps, textContext.letterSpacing,
        textContext.wordSpacing, textContext.textRendering, textContext.textAlign, textContext.textBaseline]);
      const existing = sandbox.document.fonts.status === 'loaded' ? metrics.get(key) : undefined;
      if (existing) return existing;
      const result = measure(text);
      if (metrics.size >= 4096) metrics.clear();
      if (sandbox.document.fonts.status === 'loaded') metrics.set(key, result);
      return result;
    };
    const ctx: CCContext = {
      sandbox, card: sandbox.card, document: sandbox.document,
      loadFrameScript: async src => { await sandbox.loadScript(src); await sandbox.kpSettle(); },
      settle: () => sandbox.kpSettle(), renderDate: sandbox.kpRenderDate,
    };
    return { frame, ctx, dispose: () => { signal.removeEventListener('abort', dispose); dispose(); } };
  } catch (error) { dispose(); throw error; }
}

/** One live face plus one replacement during a rebuild. Calls coalesce; only the newest revision publishes. */
export class BrowserPreview {
  private host?: Host;
  private key?: string;
  private revision = 0;
  private pending?: { value: Renderable; revision: number; started: number };
  private running = false;
  private controller = new AbortController();

  constructor(
    private canvas: HTMLCanvasElement,
    private onResult: (result: PreviewResult) => void = () => {},
    private onError: (error: Error) => void = () => {},
    private bootstrapUrl = '/api/renderer/bootstrap',
  ) {}

  update(value: Renderable): void {
    if (this.controller.signal.aborted) return;
    this.pending = { value: structuredClone(value), revision: this.revision += 1, started: performance.now() };
    void this.drain();
  }

  /** Invalidate an incomplete/invalid draft without dropping the last good image. */
  invalidate(): void { this.revision += 1; this.pending = undefined; }

  dispose(): void {
    this.invalidate();
    this.controller.abort();
    this.host?.dispose();
    this.host = undefined;
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    while (this.pending && !this.controller.signal.aborted) {
      const job = this.pending;
      this.pending = undefined;
      let replacement: Host | undefined;
      try {
        const key = structureKey(job.value);
        const rebuild = !this.host || this.key !== key;
        if (rebuild) replacement = await boot(this.bootstrapUrl, this.controller.signal);
        const host = replacement ?? this.host!;
        const { sandbox } = host.ctx;
        const drawFrames = sandbox.drawFrames, drawCard = sandbox.drawCard;
        let framesRequested = false;
        sandbox.drawFrames = () => { framesRequested = true; };
        sandbox.drawCard = () => {};
        try {
          await bounded((async () => {
            if (rebuild) await driveRender(job.value, host.ctx);
            else await applyText(job.value, host.ctx);
            await host.ctx.settle?.();
            const fontsBeforeDraw = sandbox.document.fonts.ready;
            await sandbox.drawText();
            const loadedNewImages = sandbox.kpImages.size > 0;
            // Newly used fonts (italic, small caps, mana) must finish before the final draw.
            const loaded = await sandbox.FontLoadTracker.waitForAll();
            // The font API resolves with no matches when the stylesheet omits a family.
            // Never publish the browser's fallback glyphs as a finished preview or PNG.
            const missing = loaded?.findIndex((faces: FontFace[]) => faces.length === 0);
            if (missing >= 0) throw new Error('Missing card font: ' + [...sandbox.FontLoadTracker.fonts][missing]);
            // CC tracks base families but not every italic/bold extension actually used by canvas.
            await sandbox.document.fonts.ready;
            for (const face of sandbox.document.fonts) {
              if (face.status === 'error') throw new Error('Card font failed to load: ' + face.family);
            }
            await host.ctx.settle?.();
            // PW cost overlays use text on a separate canvas. Rebind after fonts are ready,
            // because drawText alone cannot repair an overlay drawn with a fallback font.
            if (rebuild) {
              await applyText(job.value, host.ctx);
              await sandbox.bottomInfoEdited();
            }
            // Warm text with settled fonts/assets needs one draw. A fresh font-ready
            // promise identifies a font load started by this draw, even if already resolved.
            if (rebuild || loadedNewImages || fontsBeforeDraw !== sandbox.document.fonts.ready) {
              await sandbox.drawText();
            }
          })(), this.controller.signal);
        } finally { sandbox.drawFrames = drawFrames; sandbox.drawCard = drawCard; }
        if (job.value.art) {
          const { artX, artY, artZoom, artRotate } = sandbox.card;
          host.fit ??= { artX, artY, artZoom, artRotate };
          Object.assign(sandbox.card, positionArt(host.fit, sandbox.art, sandbox.card, job.value.artPlacement));
        }
        if (rebuild || framesRequested) sandbox.drawFrames();
        else sandbox.drawCard();
        if (job.revision !== this.revision || this.controller.signal.aborted) { replacement?.dispose(); continue; }
        if (replacement) { this.host?.dispose(); this.host = replacement; }
        this.key = key;
        // Canvas-to-canvas copy is synchronous; no data URL, PNG, fetch, or fixed debounce.
        if (this.canvas.width !== sandbox.cardCanvas.width) this.canvas.width = sandbox.cardCanvas.width;
        if (this.canvas.height !== sandbox.cardCanvas.height) this.canvas.height = sandbox.cardCanvas.height;
        const output = this.canvas.getContext('2d')!;
        output.clearRect(0, 0, this.canvas.width, this.canvas.height);
        output.drawImage(sandbox.cardCanvas, 0, 0);
        const result = { revision: job.revision, mode: rebuild ? 'build' as const : 'text' as const,
          elapsedMs: performance.now() - job.started, source: JSON.stringify(job.value) };
        this.onResult(result);
      } catch (error) {
        replacement?.dispose();
        // A failed partial update must never be reused as a valid warm session.
        this.key = undefined;
        this.host?.dispose(); this.host = undefined;
        if (job.revision === this.revision && !this.controller.signal.aborted) {
          this.onError(error instanceof Error ? error : new Error(String(error)));
        }
      }
    }
    this.running = false;
  }
}
