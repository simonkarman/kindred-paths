import { execFile } from 'node:child_process';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { getCollectionPath } from '../config';
import { OperationError } from '../operations';
import { contentVersion, withOperationLock } from '../storage';
import { workspacePath } from './store';

const exec = promisify(execFile);
async function git(args: string[], paths?: string[]) {
  const task = exec(
    'git',
    ['--literal-pathspecs', ...args, ...(paths ? ['--pathspec-from-file=-', '--pathspec-file-nul'] : [])],
    {
      cwd: getCollectionPath(),
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: args[0] === 'push' ? 45000 : 15000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  task.child.stdin?.on('error', () => {
    /* An early Git exit is reported by execFile. */
  });
  task.child.stdin?.end(paths ? paths.join('\0') + '\0' : undefined);
  try {
    return (await task).stdout;
  } catch {
    throw new OperationError(
      'Could not run Git ' + args[0] + ' in the collection. Check the repository and Git configuration.',
    );
  }
}

async function snapshot() {
  const root = await realpath(getCollectionPath());
  if (root !== (await realpath((await git(['rev-parse', '--show-toplevel'])).trimEnd())))
    throw new OperationError('The collection needs its own Git repository.');
  const ref = (await git(['symbolic-ref', 'HEAD'])).trim();
  const [info, raw, gitDir] = await Promise.all([
    git([
      'for-each-ref',
      '--count=1',
      '--format=%(objectname)%00%(upstream:short)%00%(upstream:remotename)%00%(upstream:remoteref)',
      ref,
    ]),
    git(['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames']),
    git(['rev-parse', '--absolute-git-dir']),
  ]);
  if (!info) throw new OperationError('The collection needs an initial commit.');
  const [head, upstream, remote, destination] = info.trimEnd().split('\0');
  const [ahead, behind] = upstream
    ? (await git(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}']))
      .trim()
      .split(/\s+/)
      .map(Number)
    : [0, 0];
  const inProgress = (
    await Promise.all(
      ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge', 'sequencer'].map(
        (name) =>
          lstat(join(gitDir.trimEnd(), name)).then(
            () => true,
            () => false,
          ),
      ),
    )
  ).some(Boolean);
  const files = raw
    .split('\0')
    .filter(Boolean)
    .map((row) => {
      const status = row.slice(0, 2),
        path = row.slice(3);
      const group = /^cards\/.*--([a-z0-9]{8})\.json$/.exec(path)?.[1];
      return { path, status, group, partial: status !== '??' && !status.includes(' ') };
    });
  const blocked =
    inProgress || files.some((f) => /U|AA|DD/.test(f.status))
      ? 'Finish the current Git operation first.'
      : behind
        ? 'Update your local branch before publishing.'
        : upstream && (!remote || remote === '.' || !destination.startsWith('refs/heads/'))
          ? 'Configure a remote tracking branch first.'
          : '';
  const stamps = await Promise.all(
    files.map(async ({ path }) => {
      const stat = await lstat(join(root, path)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (stat?.isDirectory()) throw new OperationError('Resolve changed nested repositories in Git first.');
      // A hosted snapshot gets new inodes and timestamps in each Lambda environment.
      if (process.env.KP_HOSTED && stat?.isFile()) return contentVersion(await readFile(join(root, path), 'base64'));
      return stat && [stat.ino, stat.size, stat.ctimeMs, stat.mtimeMs];
    }),
  );
  const branch = ref.slice('refs/heads/'.length);
  const token = contentVersion(JSON.stringify([ref, info, raw, stamps, ahead, behind, blocked]));
  return { status: { head, branch, upstream, ahead, files, blocked, token }, remote, destination };
}
export async function collectionStatus() {
  return (await snapshot()).status;
}
export type CollectionStatus = Awaited<ReturnType<typeof collectionStatus>>;

const requestSchema = z
  .object({
    token: z.string(),
    paths: z.array(z.string()),
    message: z.string().trim().max(4000),
  })
  .strict();
export async function publishChanges(input: unknown) {
  const { token, paths, message } = requestSchema.parse(input);
  const result = await withOperationLock(workspacePath(), async () => {
    const { status, remote, destination } = await snapshot();
    if (token !== status.token)
      throw new OperationError('Files or branch changed. Review the refreshed list and try again.', 409);
    if (status.blocked) throw new OperationError(status.blocked);
    const selected = new Set(paths);
    const files = status.files.filter((f) => selected.has(f.path));
    if (files.length !== paths.length || files.some((f) => f.partial))
      throw new OperationError('Select whole changed files only. Resolve partial staging in Git first.');
    const groups = new Set(files.map((f) => f.group).filter(Boolean));
    if (status.files.some((f) => f.group && groups.has(f.group) && !selected.has(f.path)))
      throw new OperationError('Select both paths of a renamed card.');
    if (paths.length) {
      if (!message) throw new OperationError('Enter a commit message.');
      // Make new paths known to Git. --only excludes all unrelated staged changes.
      const added = files.filter((f) => f.status === '??').map((f) => f.path);
      if (added.length) await git(['add', '--intent-to-add'], added);
      await git(['commit', '--only', '-m', message], paths);
    } else if (!status.ahead) throw new OperationError('No commits to push.');
    return {
      head: (await git(['rev-parse', 'HEAD'])).trim(),
      remote,
      destination,
      upstream: status.upstream,
    };
  });
  // Network I/O should not delay draft saves. Push the exact commit we reviewed.
  const short = result.head.slice(0, 8);
  if (!result.upstream) return { notice: 'Committed ' + short + ' locally. No upstream configured.' };
  try {
    await git([
      'push',
      '--porcelain',
      '--no-follow-tags',
      '--',
      result.remote,
      result.head + ':' + result.destination,
    ]);
    return { notice: 'Pushed ' + short + ' to ' + result.upstream + '.' };
  } catch {
    return {
      notice:
        'Commit ' +
        short +
        ' is local. Push was not confirmed. Check connectivity, credentials and branch status before retrying.',
    };
  }
}
