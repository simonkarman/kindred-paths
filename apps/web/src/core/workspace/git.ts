import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { realpath, readdir, readFile } from 'node:fs/promises';
import { relative, join } from 'node:path';
import {
  canonical,
  CardIdSchema,
  SerializedCardSchema,
  changedProperties,
  type SerializedCard,
  type RecentChanges,
} from '@kindred-paths/shared';
import { getCardsDir, getCollectionPath, getWorkspaceDir } from '../config';

const exec = promisify(execFile);
async function git(...args: string[]): Promise<string> {
  return (
    await exec('git', ['-C', getCollectionPath(), ...args], { maxBuffer: 16 * 1024 * 1024, timeout: 10000 })
  ).stdout;
}
const cidOf = (path: string) => /--([a-z0-9]{8})\.json$/.exec(path)?.[1];

// Read just the affected HEAD blobs with one process. Byte lengths matter for
// non-ASCII names, reminder text and flavor text.
async function readBlobs(hashes: string[]): Promise<string[]> {
  if (!hashes.length) return [];
  const task = exec('git', ['-C', getCollectionPath(), 'cat-file', '--batch'], {
    encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 10000,
  });
  task.child.stdin?.on('error', () => { /* exec reports an early exit */ });
  task.child.stdin?.end(hashes.join('\n') + '\n');
  const { stdout } = await task;
  let offset = 0;
  return hashes.map(hash => {
    const end = stdout.indexOf(10, offset);
    const [oid, type, size] = stdout.toString('ascii', offset, end).split(' ');
    if (oid !== hash || type !== 'blob' || !/^\d+$/.test(size)) throw new Error('Invalid Git blob');
    offset = end + 1 + Number(size);
    const content = stdout.toString('utf8', end + 1, offset);
    offset += 1;
    return content;
  });
}

function parseCard(cid: string, text: string) {
  return SerializedCardSchema.parse({ ...JSON.parse(text), cid: CardIdSchema.parse(cid) });
}
export async function getRecentChanges(): Promise<RecentChanges> {
  try {
    const head = (await git('rev-parse', 'HEAD')).trim();
    const root = (await git('rev-parse', '--show-toplevel')).trim();
    const prefix = relative(root, await realpath(getCardsDir())).replaceAll('\\', '/') + '/';
    const [tracked, untracked, tree, files] = await Promise.all([
      git('diff', '--name-only', '--no-renames', '--no-ext-diff', '-z', head, '--', 'cards/'),
      git('ls-files', '--others', '--exclude-standard', '-z', '--', 'cards/'),
      git('ls-tree', '-r', '--full-tree', '-z', head, '--', prefix),
      readdir(getCardsDir(), { withFileTypes: true }),
    ]);
    const ids = new Set((tracked + untracked).split('\0').map(cidOf).filter(Boolean));
    const blobs = tree.split('\0').flatMap(entry => {
      const cid = cidOf(entry);
      if (!cid || !ids.has(cid)) return [];
      return [{ cid, hash: entry.split('\t', 1)[0].split(' ')[2] }];
    });
    const texts = await readBlobs(blobs.map(b => b.hash));
    const previous = new Map(blobs.map(({ cid }, i) => [cid, parseCard(cid, texts[i])]));
    const current = new Map<string, SerializedCard>();
    for (const file of files) {
      const cid = cidOf(file.name);
      if (cid && ids.has(cid) && file.isFile())
        current.set(cid, parseCard(cid, await readFile(join(getCardsDir(), file.name), 'utf8')));
    }
    const changes: RecentChanges['changes'] = [];
    for (const cid of new Set([...previous.keys(), ...current.keys()])) {
      const before = previous.get(cid),
        after = current.get(cid);
      const properties = before && after ? changedProperties(before, after) : ['card'];
      if (properties.length)
        changes.push({
          cid,
          name: (after ?? before)!.faces[0].name,
          status: !before ? 'created' : !after ? 'missing' : 'modified',
          properties,
          before,
          after,
        });
    }
    return { head, changes };
  } catch {
    return { head: null, changes: [], error: 'Recent changes need a readable Git HEAD in this collection.' };
  }
}

export type Checkpoint = { revision: string; date: string; subject: string; previous: string };
export async function cardCheckpoints(): Promise<Checkpoint[]> {
  const log = await git('log', '--first-parent', '-13', '--format=%H%x00%cI%x00%s', '--', 'cards');
  const revisions = log.trimEnd().split('\n').map(line => line.split('\0'));
  return revisions.slice(0, -1).map(([revision, date, subject], index) => ({
    revision, date, subject, previous: revisions[index + 1][0],
  }));
}

export async function checkpointChanges(revision: string): Promise<RecentChanges> {
  const checkpoint = (await cardCheckpoints()).find(row => row.revision === revision);
  if (!checkpoint) throw new Error('Checkpoint unavailable. Refresh recent changes.');
  const raw = await git('diff', '--raw', '--no-abbrev', '--no-renames', '--no-ext-diff', '-z', checkpoint.previous, revision, '--', 'cards/');
  const fields = raw.split('\0'), ids = new Map<string, { before?: string; after?: string }>();
  const hashes = new Set<string>();
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const cid = cidOf(fields[i + 1]);
    if (!cid) continue;
    const [, , before, after] = fields[i].split(' ');
    const pair = ids.get(cid) ?? {};
    if (!/^0+$/.test(before)) { hashes.add(before); pair.before = before; }
    if (!/^0+$/.test(after)) { hashes.add(after); pair.after = after; }
    ids.set(cid, pair);
  }
  const texts = await readBlobs([...hashes]);
  const blobs = new Map([...hashes].map((hash, i) => [hash, texts[i]]));
  const changes: RecentChanges['changes'] = [];
  for (const [cid, pair] of ids) {
    const before = pair.before ? parseCard(cid, blobs.get(pair.before)!) : undefined;
    const after = pair.after ? parseCard(cid, blobs.get(pair.after)!) : undefined;
    changes.push({ cid, name: (after ?? before)!.faces[0].name, before, after,
      properties: before && after ? changedProperties(before, after) : ['card'],
      status: !before ? 'created' : !after ? 'missing' : 'modified' });
  }
  return { head: checkpoint.previous, changes };
}

// Use the card ID across file renames. Only Git-provided hashes reach cat-file.
// Older card schemas are still inspectable as JSON.
export async function cardVersions(id: string) {
  const cid = CardIdSchema.parse(id);
  const versions: { at: string; label: string; card: SerializedCard }[] = [];
  let gitAvailable = true;
  try {
    const log = await git('log', '--raw', '--no-abbrev', '--no-renames', '-z',
      '--format=%x1e%H%x00%cI%x00%s%x00', '--', 'cards/*--' + cid + '.json');
    const entries = log.split('\x1e').slice(1).flatMap(entry => {
      const [commit, at, title, ...files] = entry.split('\0');
      const hash = files.map(line => /^:100\d{3} 100\d{3} [0-9a-f]+ ([0-9a-f]+) M$|^:000000 100\d{3} [0-9a-f]+ ([0-9a-f]+) A$/.exec(line.trim()))
        .map(match => match?.[1] ?? match?.[2]).find(Boolean);
      return hash ? [{ at, hash, label: commit.slice(0, 8) + ' · ' + title }] : [];
    });
    const texts = await readBlobs(entries.map(entry => entry.hash));
    entries.forEach(({ at, label }, i) => versions.push({ at, label, card: { ...JSON.parse(texts[i]), cid } }));
  } catch { gitAvailable = false; }
  const known = new Set(versions.map(row => canonical(row.card)));
  const dir = join(getWorkspaceDir(), 'card-versions', cid);
  const files = await readdir(dir).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const file of files) {
    if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
    const { card, at } = JSON.parse(await readFile(join(dir, file), 'utf8'));
    if (card.cid === cid && !known.has(canonical(card))) versions.push({ at, card, label: 'Before save' });
  }
  versions.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { gitAvailable, versions };
}
