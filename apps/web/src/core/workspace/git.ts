import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { realpath } from 'node:fs/promises';
import { relative } from 'node:path';
import {
  CardIdSchema,
  SerializedCardSchema,
  changedProperties,
  type SerializedCard,
  type RecentChanges,
} from '@kindred-paths/shared';
import { getCardsDir, getCollectionPath } from '../config';
import { getAllCards, invalidateCards } from '../collection/cards';
const exec = promisify(execFile);
async function git(...args: string[]): Promise<string> {
  return (
    await exec('git', ['-C', getCollectionPath(), ...args], { maxBuffer: 16 * 1024 * 1024, timeout: 10000 })
  ).stdout;
}
export async function getRecentChanges(): Promise<RecentChanges> {
  try {
    const head = (await git('rev-parse', 'HEAD')).trim();
    const root = (await git('rev-parse', '--show-toplevel')).trim();
    const prefix = relative(root, await realpath(getCardsDir())).replaceAll('\\', '/') + '/';
    const names = (await git('ls-tree', '-r', '--full-tree', '--name-only', '-z', head, '--', prefix))
      .split('\0')
      .filter(Boolean);
    const previous = new Map<string, SerializedCard>();
    // Git reads are bounded and read-only. No checkout/reset or collection commit occurs.
    for (let i = 0; i < names.length; i += 24)
      await Promise.all(
        names.slice(i, i + 24).map(async (name) => {
          const match = /--([a-z0-9]{8})\.json$/.exec(name);
          if (!match || !CardIdSchema.safeParse(match[1]).success) return;
          const card = SerializedCardSchema.safeParse({
            ...JSON.parse(await git('show', `${head}:${name}`)),
            cid: match[1],
          });
          if (card.success) previous.set(match[1], card.data);
        }),
      );
    invalidateCards();
    const current = new Map((await getAllCards()).map((c) => [c.cid, c]));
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
