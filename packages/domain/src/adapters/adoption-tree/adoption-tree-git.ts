import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { ADOPTION_SNAPSHOT_PATH, decodeAdoptionSnapshot, encodeAdoptionSnapshot, type AdoptionSnapshot } from '../../entities/adoption-snapshot.ts';
import type { StateHome } from '../../entities/state-home.ts';
import { answered, failed, type PortResult } from '../../port-result.ts';
import type { AdoptionSnapshotStore, AdoptionTree } from '../../ports/adoption-tree.ts';
import { runProcess, type ScriptRun } from '../run-script.ts';

/** How many paths one `git hash-object` call takes, below every platform's argument limit. */
const HASH_CHUNK = 500;

/**
 * The first line git wrote about a failure.
 *
 * @param run - the finished git process.
 * @returns the first non-empty line of stderr, else of stdout, else the exit code.
 */
const firstLine = (run: ScriptRun): string =>
  [run.stderr, run.stdout]
    .flatMap((s) => s.split('\n'))
    .map((l) => l.trim())
    .find((l) => l !== '') ?? `git exited ${run.code}`;

/**
 * Reaches git in the repository an adoption runs in.
 *
 * Every command runs at the repository's top level, read once with
 * `git rev-parse --show-toplevel`, because `git status --porcelain` names
 * paths relative to it.
 *
 * @param repoRoot - a directory inside the repository.
 * @returns an `AdoptionTree` over that repository.
 */
export const adoptionGit = (repoRoot: string): AdoptionTree => {
  let top: Promise<string | null> | undefined;
  const topLevel = (): Promise<string | null> => {
    top ??= runProcess('git', ['rev-parse', '--show-toplevel'], { cwd: repoRoot }).then((r) =>
      r.code === 0 && r.stdout.trim() !== '' ? r.stdout.trim() : null,
    );
    return top;
  };
  const git = async (args: readonly string[]): Promise<ScriptRun | null> => {
    const cwd = await topLevel();
    return cwd === null ? null : runProcess('git', args, { cwd });
  };

  const hashOne = async (cwd: string, path: string): Promise<string | null> => {
    try {
      await lstat(join(cwd, path));
    } catch {
      return null;
    }
    const run = await runProcess('git', ['hash-object', '--', path], { cwd });
    return run.code === 0 ? run.stdout.trim() : '';
  };

  return {
    status: async () => {
      const run = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
      return run !== null && run.code === 0 ? answered(run.stdout) : failed(run === null ? 'not a git repository' : firstLine(run));
    },

    hashes: async (paths) => {
      const cwd = await topLevel();
      if (cwd === null) return failed('not a git repository');
      const out: Record<string, string | null> = {};
      const present: string[] = [];
      for (const path of paths) {
        try {
          await lstat(join(cwd, path));
          present.push(path);
        } catch {
          out[path] = null;
        }
      }
      for (let i = 0; i < present.length; i += HASH_CHUNK) {
        const chunk = present.slice(i, i + HASH_CHUNK);
        const run = await runProcess('git', ['hash-object', '--', ...chunk], { cwd });
        const lines = run.stdout.split('\n').filter((l) => l !== '');
        if (run.code === 0 && lines.length === chunk.length) chunk.forEach((p, j) => (out[p] = lines[j]!));
        else for (const p of chunk) out[p] = await hashOne(cwd, p);
      }
      return answered(out);
    },

    head: async () => {
      const run = await git(['rev-parse', '--verify', '-q', 'HEAD^{commit}']);
      if (run === null) return failed('not a git repository');
      return answered(run.code === 0 ? run.stdout.trim() : null);
    },

    branch: async () => {
      const run = await git(['symbolic-ref', '--short', '-q', 'HEAD']);
      if (run === null) return failed('not a git repository');
      return answered(run.code === 0 ? run.stdout.trim() : '');
    },

    commit: async (paths, subject) => {
      if (paths.length === 0) return failed('no paths to commit');
      const had = await git(['rev-parse', '--verify', '-q', 'HEAD^{commit}']);
      if (had === null) return failed('not a git repository');
      const add = await git(['add', '--', ...paths]);
      if (add === null || add.code !== 0) return failed(add === null ? 'not a git repository' : firstLine(add));
      const commit = await git(['commit', '-q', '-m', subject, '--', ...paths]);
      if (commit === null || commit.code !== 0) {
        // Leave the index as the person had it: the paths go back to unstaged.
        await git(
          had.code === 0
            ? ['reset', '-q', '--', ...paths]
            : ['rm', '-q', '-r', '--cached', '--ignore-unmatch', '--', ...paths],
        );
        return failed(commit === null ? 'not a git repository' : firstLine(commit));
      }
      const sha = await git(['rev-parse', 'HEAD']);
      return sha !== null && sha.code === 0 ? answered(sha.stdout.trim()) : failed('the commit did not read back');
    },
  };
};

/**
 * Where the adoption snapshot lives under a state home.
 *
 * @param home - the state home.
 * @returns `.plot/state/adoption.json` under `home`.
 */
export const adoptionSnapshotPath = (home: StateHome): string => join(home, ADOPTION_SNAPSHOT_PATH);

/**
 * Keeps the adoption snapshot in `.plot/state/adoption.json` under a state home.
 *
 * @param home - the state home.
 * @returns an `AdoptionSnapshotStore` over that file.
 */
export const adoptionSnapshotFile = (home: StateHome): AdoptionSnapshotStore => ({
  read: async (): Promise<PortResult<AdoptionSnapshot | null>> => {
    let text: string;
    try {
      text = await readFile(adoptionSnapshotPath(home), 'utf8');
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return answered<AdoptionSnapshot | null>(null);
      return failed<AdoptionSnapshot | null>();
    }
    return answered(decodeAdoptionSnapshot(text));
  },

  write: async (snapshot: AdoptionSnapshot): Promise<PortResult<void>> => {
    const path = adoptionSnapshotPath(home);
    const temp = `${path}.${process.pid}.tmp`;
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(temp, encodeAdoptionSnapshot(snapshot), 'utf8');
      await rename(temp, path);
      return answered(undefined);
    } catch {
      return failed<void>();
    }
  },
});
