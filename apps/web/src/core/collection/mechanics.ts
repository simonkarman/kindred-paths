import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import { SerializableMechanicsSchema, type SerializableKeyword } from '@kindred-paths/shared';
import { getCollectionPath } from '../config';
export async function getMechanics(): Promise<SerializableKeyword[]> {
  const dir = join(getCollectionPath(), 'mechanics');
  let files: string[];
  try {
    files = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const all = await Promise.all(
    files
      .filter((f) => /\.ya?ml$/.test(f))
      .sort()
      .map(
        async (f) =>
          SerializableMechanicsSchema.partial().parse(parse(await readFile(join(dir, f), 'utf8'))).keywords ??
          [],
      ),
  );
  return all.flat();
}
