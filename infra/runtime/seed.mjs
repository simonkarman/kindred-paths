import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeCardSlug, computeFilename, requireValidCard } from '@kindred-paths/shared';
import { snapshot } from './state.mjs';

const root = await mkdtemp(join(tmpdir(), 'harbor-'));
const collection = join(root, 'collection');
for (const dir of ['design/hrb', 'cards']) await mkdir(join(collection, dir), { recursive: true });
const examples = JSON.parse(await readFile(new URL('../../scripts/demo/cards.json', import.meta.url), 'utf8'));
for (const [i, example] of examples.entries()) {
  const cid = 'demo000' + (i + 1);
  // One private control verifies the public scope without exporting any user collection data.
  const set = i === examples.length - 1 ? 'lab' : 'hrb';
  for (const face of example.faces) delete face.art;
  const card = { ...example, collectorNumber: i + 1, tags: { set, status: 'concept' } };
  const full = requireValidCard({ ...card, cid });
  await writeFile(join(collection, 'cards', computeFilename(computeCardSlug(full), cid)), JSON.stringify(card, null, 2) + '\n');
}
await writeFile(join(collection, 'design/hrb/harbor.md'),
  '# Harbor\nA lighthouse town follows the tides. Blue rewards patience, white protects sailors.\n');
const git = (...args) => execFileSync('git', ['-C', collection, ...args]);
git('init', '-q', '-b', 'main');
git('config', 'user.name', 'Harbor pilot');
git('config', 'user.email', 'pilot@example.invalid');
git('add', 'cards', 'design');
git('commit', '--no-gpg-sign', '-qm', 'Harbor pilot');
await writeFile(process.argv[2], await snapshot(root));
