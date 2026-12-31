import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { computeCardSlug, computeFilename, requireValidCard } from '@kindred-paths/shared';

// Seed once. A local Git snapshot lets Recent changes and Revert work without
// touching the source collection or the application's repository.
export async function setupDemo(root, live = false) {
  const demo = join(root, '.workspace', live ? 'demo-live' : 'demo');
  const collection = join(demo, 'collection');
  if (!existsSync(collection)) {
    await mkdir(demo, { recursive: true });
    const temp = await mkdtemp(join(demo, 'seed-'));
    const git = (...args) => execFileSync('git', ['-C', temp, ...args], { stdio: 'pipe' });
    for (const dir of ['art', 'cards', 'sets', 'symbols', 'design/har']) {
      await mkdir(join(temp, dir), { recursive: true });
    }
    const examples = JSON.parse(await readFile(new URL('./cards.json', import.meta.url), 'utf8'));
    for (const [i, example] of examples.entries()) {
      const cid = 'demo000' + (i + 1);
      const card = { ...example, collectorNumber: i + 1, tags: { set: 'har', status: 'concept', golden: true } };
      for (const face of card.faces) {
        // Only optional, local test artwork is copied. No live cards, notes or chats are imported.
        if (!face.art) continue;
        const src = join(root, 'collection', 'art', 'suggestions', face.art);
        if (!existsSync(src)) { delete face.art; continue; }
        face.art = face.name.toLowerCase().replaceAll(' ', '-') + '.png';
        await copyFile(src, join(temp, 'art', face.art));
      }
      const parsed = requireValidCard({ ...card, cid });
      const file = computeFilename(computeCardSlug(parsed), cid);
      const { cid: ignored, ...saved } = parsed;
      void ignored;
      await writeFile(join(temp, 'cards', file), JSON.stringify(saved, null, 2) + '\n');
    }
    await writeFile(join(temp, 'design/har/harbor.md'),
      '# Harbor\nA lighthouse town follows the tides. Use concrete nautical names. Blue rewards patience, white protects sailors.\n');
    await writeFile(join(temp, '.gitignore'), '/art/\n');
    git('init', '--quiet');
    git('add', '--', 'cards', 'design', '.gitignore');
    git('-c', 'user.name=Kindred Demo', '-c', 'user.email=demo@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'Harbor demo cards');
    await rename(temp, collection);
  }
  if (!existsSync(join(collection, '.git')) || !existsSync(join(collection, 'cards'))) {
    throw new Error('Incomplete demo collection. Move the demo directory aside to start a new demo.');
  }
  return {
    KP_COLLECTION_PATH: collection, KP_CACHE_DIR: join(demo, 'cache'), KP_WORKSPACE_DIR: join(demo, 'workspace'),
  };
}
