import { readFile } from 'node:fs/promises';
import { Layout } from '@kindred-paths/shared';
import { visible } from './state.mjs';

const renderPath = /^\/api\/render\/([a-z0-9]{8})\/([01])$/;
const cardPath = /^\/card\/([a-z0-9]{8})\/?$/;
const ai = new Set(['/api/ai/models', '/api/editor/ai', '/api/workspace/chat']);

function reject(res, status = 404) {
  const error = status === 401 ? 'Sign in again to continue' : 'Request unavailable';
  return res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error }));
}

// Lambda dispatches one request per execution environment. Never proxy arbitrary
// guest paths, headers, cookies, or query parameters into the editor.
export function gateway({ auth, data, root, query, origin, loadKey, proxy }) {
  async function guest(res, url) {
    const path = url.pathname;
    if (path === '/gallery.js' || path === '/gallery.css') {
      const file = await readFile(new URL('.' + path, import.meta.url));
      return res.writeHead(200, { 'Content-Type': path.endsWith('js') ? 'text/javascript' : 'text/css' }).end(file);
    }
    const render = path.match(renderPath), link = path.match(cardPath);
    if (!render && !link && !['/', '/search', '/api/cards'].includes(path)) return reject(res);
    if (path === '/api/cards' || link || render) {
      await data.load();
      const cards = await visible(root, query);
      if (path === '/api/cards') {
        return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(cards));
      }
      const card = cards.find(card => card.cid === (render ?? link)[1]);
      if (!card) return reject(res);
      if (render) {
        if (render[2] === '1' && !new Layout(card.layout).isDualRenderLayout()) return reject(res);
        const thumb = url.searchParams.get('variant') === 'thumb';
        const image = await proxy(path + (thumb ? '?variant=thumb' : ''));
        if (!image.ok || !/^image\/(png|webp)$/.test(image.headers.get('content-type'))) return reject(res, 502);
        return res.writeHead(200, { 'Content-Type': image.headers.get('content-type') }).end(Buffer.from(await image.arrayBuffer()));
      }
    }
    const html = await readFile(new URL('./public.html', import.meta.url));
    return res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'",
    }).end(html);
  }

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const url = new URL(req.url, origin);
    const path = url.pathname;
    if (url.origin !== origin || path.startsWith('//')) return reject(res);
    const write = req.method === 'POST';
    if (!write && req.method !== 'GET' && req.method !== 'HEAD') return reject(res, 405);
    if (!write && path.startsWith('/auth/')) return auth.route(req, res, url);
    if (!write && ['/gallery.js', '/gallery.css'].includes(path)) return guest(res, url);
    if (!await auth.authorized(req)) return write ? reject(res, 401) : guest(res, url);
    if (write && (req.headers.origin !== origin || !/^application\/json\b/i.test(req.headers['content-type'] ?? ''))) {
      return reject(res, 403);
    }
    const asset = !write && (path.startsWith('/_next/static/') || path.startsWith('/api/renderer/assets/')
      || path === '/api/renderer/bootstrap');
    if (!asset) await data.load();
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
    if (asset && result.ok) res.setHeader('Cache-Control', 'private, max-age=3600');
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
