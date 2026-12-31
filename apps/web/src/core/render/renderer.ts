// One shared browser process per server, launched lazily on the first cache miss.
import { createChromiumRenderer } from '@kindred-paths/renderer/cardconjurer/chromium';
import { withCache } from '@kindred-paths/renderer/cache';
import { getCacheDir } from '../config';

export type Renderer = Awaited<ReturnType<typeof createChromiumRenderer>>;

// Cached on globalThis (not just a module-level variable) so Next.js dev's fast-refresh
// module reloading doesn't accidentally spin up a second renderer instance.
const globalForRenderer = globalThis as unknown as { __kpRendererPromise?: Promise<Renderer> };

export function getRenderer(): Promise<Renderer> {
  if (!globalForRenderer.__kpRendererPromise) {
    globalForRenderer.__kpRendererPromise = createChromiumRenderer().then((renderer) =>
      withCache(renderer, { cacheDir: getCacheDir() }));
  }
  return globalForRenderer.__kpRendererPromise;
}
