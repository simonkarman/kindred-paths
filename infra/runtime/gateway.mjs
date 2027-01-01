import { readFile } from 'node:fs/promises';
import { connect } from './keys.mjs';
import { digest } from './images.mjs';
import { readCards, scoped, printed } from './state.mjs';

// Shared by the gallery and editor. Only named public files bypass authentication.
const publicAssets = new Map([
  ['/manifest.webmanifest', 'application/manifest+json'],
  ['/icon-192.png', 'image/png'],
  ['/icon-512.png', 'image/png'],
  ['/maskable-512.png', 'image/png'],
  ['/favicon.ico', 'image/x-icon'],
  ['/favicon-32.png', 'image/png'],
  ['/icon.svg', 'image/svg+xml'],
  ['/apple-touch-icon.png', 'image/png'],
]);

const renderPath = /^\/api\/render\/([a-z0-9]{8})\/([01])$/;
const cardPath = /^\/card\/([a-z0-9]{8})(?:\/[^/]+)?\/?$/;
const ai = new Set(['/api/ai/models', '/api/editor/ai', '/api/workspace/chat']);

function reject(res, status = 404) {
  const error = status === 401 ? 'Sign in again to continue' : 'Request unavailable';
  return res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error }));
}

// Lambda dispatches one request per execution environment. Never proxy arbitrary
// guest paths, headers, cookies, or query parameters into the editor.
export function gateway({ auth, data, root, query, origin, loadKey, proxy, images, keys }) {
  const catalog = () => data.catalog ? data.catalog() : readCards(root);
  async function guest(req, res, url) {
    const path = url.pathname;
    if (path === '/gallery.js' || path === '/gallery.css') {
      const file = await readFile(new URL('.' + path, import.meta.url));
      res.setHeader('Cache-Control', 'private, max-age=86400');
      return res.writeHead(200, { 'Content-Type': path.endsWith('js') ? 'text/javascript' : 'text/css' }).end(file);
    }
    const render = path.match(renderPath), link = path.match(cardPath);
    if (!render && !link && !['/', '/search', '/api/cards'].includes(path)) return reject(res);
    await data.load(true);
    const allowed = scoped(await catalog(), data.library?.id() ? 'public=true' : query);
    if (render || link) {
      const card = allowed.find(card => card.cid === (render ?? link)[1]);
      if (!card) return reject(res);
      if (render) return images.serve(req, res, card, Number(render[2]), url.searchParams.get('variant'));
    }
    const cards = allowed.map(printed);
    if (path === '/api/cards') {
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(cards));
    }
    const html = await readFile(new URL('./public.html', import.meta.url), 'utf8');
    const thumbs = await images.thumbnails(allowed);
    // Escape the raw-text script terminator, even for an editor-supplied card name.
    const json = JSON.stringify({ cards, thumbs }).replaceAll('<', '\\u003c');
    const page = html.replaceAll('__RELEASE__', process.env.KP_RELEASE ?? 'local').replace('__CARDS__', () => json);
    const etag = '"' + digest(page) + '"';
    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) return res.writeHead(304).end();
    return res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'",
    }).end(page);
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const url = new URL(req.url, origin);
    const path = url.pathname;
    if (url.origin !== origin || path.startsWith('//')) return reject(res);
    if (path === '/mcp') return connect(req, res, { keys, origin, data, proxy, images });
    const write = req.method === 'POST';
    if (!write && req.method !== 'GET' && req.method !== 'HEAD') return reject(res, 405);
    const contentType = publicAssets.get(path);
    if (!write && contentType) {
      const file = await readFile(new URL('../../apps/web/public' + path, import.meta.url));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.writeHead(200, { 'Content-Type': contentType }).end(file);
    }
    if (!write && path.startsWith('/auth/')) return auth.route(req, res, url);
    if (!write && ['/gallery.js', '/gallery.css'].includes(path)) return guest(req, res, url);
    if (!await auth.authorized(req, res)) return write ? reject(res, 401) : guest(req, res, url);
    if (write && (req.headers.origin !== origin || !/^application\/json\b/i.test(req.headers['content-type'] ?? ''))) {
      return reject(res, 403);
    }
    if (path === '/api/mcp/keys') return keys.manage(req, res);
    const artwork = !write && (path === '/api/editor/art' || path.startsWith('/api/renderer/assets/local_art/'));
    const customSymbol = path.startsWith('/api/renderer/assets/img/setSymbols/official/custom/');
    const asset = !write && (path.startsWith('/_next/static/') || path.startsWith('/api/renderer/assets/')
      || path === '/api/renderer/bootstrap');
    const image = !write && path.match(renderPath);
    if (!asset || artwork || customSymbol) await data.load(!!image || artwork);
    if (artwork && data.library?.id()) return data.library.serve(req, res, url);
    if (image && (data.library?.id() || url.searchParams.get('force') !== 'true')) {
      const card = (await catalog()).find(card => card.cid === image[1]);
      if (!card) return reject(res);
      return images.serve(req, res, card, Number(image[2]), url.searchParams.get('variant'), !!url.searchParams.get('rv'));
    }
    if (ai.has(path)) await loadKey();
    const headers = {};
    for (const key of ['rsc', 'next-router-state-tree', 'next-router-prefetch', 'next-url', 'accept']) {
      if (req.headers[key]) headers[key] = req.headers[key];
    }
    let body;
    if (write) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      body = Buffer.concat(chunks);
      headers['content-type'] = 'application/json';
    }
    const result = await proxy(path + url.search, { headers, method: req.method, body });
    const output = Buffer.from(await result.arrayBuffer());
    if (write) {
      if (!result.ok) data.invalidate();
      else await data.save();
    }
    for (const key of ['content-type', 'content-security-policy', 'vary', 'content-disposition']) {
      const value = result.headers.get(key);
      if (value) res.setHeader(key, value);
    }
    if (result.headers.has('location')) {
      const target = new URL(result.headers.get('location'), origin);
      res.setHeader('Location', origin + target.pathname + target.search);
    }
    if (asset && result.ok) res.setHeader('Cache-Control', customSymbol ? 'private, no-store' : 'private, max-age=3600');
    res.writeHead(result.status).end(output);
  }

  return (req, res) => handle(req, res).catch(error => {
    data.invalidate();
    const conflict = [409, 412].includes(error.$metadata?.httpStatusCode);
    console.error('Pilot request failed', error.name, error.code);
    if (res.headersSent) return res.end();
    if (conflict) return res.writeHead(409, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ error: 'Another save finished first. Reload to review the latest version.' }));
    reject(res, 500);
  });
}
