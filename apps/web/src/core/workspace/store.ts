import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Workspace } from '@kindred-paths/shared';
import { getCollectionPath, getWorkspaceDir } from '../config';
import { contentVersion, withOperationLock, writeAtomic } from '../storage';
import { OperationError } from '../operations';
export const workspacePath = () =>
  join(getWorkspaceDir(), contentVersion(getCollectionPath()), 'workspace.json');
const empty = (): Workspace => ({
  schema: 1,
  revision: 0,
  drafts: {},
  editors: [],
  activeEditor: null,
  chats: [],
  activeChat: null,
  origins: {},
});
async function read(): Promise<Workspace> {
  try {
    const state = JSON.parse(await readFile(workspacePath(), 'utf8')) as Workspace;
    if (state.schema !== 1 || !state.drafts || !Array.isArray(state.chats))
      throw new Error('Unsupported workspace data');
    return state;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return empty();
    throw new OperationError('Workspace could not be read. Its data has been retained for recovery.', 500);
  }
}
/** One atomic workspace transaction. Long AI calls happen outside this lock. */
export async function workspaceTransaction<T>(operation: (state: Workspace) => Promise<T> | T): Promise<T> {
  return withOperationLock(workspacePath(), async () => {
    const state = await read();
    const result = await operation(state);
    state.revision += 1;
    await writeAtomic(workspacePath(), state);
    return result;
  });
}
export async function getWorkspace(): Promise<Workspace> {
  const state = await read();
  const interrupted = state.chats.some((c) => {
    if (!c.busy) return false;
    try {
      process.kill(c.busy.pid, 0);
      return Date.now() - c.busy.started > 180000;
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'ESRCH';
    }
  });
  if (!interrupted) return state;
  return workspaceTransaction((s) => {
    for (const chat of s.chats) {
      if (!chat.busy) continue;
      let dead = Date.now() - chat.busy.started > 180000;
      try {
        process.kill(chat.busy.pid, 0);
      } catch (e) {
        dead ||= (e as NodeJS.ErrnoException).code === 'ESRCH';
      }
      if (!dead) continue;
      const request = chat.messages.find((m) => m.id === chat.busy?.requestId);
      if (request) {
        request.status = 'failed';
        request.error =
          'The request was interrupted. Your conversation and drafts are intact; retry when ready.';
      }
      delete chat.busy;
    }
    return s;
  });
}
