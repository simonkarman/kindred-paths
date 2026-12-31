// Run from the repository root. Preparation and activation are deliberately separate.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile, rm, readdir, copyFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { requireValidCard, Layout } from '@kindred-paths/shared';
import { readCards, snapshot, scoped } from './runtime/state.mjs';
import { viewKey } from './runtime/library.mjs';
import { digest } from './runtime/images.mjs';
import { upload, originalArt } from './migration-assets.mjs';

const [mode, directory] = process.argv.slice(2);
if (!directory || !['prepare', 'stage', 'activate'].includes(mode))
  throw new Error('Specify prepare, stage or activate and a private staging directory');
const stage = resolve(directory), work = join(stage, 'import'), source = resolve('collection');
const destination = join(work, 'collection');
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
const head = () => git(source, 'rev-parse', 'HEAD');
const file = name => join(stage, name);
const json = async name => JSON.parse(await readFile(file(name), 'utf8'));
const write = (name, value) => writeFile(file(name), JSON.stringify(value), { mode: 0o600 });
async function prepare() {
  if (git(source, 'status', '--porcelain', '--', 'cards', 'sets', 'mechanics', 'symbols')) throw new Error('Review local changes first');
  const start = head();
  await mkdir(stage, { recursive: true, mode: 0o700 });
  await mkdir(work, { mode: 0o700 });
  await mkdir(destination);
  git(destination, 'init', '--template=', '-q', '-b', 'main');
  git(destination, 'config', 'user.name', 'Kindred Paths');
  git(destination, 'config', 'user.email', 'editor@kindred.invalid');
  await writeFile(join(destination, '.gitignore'), '/art/\n');
  for (const dir of ['mechanics', 'sets', 'symbols']) {
    await mkdir(join(destination, dir));
    for (const entry of await readdir(join(source, dir), { withFileTypes: true })) {
      if (!entry.isFile() || !/\.(svg|json|yml)$/i.test(entry.name)) continue;
      await copyFile(join(source, dir, entry.name), join(destination, dir, entry.name));
    }
  }
  const commits = git(source, 'log', '--first-parent', '-13', '--format=%H', '--', 'cards').split('\n').reverse();
  for (const ref of commits) {
    // Rebuild a card-only history. No source remotes, hooks, unrelated blobs or identity files.
    const tree = execFileSync('git', ['-C', source, 'archive', ref, '--', 'cards'], { maxBuffer: 16000000 });
    await rm(join(destination, 'cards'), { recursive: true, force: true });
    execFileSync('tar', ['-xf', '-', '-C', destination], { input: tree });
    const date = git(source, 'show', '-s', '--format=%cI', ref);
    const title = git(source, 'show', '-s', '--format=%s', ref);
    git(destination, 'add', '-A');
    execFileSync('git', ['-C', destination, '-c', 'core.hooksPath=/dev/null', 'commit', '--no-gpg-sign', '-q',
      '--allow-empty', '-m', title, '-m', 'Source: ' + ref], { env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
  }
  git(destination, 'repack', '-ad');
  const cards = await readCards(work);
  if (!cards.length || cards.length !== (await readdir(join(source, 'cards'))).length) throw new Error('Card inventory mismatch');
  for (const card of cards) requireValidCard(card);
  for (const name of await readdir(join(destination, 'cards'))) {
    const expected = await readFile(join(source, 'cards', name));
    if (!expected.equals(await readFile(join(destination, 'cards', name)))) throw new Error('Contents changed');
  }
  if (start !== head() || git(destination, 'status', '--porcelain')) throw new Error('Unstable source');
  const files = JSON.parse(await snapshot(work));
  await write('prepared.json', { files, start });
  console.log('Prepared', cards.length, 'cards from', commits.length, 'revisions. Compressed bytes', gzipSync(JSON.stringify(files)).length);
}

const Bucket = process.env.KP_BUCKET;
const s3 = new S3Client({});
const get = Key => s3.send(new GetObjectCommand({ Bucket, Key }));
async function stageLibrary() {
  const { files, start } = await json('prepared.json');
  if (start !== head() || JSON.stringify(files) !== await snapshot(work)) throw new Error('Staging input changed');
  const cards = await readCards(work), views = await json('views12.json');
  const art = await originalArt(cards, source, (...args) => upload(s3, Bucket, ...args));
  for (const card of cards.filter(c => !c.tags?.deleted)) {
    for (const side of new Layout(card.layout).isDualRenderLayout() ? [0, 1] : [0]) {
      const row = views[viewKey(card, side)];
      if (!row?.thumb || !row.preview) throw new Error('Missing gallery view ' + card.cid);
    }
  }
  const bytes = gzipSync(JSON.stringify({ files, art, views, start }));
  const library = digest(bytes);
  await upload(s3, Bucket, 'library/bases/' + library, bytes);
  await write('staged.json', { library, start, publicIds: scoped(cards, 'set:KMR').map(c => c.cid).sort() });
  console.log('Private library verified', cards.length, Object.keys(views).length, bytes.length);
}

async function activate() {
  const { library, start, publicIds } = await json('staged.json');
  if (head() !== start || git(source, 'status', '--porcelain', '--', 'cards')) throw new Error('Collection has changed');
  const current = scoped(await readCards(process.cwd()), 'set:KMR').map(c => c.cid).sort();
  if (publicIds.length !== 6 || JSON.stringify(publicIds) !== JSON.stringify(current)) throw new Error('Check publication scope');
  const bytes = Buffer.from(await (await get('library/bases/' + library)).Body.transformToByteArray());
  if (digest(bytes) !== library || JSON.parse(gunzipSync(bytes)).start !== start) throw new Error('Incorrect base');
  const prior = await get('pilot.json');
  const raw = Buffer.from(await prior.Body.transformToByteArray());
  const files = JSON.parse(raw);
  if (files.library || !files['collection/.git/HEAD'] || !prior.ETag) throw new Error('Expected the original pilot');
  const backup = 'backups/harbor-' + digest(raw) + '.json';
  await upload(s3, Bucket, backup, raw);
  const changes = {};
  for (const [file, value] of Object.entries(files)) {
    if (/^workspace\/[0-9a-f]{64}\/card-threads\/[a-f0-9-]{36}\.json$/.test(file)) {
      const thread = JSON.parse(Buffer.from(value, 'base64'));
      changes[file] = Buffer.from(JSON.stringify({ ...thread, archived: true })).toString('base64');
    }
    if (!/^workspace\/[0-9a-f]{64}\/workspace.json$/.test(file)) continue;
    const state = JSON.parse(Buffer.from(value, 'base64'));
    if (state.chats.some(c => c.busy)) throw new Error('Wait for any active chats to finish');
    // Keep sent conversations. Drop demo editor tabs and detach old card IDs from future prompts.
    const chats = state.chats.filter(c => c.messages.some(m => m.role === 'user')).map(c =>
      ({ ...c, closed: true, cardIds: [], prompt: '', scopeRevision: c.scopeRevision + 1,
        actions: c.actions.map(a => ({ ...a, status: a.status === 'proposed' ? 'rejected' : a.status })) }));
    const next = { schema: 1, revision: state.revision + 1, drafts: {}, editors: [], activeEditor: null, chats, activeChat: null, origins: {} };
    changes[file] = Buffer.from(JSON.stringify(next)).toString('base64');
  }
  const Body = JSON.stringify({ library, changes });
  await s3.send(new PutObjectCommand({ Bucket, Key: 'pilot.json', Body, IfMatch: prior.ETag, ContentType: 'application/json' }));
  if ((await (await get('pilot.json')).Body.transformToString()) !== Body) throw new Error('Check live version');
  console.log('Activated collection', start.slice(0, 8), 'public cards', publicIds.length, 'backup', backup);
}
if (mode === 'prepare') await prepare();
else if (!Bucket) throw new Error('Set KP_BUCKET');
else if (mode === 'stage') await stageLibrary();
else await activate();
