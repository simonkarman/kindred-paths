import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getCacheDir } from './config';
import { OperationError } from './operations';

export function contentVersion(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
/** Cross-process advisory locks for all application writers. Never put lock files in collection. */
export async function withOperationLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const dir = join(getCacheDir(), 'locks');
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${contentVersion(key)}.lock`),
    deadline = Date.now() + 10000;
  let handle;
  while (!handle) {
    try {
      handle = await open(path, 'wx');
      await handle.writeFile(String(process.pid));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      try {
        const before = await stat(path),
          owner = Number(await readFile(path, 'utf8'));
        let abandoned = !owner && Date.now() - before.mtimeMs > 30000;
        if (owner > 0) {
          try {
            process.kill(owner, 0);
          } catch (e) {
            abandoned = (e as NodeJS.ErrnoException).code === 'ESRCH';
          }
        }
        if (abandoned && (await stat(path)).ino === before.ino) await rm(path, { force: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
      if (Date.now() >= deadline)
        throw new OperationError('Another operation is still using this card. Retry shortly.', 409, 'busy');
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  try {
    return await operation();
  } finally {
    await handle.close();
    await rm(path, { force: true });
  }
}
export async function writeAtomic(path: string, value: unknown): Promise<void> {
  return writeTextAtomic(path, JSON.stringify(value, null, 2) + '\n');
}
export async function writeTextAtomic(path: string, value: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    const file = await open(temporary, 'wx');
    try {
      await file.writeFile(value, 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
