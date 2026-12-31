/** Canonical PNGs use the same font rasterizer and Card Conjurer driver as V1's Chromium
 * and the live editor. Each face has an isolated page. Only the browser process is reused. */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Route } from 'playwright';
import type { SerializedCard } from '@kindred-paths/shared';
import type { Renderer } from '../interface.js';
import { getSetMetadataForCard } from './set-metadata.js';
import { cardToRenderable, type Renderable } from './renderable.js';
import { computeCardconjurerVersion } from './version.js';
import { readRendererAsset, rendererBootstrap } from './assets.js';
import type { BrowserPreview } from './browser.js';

const origin = 'https://kindred.invalid';
const prefix = '/api/renderer/assets/';
const bundle = join(dirname(fileURLToPath(import.meta.url)), 'preview-bundle.js');

// Nothing is served on a listening port. Only the local, scoped assets used in the editor
// can load, including when a card contains a URL. Never follow external network requests.
async function serve(route: Route) {
  const url = new URL(route.request().url());
  if (url.origin !== origin) return route.abort();
  if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
  if (url.pathname === '/api/renderer/bootstrap') {
    return route.fulfill({ contentType: 'text/html', body: await rendererBootstrap() });
  }
  if (!url.pathname.startsWith(prefix)) return route.abort();
  try {
    const parts = url.pathname.slice(prefix.length).split('/').map(decodeURIComponent);
    const asset = await readRendererAsset(parts);
    return route.fulfill({ contentType: asset.contentType, body: Buffer.from(asset.bytes) });
  } catch {
    return route.fulfill({ status: 404 });
  }
}

export async function createChromiumRenderer(): Promise<Renderer> {
  // The Lambda sandbox cannot run Chromium's normal zygote process tree.
  // One invocation renders one face. Never reuse a single-process browser after closing its context.
  const lambda = !!process.env.AWS_LAMBDA_FUNCTION_NAME;
  let instance: Promise<Browser> | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let users = 0;
  async function close() {
    clearTimeout(idle);
    const previous = instance;
    instance = undefined;
    if (previous) await (await previous).close();
  }
  function browser() {
    if (!instance) {
      const launched = chromium.launch(lambda ? {
        args: ['--no-zygote', '--single-process', '--disable-gpu', '--disable-dev-shm-usage', '--disable-setuid-sandbox'],
      } : {});
      instance = launched;
      const forget = () => { if (instance === launched) instance = undefined; };
      launched.then(b => b.once('disconnected', forget), forget);
    }
    return instance;
  }
  return {
    name: 'cardconjurer',
    version: 'chromium-' + chromium.executablePath() + '-' + computeCardconjurerVersion(),
    close,
    async render(input) {
      const card = input as SerializedCard & { __faceIndex?: number };
      const value = card.faces ? cardToRenderable(card, card.__faceIndex ?? 0, getSetMetadataForCard(card)) : input as Renderable;
      const start = performance.now();
      clearTimeout(idle);
      users += 1;
      try {
        const engine = await browser();
        const page = await engine.newPage({ serviceWorkers: 'block' });
        try {
          await page.route('**/*', serve);
          await page.goto(origin);
          await page.addScriptTag({ path: bundle });
          const result = await page.evaluate(async (data) => {
            const { BrowserPreview: Preview } = (window as unknown as { Kindred: { BrowserPreview: typeof BrowserPreview } }).Kindred;
            const canvas = document.createElement('canvas');
            let session: BrowserPreview | undefined;
            try {
              await new Promise<void>((resolve, reject) => {
                session = new Preview(canvas, () => resolve(), reject);
                session.update(data);
              });
              return { width: canvas.width, height: canvas.height, png: canvas.toDataURL('image/png').split(',')[1] };
            } finally { session?.dispose(); }
          }, value);
          return { ...result, png: Buffer.from(result.png, 'base64'), timings: { totalMs: performance.now() - start } };
        } finally { await page.close(); }
      } finally {
        users -= 1;
        if (lambda && !users) await close();
        else if (!users && instance) idle = setTimeout(() => void close(), 30000);
      }
    },
  };
}
