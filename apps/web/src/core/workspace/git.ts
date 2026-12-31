import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { realpath, readdir, readFile } from 'node:fs/promises';
import { relative, join } from 'node:path';
import {
  CardIdSchema,
  SerializedCardSchema,
  changedProperties,
  type SerializedCard,
  type RecentChanges,
} from '@kindred-paths/shared';
import { getCardsDir, getCollectionPath } from '../config';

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
