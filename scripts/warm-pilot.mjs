// Run after a successful pilot deployment. No credentials. Request only cards the
// public gateway has already authorized. Bound this to one screen of the pilot.
const base = 'https://kindred-paths.aws.karman.dev';
async function get(path) {
  const response = await fetch(base + path, { redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error('Public gallery request failed with HTTP ' + response.status);
  return response;
}
const catalog = await (await get('/api/cards')).json();
if (!Array.isArray(catalog) || !catalog.length) throw new Error('No public cards. Check the pilot set configuration.');
const queue = [];
for (const { cid, layout } of catalog.slice(0, 24)) {
  if (!/^[a-z0-9]{8}$/.test(cid)) throw new Error('Unexpected public card ID');
  queue.push(cid + '/0');
  if (layout === 'transform' || layout === 'modal') queue.push(cid + '/1');
}

async function worker() {
  while (queue.length) {
    const face = queue.shift();
    const response = await get('/api/render/' + face + '?variant=thumb');
    const data = Buffer.from(await response.arrayBuffer());
    if (response.headers.get('content-type') !== 'image/webp' || data.toString('ascii', 8, 12) !== 'WEBP')
      throw new Error('No thumbnail for ' + face);
    console.log('Ready', face, data.length, 'bytes');
  }
}
await Promise.all([worker(), worker(), worker()]);
const home = await (await get('/')).text();
const embedded = home.match(/data:image\/webp;base64,/g)?.length ?? 0;
if (!embedded) throw new Error('No cached thumbnails in the public page');
console.log(embedded + ' front thumbnails embedded in the public gallery.');
