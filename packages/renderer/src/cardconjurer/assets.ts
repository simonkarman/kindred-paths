/** Node-callable resource operations. HTTP only translates bytes and content types. */
import { readFile, realpath, readdir } from 'node:fs/promises';
import { resolve, sep, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const getCollectionPath = () => resolve(process.env.KP_COLLECTION_PATH || resolve(repo, 'collection'));
const ccRoot = () => resolve(process.env.KP_CARDCONJURER_PATH || resolve(repo, 'packages/renderer/external/cardconjurer'));

const prefix = '/api/renderer/assets';
const types: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2',
};

export async function readRendererAsset(parts: string[]): Promise<{ bytes: Uint8Array; contentType: string }> {
  if (parts.some(p => !p || p === '.' || p === '..' || p.includes('/') || p.includes('\\'))) throw new Error('Invalid asset path');
  let root = ccRoot(), path = parts;
  if (parts[0] === 'local_art') { root = resolve(getCollectionPath(), 'art'); path = parts.slice(1); }
  if (parts.slice(0, 4).join('/') === 'img/setSymbols/official/custom') {
    root = resolve(getCollectionPath(), 'symbols'); path = parts.slice(4);
  }
  if (!['js', 'css', 'fonts', 'img', 'local_art'].includes(parts[0])) throw new Error('Unsupported asset');
  const base = await realpath(root);
  let file: string;
  try {
    file = await realpath(resolve(base, ...path));
  } catch (error) {
    // Card Conjurer tries the official symbol for every three-letter set without a custom SVG.
    // Unpublished sets often have none. Match the Node renderer's blank symbol without
    // swallowing failures for artwork, custom symbols or broken frame assets.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT'
      && /^img\/setSymbols\/official\/[a-z0-9]{3}-[curm]\.svg$/.test(parts.join('/'))) {
      return { bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'), contentType: 'image/svg+xml' };
    }
    throw error;
  }
  if (!file.startsWith(base + sep)) throw new Error('Invalid asset path');
  const contentType = types[extname(file).toLowerCase()];
  if (!contentType) throw new Error('Unsupported asset type');
  let bytes = await readFile(file);
  if (contentType === 'text/javascript') {
    // Vendored code remains untouched. Scoped URLs also cover dynamic script/XHR loads.
    let source = bytes.toString().replace(/(['"`])\/(js|img|fonts|css)\//g, `$1${prefix}/$2/`);
    source = source.replace("loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js');", '');
    bytes = Buffer.from(source);
  }
  return { bytes, contentType };
}

// Hosted Card Conjurer eagerly loads over a hundred small symbols. Bundle the
// pinned base symbols once to avoid a separate Lambda invocation for each one.
let symbols: Promise<string> | undefined;
async function inlineSymbols() {
  const dir = resolve(ccRoot(), 'img/manaSymbols');
  const files = (await readdir(dir)).filter(file => /\.(svg|png)$/i.test(file)).sort();
  const entries = await Promise.all(files.map(async file => {
    const data = await readFile(resolve(dir, file), 'base64');
    return [prefix + '/img/manaSymbols/' + file, 'data:' + types[extname(file)] + ';base64,' + data];
  }));
  return JSON.stringify(Object.fromEntries(entries)).replaceAll('<', '\\u003c');
}

export async function rendererBootstrap(): Promise<string> {
  let body = await readFile(resolve(ccRoot(), 'creator/index.html'), 'utf8');
  body = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '');
  body = body.replace(/(['"])\/(js|img|fonts|css)\//g, `$1${prefix}/$2/`);
  const hosted = process.env.KP_HOSTED === '1';
  const manaImages = hosted ? await (symbols ??= inlineSymbols()) : '{}';
  const date = process.env.KP_RENDER_DATE ?? new Date().toISOString().slice(0, 10);
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${prefix}/css/style-9.css">
<script>
// Private in-memory CC preferences. Never read, clear, or modify the app's localStorage.
const preferences = new Map([['autoLoadFrameVersion', 'false']]);
Object.defineProperty(window, 'localStorage', {value: {
 getItem: k => preferences.get(k) ?? null, setItem: (k,v) => preferences.set(k,String(v)),
 removeItem: k => preferences.delete(k), clear: () => preferences.clear(),
}});
window.kpRenderDate = ${JSON.stringify(date)};
window.kpImages = new Set();
window.kpImageLoads = new WeakMap();
const kpSymbols = ${manaImages};
const imageSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
Object.defineProperty(HTMLImageElement.prototype, 'src', {get: imageSrc.get, set(value) {
 if (/^\\/(img|fonts|local_art)\\//.test(value)) value = '${prefix}' + value;
 if (Object.hasOwn(kpSymbols, value)) value = kpSymbols[value];
 // The hidden picker uses the URL to identify frames, but never displays thumbnails.
 if (${hosted} && this.parentElement && value.endsWith('Thumb.png')) this.loading = 'lazy';
 const previous = window.kpImageLoads.get(this); previous?.cancel();
 let finish;
 const promise = new Promise(resolve => { finish = resolve; });
 const loaded = () => { cleanup(); finish(undefined); };
 const failed = () => { cleanup(); finish(new Error('Could not load preview asset: ' + this.src)); };
 const cleanup = () => { this.removeEventListener('load', loaded); this.removeEventListener('error', failed); };
 window.kpImageLoads.set(this, {promise, cancel: () => { cleanup(); finish(undefined); }});
 this.addEventListener('load', loaded); this.addEventListener('error', failed);
 imageSrc.set.call(this, value);
 // Only track real rendering images; the hidden frame picker has optional missing thumbnails.
 if (!this.parentElement) window.kpImages.add(this);
}});
</script></head><body><div class="notification-container"></div>${body}
<script src="${prefix}/js/main-1.js"></script><script src="${prefix}/js/autoFrame.js"></script>
<script src="${prefix}/js/creator-23.js"></script>
<script>
const originalLoadScript = loadScript;
const scripts = new Set();
loadScript = src => {
 if (src.startsWith('/js/')) src = '${prefix}' + src;
 const promise = originalLoadScript(src); scripts.add(promise);
 promise.then(() => scripts.delete(promise), () => scripts.delete(promise)); return promise;
};
window.kpSettle = async () => {
 for (let pass = 0; pass < 20; pass++) {
  const images = [...window.kpImages]; window.kpImages.clear();
  await Promise.all([...scripts]);
  await Promise.all(images.map(async img => {
    // Await the actual load dispatch as well as decoding: CC's onload handlers set
    // symbol/art geometry. A decoded image alone does not prove those handlers ran.
    const error = await window.kpImageLoads.get(img)?.promise;
    if (error) throw error;
    // CC assigns blank then real URLs to the same image. A pending decode can be
    // cancelled by that reassignment; retry the current source, never hide a broken asset.
    for (let attempt = 0; attempt < 3; attempt++) {
      try { await img.decode(); return; }
      catch (error) {
        if (img.complete && img.naturalWidth > 0) return;
        if (attempt === 2 && !img.src.includes('blank.png')) throw new Error('Could not load preview asset: ' + img.src);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
  }));
  if (!scripts.size && !window.kpImages.size) return;
 }
 throw new Error('Preview assets did not settle');
};
window.kpReady = (async () => {
 // Explicitly establish the default template; no asynchronous startup pack may race the driver.
 await new Promise(resolve => window.addEventListener('load', resolve, {once:true}));
 await loadScript('/js/frames/packM15Regular-1.js');
 await document.querySelector('#loadFrameVersion').onclick();
 FontLoadTracker.start();
 await kpSettle();
 await drawText(); await FontLoadTracker.waitForAll();
})();
</script></body></html>`;
}
