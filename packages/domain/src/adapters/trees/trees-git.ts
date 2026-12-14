import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';

import type { Mergeability } from '../../entities/pr.ts';
import type { Worktree } from '../../entities/worktree.ts';
import { answered, failed, unaskable, type PortResult } from '../../port-result.ts';
import type { Trees } from '../../ports/trees.ts';
import type { ContinueLockReading } from '../../rules/continue-lock.ts';
import type { TreePresence } from '../../rules/reapable.ts';
import { bundlePathsOf, deskDirtFilter } from '../../rules/desk-dirt-filter.ts';
import { AGENT_FINDINGS_FILE, DESK_LOG_FILE, deskQuietSeconds } from '../../rules/desk-quiet.ts';
import { CLAIM_SUBJECT_PREFIX, isEmptyClaim, realCommits, type CommitReading as ClaimCommit } from '../../rules/empty-claim.ts';
import { PASS_FILE } from '../../rules/worker-liveness.ts';
import type { CommitReading } from '../../rules/sample.ts';
import { processAnswers, type FixedAnswers } from '../git-dirs/git-dirs.ts';
import { refFilesFs, type RefFiles } from '../refs/ref-files-fs.ts';
import { asLines, asText, runProcess, runProcessSync, runScript, runScriptSync, type ScriptRun } from '../run-script.ts';
import { scriptPath, type ShellContext } from '../scripts.ts';

/** Thirty-two megabytes: 22 worktrees' porcelain and status in one reply. */
const STATUS_MAX_BUFFER = 32 * 1024 * 1024;

/** The previous slice's bookkeeping, removed before a desk is reused — matches `reset_desk` step 0. */
const DECLARATION_FILE_NAME = '.plot-worker.envelope.json';

/**
 * The previous cycle's ending record, removed with the declaration: the fresh-agent step reads whatever
 * `.plot-worker.ending.json` survives as the desk's current ending.
 */
const ENDING_FILE_NAME = '.plot-worker.ending.json';

/** The build gate's own account, removed with the declaration — matches `reset_desk` step 0. */
const CORRECTION_FILE_NAME = 'PLOT-CORRECTION.md';

/** Whether a path names a directory; false where it cannot be read. */
const isDirectory = (path: string): boolean => {
  try {
    return path !== '' && statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/**
 * The generated bundle paths a desk's own `packages/board/build.ts` declares,
 * as `plot-desk-dirt.sh`'s `bundle_paths` reads them.
 *
 * @param desk - the desk's absolute path.
 * @returns the declared paths; none where the build file cannot be read.
 */
const deskBundlePaths = (desk: string): string[] => {
  try {
    return bundlePathsOf(readFileSync(join(desk, 'packages', 'board', 'build.ts'), 'utf8'));
  } catch {
    return [];
  }
};

/** Runs one git command in a checkout. */
type GitIn = (args: readonly string[]) => Promise<ScriptRun>;

/** How many times `addBranch` runs `git worktree add` before it answers `failed`. */
const ADD_BRANCH_ATTEMPTS = 5;

/** The wait before each repeat of `git worktree add`, multiplied by the attempt number. */
const ADD_BRANCH_BACKOFF_MS = 50;

/** The longest cause a refusal carries, in characters. */
const REFUSAL_CAUSE_MAX = 200;

/**
 * The cause a refused git step reports: the first non-blank line of its stderr,
 * at most {@link REFUSAL_CAUSE_MAX} characters.
 *
 * @param stderr - what the refused git step wrote to stderr.
 * @returns the line, or `undefined` where stderr held none.
 */
export const refusalCause = (stderr: string): string | undefined => {
  const line = stderr.split('\n').map((l) => l.trim()).find((l) => l !== '');
  return line === undefined ? undefined : line.slice(0, REFUSAL_CAUSE_MAX);
};

/**
 * Whether a failed `git worktree add` lost a race with a sibling `worktree add` in the same
 * repository, and a repeat can succeed.
 *
 * Git 2.55 reads every `.git/worktrees/<name>/commondir` while it adds a worktree, and a sibling
 * that has created that file but not yet written it makes the read fail with
 * `fatal: failed to read .git/worktrees/<name>/commondir: Result too large`. A held lock file
 * (`<file>.lock': File exists`, `could not lock config file`) is the same kind of collision.
 *
 * @param stderr - what the failed `git worktree add` wrote to stderr.
 * @returns true where the failure is a collision with a concurrent writer.
 */
const isWorktreeRace = (stderr: string): boolean =>
  /failed to read .*\/worktrees\/[^/\s]+\/commondir/.test(stderr) ||
  /\.lock'?: File exists/.test(stderr) ||
  /could not lock config file/.test(stderr);

/** Resolves after `ms` milliseconds. */
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The local `origin/<default>` ref a checkout counts its own commits from:
 * `origin/HEAD` where the clone names one, else `origin/main`.
 *
 * @returns the ref, or `''` where neither exists.
 */
const defaultBase = async (git: GitIn): Promise<string> => {
  const head = await git(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (head.code === 0 && head.stdout.trim() !== '') return head.stdout.trim();
  const main = await git(['rev-parse', '--verify', '--quiet', 'origin/main']);
  return main.code === 0 ? 'origin/main' : '';
};

/**
 * The local `origin/<branch>` ref for a PR's own named base, verified to exist.
 *
 * @returns `origin/<branch>`, or `''` where no local ref for it exists.
 */
const remoteBase = async (git: GitIn, branch: string): Promise<string> => {
  if (branch === '') return '';
  const ref = `origin/${branch}`;
  const verified = await git(['rev-parse', '--verify', '--quiet', ref]);
  return verified.code === 0 ? ref : '';
};

/**
 * Every commit `git log` lists for `range`, each with its subject, its tree
 * and its first parent's tree, in the shape `isEmptyClaim` reads.
 *
 * A parent tree that cannot be read is `null`, which `isEmptyClaim` never
 * reads as a claim, so the commit counts as real work.
 *
 * @returns the commits, or `null` where git could not list them.
 */
const commitsIn = async (git: GitIn, range: readonly string[]): Promise<readonly ClaimCommit[] | null> => {
  const log = await git(['log', '--format=%T%x09%P%x09%s', ...range]);
  if (log.code !== 0) return null;
  const rows = log.stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [tree = '', parents = '', ...subject] = line.split('\t');
      return { tree, parent: parents.split(' ')[0] ?? '', subject: subject.join('\t') };
    });
  const trees = await parentTreesOf(git, rows.map((row) => row.parent));
  return rows.map((row) => ({ subject: row.subject, tree: row.tree, parentTree: trees.get(row.parent) ?? null }));
};

/**
 * The tree of each named parent commit, read in one `git rev-parse` call.
 *
 * @returns a map from parent hash to tree id; a parent whose tree could not be
 *   read is absent.
 */
const parentTreesOf = async (git: GitIn, named: readonly string[]): Promise<ReadonlyMap<string, string>> => {
  const parents = [...new Set(named.filter((parent) => parent !== ''))];
  const trees = new Map<string, string>();
  if (parents.length === 0) return trees;
  const read = await git(['rev-parse', ...parents.map((parent) => `${parent}^{tree}`)]);
  const lines = read.code === 0 ? read.stdout.split('\n') : [];
  parents.forEach((parent, at) => {
    const tree = lines[at]?.trim() ?? '';
    if (tree !== '') trees.set(parent, tree);
  });
  return trees;
};

/**
 * The generated board bundle paths a worktree's own `packages/board/build.ts`
 * declares, relative to the repository root.
 *
 * Reads them through {@link bundlePathsOf}, the rule `bundle_paths`
 * (`plot-desk-dirt.sh`) duplicates, so a declaration wrapped over several
 * lines counts here too. Answers nothing on any failure: a desk this cannot
 * read is excused from nothing rather than everything.
 */
const bundlePaths = (worktree: string): readonly string[] => {
  let text: string;
  try {
    text = readFileSync(join(worktree, 'packages/board/build.ts'), 'utf8');
  } catch {
    return [];
  }
  return bundlePathsOf(text).sort();
};

/**
 * Removes one file, best effort: an absent or unremovable file is left as it
 * is, matching the shell's `rm -f ... 2>/dev/null || true`.
 *
 * @param file - the file to remove, absolute.
 */
const removeQuietly = (file: string): void => {
  try {
    rmSync(file, { force: true });
  } catch {
    /* best effort */
  }
};

/**
 * Reads `git worktree list --porcelain` into worktrees.
 *
 * Cleanliness is not answered here: the porcelain listing says nothing about
 * uncommitted work, and defaulting it to `true` would report every tree as
 * having nothing on the floor. It defaults to `false` — a tree that was not
 * checked reports unclean, so unlanded work stays visible.
 *
 * @param stdout - the porcelain listing.
 * @returns one worktree per record, the main checkout first as git lists it.
 */
const worktreesOf = (stdout: string): Worktree[] => {
  const trees: Worktree[] = [];
  let current: {
    path: string;
    branch: string;
    prunable: boolean;
    detached: boolean;
  } | null = null;

  const flush = () => {
    if (current === null) return;
    trees.push({
      path: current.path,
      branch: current.branch,
      isMain: trees.length === 0,
      clean: false,
      agentSession: null,
      prunable: current.prunable,
      detached: current.detached,
    });
    current = null;
  };

  for (const line of stdout.split('\n')) {
    if (line.startsWith('worktree ')) {
      flush();
      current = {
        path: line.slice('worktree '.length),
        branch: '',
        prunable: false,
        detached: false,
      };
    } else if (line.startsWith('branch ') && current !== null) {
      current.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '');
    } else if (line.startsWith('prunable') && current !== null) {
      current.prunable = true;
      // `detached` IS READ, not inferred from an empty branch. The porcelain
      // emits its own line for it, and the two readings differ on the record
      // this parser could not make sense of: that one leaves `branch` empty
      // too, and a caller told it was detached would act on a tree nobody
      // measured. Git says which, so the parser reports what git said.
    } else if (line === 'detached' && current !== null) {
      current.detached = true;
    }
  }
  flush();
  return trees;
};

/**
 * Reads the worktrees on this machine through git.
 *
 * `list` and `listSync` read the `worktrees/*` files first and start `git
 * worktree list` only where the reader answers `unaskable`. `currentBranch`
 * and `currentBranchSync` read `HEAD` from the files for the repository's own
 * checkout, and start `git branch --show-current` for any other path or where
 * the reader answers `unaskable`. The repository's checkout is the path spelled
 * exactly as `context.repoRoot`; a realpath or a trailing slash asks git.
 * Every write and every destructive action starts git.
 *
 * @param context - where the repository is.
 * @param answers - the held answers for each checkout's common git dir; this process's own by default.
 * @param files - the ref file reader; `null` asks git for every answer.
 * @param continueLock - reads a desk's continue lock and throws where the file
 *   cannot be read; `null` makes `continueLock` answer `unaskable`.
 * @returns a `Trees` backed by the worktree files, `git worktree` and the filesystem.
 */
export const treesGit = (
  context: ShellContext,
  answers: FixedAnswers = processAnswers,
  files: RefFiles | null = refFilesFs(context.repoRoot),
  continueLock: ((worktree: string) => ContinueLockReading) | null = null,
): Trees => {
  const inRepo = { cwd: context.repoRoot };

  /** The reader's worktree list, or `undefined` where git must answer. */
  const fromFiles = (): PortResult<readonly Worktree[]> | undefined => {
    if (files === null) return undefined;
    const read = files.worktrees();
    return !read.ok && read.why === 'unaskable' ? undefined : read;
  };
  /** The reader's branch for the repository's own checkout; `undefined` where git must answer. */
  const branchFromFiles = (path: string): PortResult<string> | undefined => {
    if (files === null || path !== context.repoRoot) return undefined;
    const read = files.checkoutBranch();
    return !read.ok && read.why === 'unaskable' ? undefined : read;
  };
  const deskDirt = scriptPath(context, 'plot-desk-dirt.sh');

  /** The git directory every worktree of a repository shares, absolute; null where git cannot say. */
  const commonDir = async (path: string): Promise<string | null> => {
    const run = await answers.absoluteCommonDir(path, context.repoRoot);
    const dir = run.stdout.trim();
    return run.code === 0 && dir !== '' ? dir : null;
  };

  const isClean = async (path: string): Promise<PortResult<boolean>> => {
    // `--untracked-files=no` is deliberate and differs from `changedUnder`'s `=all`: an
    // untracked scratch file does not make a checkout unclean here. `--no-optional-locks`
    // keeps concurrent fleet reads off git's index lock.
    const run = await runProcess(
      'git',
      ['--no-optional-locks', '-C', path, 'status', '--porcelain', '--untracked-files=no'],
      inRepo,
    );
    return run.code === 0 ? answered(run.stdout.trim().length === 0) : failed();
  };

  const list = async (): Promise<PortResult<readonly Worktree[]>> =>
    fromFiles() ?? runScript('git', ['worktree', 'list', '--porcelain'], worktreesOf, inRepo);

  return {
    list,
    isClean,

    forBranch: async (branch) => {
      const all = await list();
      if (!all.ok) return all as PortResult<Worktree | null>;
      return answered(all.value.find((tree) => tree.branch === branch) ?? null);
    },

    // ONE LISTING, NO SECOND GIT CALL. `prunable` is already parsed out of the
    // porcelain by `worktreesOf`; this reads the tree git named and reports
    // what git said about it. A `stat` on the path would answer the same
    // question worse — git knows about an entry whose directory went away, and
    // a filesystem check would have to guess the path to look at.
    //
    // An unreadable listing carries its failure rather than reporting `absent`:
    // *git could not be asked* is not *there is no worktree*, and a caller that
    // conflated them would report a stale entry as tidy.
    presence: async (branch) => {
      const all = await list();
      if (!all.ok) return all as PortResult<TreePresence>;
      const tree = all.value.find((each) => each.branch === branch);
      if (tree === undefined) return answered<TreePresence>('absent');
      return answered<TreePresence>(tree.prunable ? 'vanished' : 'present');
    },

    // `git -C <path>` rather than `cwd`, so an unreadable checkout is reported
    // by git's own exit code instead of by `execFile` failing to chdir — the
    // two arrive as different errors and only one of them says which path.
    currentBranch: async (path) =>
      branchFromFiles(path) ?? runScript('git', ['-C', path, 'branch', '--show-current'], asText, inRepo),

    currentBranchSync: (path) =>
      branchFromFiles(path) ?? runScriptSync('git', ['-C', path, 'branch', '--show-current'], asText, inRepo),

    // No upstream makes git exit non-zero, which is the `failed` answer.
    aheadOfUpstream: (path) =>
      runScript(
        'git',
        ['-C', path, 'rev-list', '--count', '@{upstream}..HEAD'],
        (stdout) => {
          const raw = asText(stdout);
          if (!/^\d+$/.test(raw)) throw new Error(`git rev-list: unreadable count ${raw}`);
          return Number(raw);
        },
        inRepo,
      ),

    // `git config` exits 1 for an unset key, which is the `failed` answer.
    userEmail: (path) =>
      runScript('git', ['-C', path, 'config', '--get', 'user.email'], asText, inRepo),

    // `ls -1` hides dot entries, and an unreadable directory lists nothing.
    markers: async (path, prefix) => {
      try {
        const names = readdirSync(path).filter((name) => !name.startsWith('.') && name.startsWith(prefix));
        return answered<readonly string[]>(names.sort());
      } catch {
        return answered<readonly string[]>([]);
      }
    },

    changedUnder: (path, pathspecs) =>
      runScript(
        'git',
        ['--no-optional-locks', '-C', path, 'status', '--porcelain', '--untracked-files=all', '--', ...pathspecs],
        // Not `asLines`, which trims the status column's leading space.
        (stdout) => stdout.split('\n').filter((line) => line.length > 3).map((line) => line.slice(3).split(' -> ').at(-1) ?? ''),
        inRepo,
      ),
    // `plot_worker_dirty` in TypeScript: one `git status` and `deskDirtFilter`,
    // with the bundle paths from the desk's own `packages/board/build.ts`.
    // A path that is not a directory, or a status git cannot read, lists nothing.
    dirtyPaths: async (path) => {
      if (!isDirectory(path)) return answered<readonly string[]>([]);
      const status = await runProcess('git', ['--no-optional-locks', '-C', path, 'status', '--porcelain'], {
        ...inRepo,
        maxBuffer: STATUS_MAX_BUFFER,
      });
      return answered<readonly string[]>(
        deskDirtFilter(status.code === 0 ? status.stdout : '', deskBundlePaths(path)),
      );
    },
    // `desk_dirt` is SOURCED and called, never reimplemented here: its bundle
    // and named-file exclusions are stated once in `plot-desk-dirt.sh`. Not
    // `asLines`, which trims the status column this reading exists to keep.
    dirtyPathsWithStatus: (path) =>
      runScript(
        'bash',
        ['-c', '. "$1" && desk_dirt "$2"', 'bash', deskDirt, path],
        (stdout) => stdout.split('\n').filter((line) => line.length > 0),
        inRepo,
      ),
    continueLock: async (path) => {
      if (continueLock === null) return unaskable('no continue lock reader');
      try {
        return answered(continueLock(path));
      } catch {
        return failed();
      }
    },
    // THE SHELL'S `plot_worker_tree_quiet_seconds`, with `deskDirtFilter` and
    // no bundle exclusion, as the shell calls the filter with no worktree.
    // `-uall` is for this reading only: a directory's mtime does not move when a file inside it is
    // written, so a collapsed `?? dir/` would read an agent mid-edit as quiet.
    // The desk root's own mtime is never read — the loop rewrites its records
    // there — so a parent counts only below the root.
    locked: async (path): Promise<PortResult<boolean>> => {
      try {
        const dotGit = join(path, '.git');
        let gitDir = dotGit;
        if (statSync(dotGit).isFile()) {
          const pointer = readFileSync(dotGit, 'utf8').split('\n')[0]!.replace(/^gitdir:/, '').trim();
          if (pointer === '') return answered(false);
          gitDir = isAbsolute(pointer) ? pointer : join(path, pointer);
        }
        return answered(existsSync(join(gitDir, 'index.lock')));
      } catch {
        return answered(false);
      }
    },

    quietSeconds: async (path) => {
      let directory = false;
      try {
        directory = statSync(path).isDirectory();
      } catch {
        directory = false;
      }
      if (path === '' || !directory) return answered<number | null>(null);
      const head = await runProcess('git', ['-C', path, 'log', '-1', '--format=%ct'], inRepo);
      const headTime = /^\d+$/.test(head.stdout.trim()) ? Number(head.stdout.trim()) : null;
      const status = await runProcess('git', ['--no-optional-locks', '-C', path, 'status', '--porcelain', '-uall'], {
        ...inRepo,
        maxBuffer: STATUS_MAX_BUFFER,
      });
      let newest = headTime;
      for (const raw of deskDirtFilter(status.code === 0 ? status.stdout : '', [])) {
        let line = raw;
        const arrow = line.indexOf(' -> ');
        if (arrow >= 0) line = line.slice(arrow + 4);
        if (line.startsWith('"') && line.endsWith('"') && line.length >= 2) line = line.slice(1, -1);
        if (line === '') continue;
        const targets = [join(path, line)];
        if (line.includes('/')) {
          const parent = line.replace(/\/[^/]*$/, '');
          if (parent !== '' && parent !== '.') targets.push(join(path, parent));
        }
        for (const target of targets) {
          try {
            const seconds = Math.floor(statSync(target).mtimeMs / 1000);
            if (newest === null || seconds > newest) newest = seconds;
          } catch {
            // A deleted path has no mtime; its parent carries the change.
          }
        }
      }
      if (newest === null) return answered<number | null>(null);
      return answered<number | null>(Math.max(0, Math.floor(Date.now() / 1000) - newest));
    },

    logQuietSeconds: async (path) => {
      if (path === '') return answered<number | null>(null);
      const mtimeOf = (name: string): number | null => {
        try {
          return statSync(join(path, name)).mtimeMs;
        } catch {
          return null;
        }
      };
      let headMs: number | null = null;
      if (existsSync(path)) {
        const head = await runProcess('git', ['-C', path, 'log', '-1', '--format=%ct'], inRepo);
        const text = head.stdout.trim();
        headMs = head.code === 0 && /^\d+$/.test(text) ? Number(text) * 1000 : null;
      }
      const readings = {
        passMs: mtimeOf(PASS_FILE),
        monitorMs: mtimeOf(AGENT_FINDINGS_FILE),
        headMs,
        logMs: mtimeOf(DESK_LOG_FILE),
      };
      return answered<number | null>(deskQuietSeconds(readings, Date.now()));
    },

    // THE SHELL'S `plot_worker_has_commits`. The `-- .` pathspec keeps only
    // commits that touched a file, so the empty claim commit never counts. No
    // fetch: with no local `origin/<default>` ref the question is unanswerable.
    hasCommits: async (path) => {
      const unanswerable = answered<CommitReading>('unanswerable');
      let directory = false;
      try {
        directory = statSync(path).isDirectory();
      } catch {
        directory = false;
      }
      if (path === '' || !directory) return unanswerable;
      const git: GitIn = (args) => runProcess('git', ['-C', path, ...args], inRepo);
      const base = await defaultBase(git);
      if (base === '') return unanswerable;
      const count = await git(['rev-list', '--count', `${base}..HEAD`, '--', '.']);
      if (count.code !== 0 || !/^\d+$/.test(count.stdout.trim())) return unanswerable;
      return answered<CommitReading>(Number(count.stdout.trim()) > 0 ? 'yes' : 'no');
    },

    // COUNTS EVERY COMMIT FROM `origin/<default>` TO HEAD, not HEAD alone: a
    // take-up attaches an existing branch and commits an empty claim on top,
    // so a re-taken branch with pushed work has a claim at HEAD and real
    // commits under it. `realCommits` is the vocabulary's one count. Where
    // the range is empty — the branch merged with no PR — HEAD alone answers,
    // so merged work never reads as nothing done.
    commitBeyondClaim: async (path) => {
      const unanswerable = answered<CommitReading>('unanswerable');
      let directory = false;
      try {
        directory = statSync(path).isDirectory();
      } catch {
        directory = false;
      }
      if (path === '' || !directory) return unanswerable;
      const git: GitIn = (args) => runProcess('git', ['-C', path, ...args], inRepo);
      const base = await defaultBase(git);
      if (base === '') return unanswerable;
      const ahead = await commitsIn(git, [`${base}..HEAD`]);
      if (ahead === null) return unanswerable;
      const commits = ahead.length > 0 ? ahead : await commitsIn(git, ['-1', 'HEAD']);
      if (commits === null || commits.length === 0) return unanswerable;
      return answered<CommitReading>(realCommits(commits) > 0 ? 'yes' : 'no');
    },

    // `--write-tree` performs the merge in git's object database only: no
    // write to the index or the worktree, so a desk mid-turn is never
    // disturbed by asking this. Exit 0 is a clean merge, exit 1 is a real
    // conflict; any other outcome (no base ref, git itself failing) answers
    // `unknown` rather than guessing a side.
    mergeConflict: async (path, base): Promise<PortResult<Mergeability>> => {
      const unknown = answered<Mergeability>('unknown');
      let directory = false;
      try {
        directory = statSync(path).isDirectory();
      } catch {
        directory = false;
      }
      if (path === '' || !directory) return unknown;
      const git: GitIn = (args) => runProcess('git', ['-C', path, ...args], inRepo);
      const ref = await remoteBase(git, base);
      if (ref === '') return unknown;
      const merge = await git(['merge-tree', '--write-tree', ref, 'HEAD']);
      if (merge.code === 0) return answered<Mergeability>('mergeable');
      if (merge.code === 1) return answered<Mergeability>('conflicting');
      return unknown;
    },

    prune: async () => {
      const run = await runProcess('git', ['worktree', 'prune'], inRepo);
      return run.code === 0 ? answered(undefined) : failed<void>();
    },

    add: async (path, start) => {
      const run = await runProcess(
        'git',
        ['worktree', 'add', '--detach', path, start],
        inRepo,
      );
      return run.code === 0 ? answered(undefined) : failed<void>();
    },

    // REPEATS ON A RACE WITH A SIBLING `worktree add`. A failed attempt leaves the branch and at
    // most an empty directory, and `-B` with an empty target directory accepts both, so the
    // repeat starts from the same place. Any other failure answers `failed` at once.
    addBranch: async (path, branch, start) => {
      for (let attempt = 1; ; attempt += 1) {
        const run = await runProcess(
          'git',
          ['worktree', 'add', '-q', '--no-track', '-B', branch, path, start],
          inRepo,
        );
        if (run.code === 0) return answered(undefined);
        if (attempt >= ADD_BRANCH_ATTEMPTS || !isWorktreeRace(run.stderr)) return failed<void>();
        await pause(ADD_BRANCH_BACKOFF_MS * attempt);
      }
    },

    addTracking: async (path, branch) => {
      const remote = `origin/${branch}`;
      const local = await runProcess('git', ['rev-parse', '-q', '--verify', `refs/heads/${branch}`], inRepo);
      if (local.code !== 0) {
        const created = await runProcess('git', ['worktree', 'add', '-q', '--track', '-b', branch, path, remote], inRepo);
        return created.code === 0 ? answered(undefined) : failed<void>();
      }
      const added = await runProcess('git', ['worktree', 'add', '-q', path, branch], inRepo);
      if (added.code !== 0) return failed<void>();
      const forward = await runProcess('git', ['-C', path, 'merge', '-q', '--ff-only', remote], inRepo);
      const tracked =
        forward.code === 0 ? await runProcess('git', ['-C', path, 'branch', '-q', `--set-upstream-to=${remote}`], inRepo) : forward;
      if (tracked.code === 0) return answered(undefined);
      await runProcess('git', ['worktree', 'remove', '--force', path], inRepo);
      return failed<void>();
    },

    resetBranch: async (path, branch, start) => {
      const run = await runProcess(
        'git',
        ['-C', path, 'checkout', '-q', '-f', '--no-track', '-B', branch, start],
        inRepo,
      );
      return run.code === 0 ? answered(undefined) : failed<void>();
    },

    // No `-f`, no `-B`: this checks an EXISTING branch out and nothing else,
    // unlike resetBranch above.
    // A refusal carries git's stderr as `reason`, so a caller can report why.
    checkoutSync: (path, branch) => {
      const run = runProcessSync('git', ['-C', path, 'checkout', '-q', branch], inRepo);
      if (run.code === 0) return answered(undefined);
      const said = run.stderr.trim();
      return said === '' ? failed<void>() : failed<void>(said);
    },

    // BEST-EFFORT, MATCHING THE SHELL'S `cleanup()`. Both commands run
    // regardless of the other's result, and the operation always answers —
    // never `failed` — because a caller cleaning up a booking worktree has no
    // next step that depends on whether the removal succeeded.
    removeWithBranch: async (path, branch) => {
      await runProcess('git', ['worktree', 'remove', '--force', path], inRepo);
      await runProcess('git', ['branch', '-D', branch], inRepo);
      return answered(undefined);
    },

    removeOnly: async (path) =>
      runScript('git', ['worktree', 'remove', '--force', path], () => undefined, inRepo),

    deleteBranch: async (branch) =>
      runScript('git', ['branch', '-D', branch], () => undefined, inRepo),

    deleteRemoteBranch: async (branch, expectedTip): Promise<PortResult<void>> => {
      const run = await runProcess(
        'git',
        ['push', `--force-with-lease=refs/heads/${branch}:${expectedTip}`, 'origin', '--delete', branch],
        inRepo,
      );
      return run.code === 0 ? answered(undefined) : failed<void>(run.stderr.trim() || undefined);
    },

    dropRemoteTracking: async (branch): Promise<PortResult<void>> => {
      const run = await runProcess('git', ['update-ref', '-d', `refs/remotes/origin/${branch}`], inRepo);
      return run.code === 0 ? answered(undefined) : failed<void>(run.stderr.trim() || undefined);
    },

    unpushedCommits: async (path, exclude) =>
      runScript(
        'git',
        ['-C', path, 'rev-list', '--abbrev-commit', 'HEAD', '--not', '--remotes', ...exclude],
        asLines,
        { ...inRepo, maxBuffer: STATUS_MAX_BUFFER },
      ),

    unpushedPatches: async (path, upstream): Promise<PortResult<readonly string[]>> => {
      const git = (args: readonly string[]) =>
        runProcess('git', ['-C', path, ...args], { ...inRepo, maxBuffer: STATUS_MAX_BUFFER });
      const local = await git(['rev-list', 'HEAD', '--not', '--remotes']);
      if (local.code !== 0) return failed<readonly string[]>();
      const cherry = await git(['cherry', upstream, 'HEAD']);
      if (cherry.code !== 0) return failed<readonly string[]>();
      const held = new Set(asLines(local.stdout));
      const unpushed = asLines(cherry.stdout)
        .filter((line) => line.startsWith('+ '))
        .map((line) => line.slice(2).trim())
        .filter((sha) => held.has(sha));
      if (unpushed.length === 0) return answered<readonly string[]>([]);
      const short = await git(['rev-parse', '--short', ...unpushed]);
      if (short.code !== 0) return failed<readonly string[]>();
      return answered<readonly string[]>(asLines(short.stdout));
    },

    // `git -C <path>`, so an unreadable checkout is reported by git's own exit
    // code rather than by the spawn failing to chdir — the two arrive as
    // different errors and only one of them says which path.
    statusSync: (path) =>
      runScriptSync('git', ['-C', path, 'status', '--porcelain'], (stdout) => stdout, {
        ...inRepo,
        maxBuffer: STATUS_MAX_BUFFER,
      }),

    listSync: () =>
      fromFiles() ??
      runScriptSync('git', ['worktree', 'list', '--porcelain'], worktreesOf, {
        ...inRepo,
        maxBuffer: STATUS_MAX_BUFFER,
      }),

    resetOnto: async (path, branch, base): Promise<PortResult<void>> => {
      const git = (args: readonly string[]) => runProcess('git', ['-C', path, ...args], inRepo);

      // STEP 0 — the previous slice's own bookkeeping leaves with the slice.
      // Best effort, matching the shell's `rm -f ... 2>/dev/null || true`: both
      // files are untracked (`.plot-worker.` and root-level), so a plain
      // filesystem removal is all `reset_desk` itself performs here.
      for (const name of [DECLARATION_FILE_NAME, CORRECTION_FILE_NAME, ENDING_FILE_NAME]) removeQuietly(join(path, name));

      // STEP 0b — the generated bundles are restored from HEAD path by path,
      // never `git clean` or `git reset --hard` over the whole tree.
      for (const bundle of bundlePaths(path)) {
        const exists = await git(['cat-file', '-e', `HEAD:${bundle}`]);
        if (exists.code === 0) {
          await git(['checkout', 'HEAD', '--', bundle]);
        } else {
          removeQuietly(join(path, bundle));
        }
      }

      // STEP 1 — the base, detached.
      const detach = await git(['checkout', '--detach', base]);
      if (detach.code !== 0) return failed<void>(refusalCause(detach.stderr));

      // STEP 2 — the slice's branch: created where it does not exist yet,
      // attached where it does. Never `-B`, which would move an existing
      // branch onto the base and discard commits an earlier attempt left on it.
      const create = await git(['checkout', '-b', branch]);
      if (create.code === 0) return answered(undefined);
      const attach = await git(['checkout', branch]);
      if (attach.code === 0) return answered(undefined);

      // BOTH CHECKOUTS FAILED — most often another worktree holds the branch.
      // That is `checkoutYield`'s question, not this operation's: it answers
      // `failed` and goes no further, matching the write's own second line of
      // defence rather than the shell's yield-and-retry fallback. The second
      // checkout's stderr is the cause: it names the worktree holding the branch.
      return failed<void>(refusalCause(attach.stderr));
    },

    claimBaseTrailer: async (path, branch): Promise<PortResult<string>> => {
      const git: GitIn = (args) => runProcess('git', ['-C', path, ...args], inRepo);
      const base = await defaultBase(git);
      if (base === '') return failed<string>();
      const log = await git([
        'log',
        '--reverse',
        '--format=%T%x1f%P%x1f%s%x1f%(trailers:key=Plot-Base,valueonly,separator=%x2C)%x1e',
        `${base}..refs/heads/${branch}`,
        '--',
      ]);
      if (log.code !== 0) return failed<string>();
      const rows = log.stdout
        .split('\x1e')
        .map((record) => record.replace(/^\n/, ''))
        .filter((record) => record !== '')
        .map((record) => {
          const [tree = '', parents = '', subject = '', trailer = ''] = record.split('\x1f');
          return { tree, parent: parents.split(' ')[0] ?? '', subject, trailer };
        });
      // A CLAIM IS EMPTY AND NAMES THIS BRANCH: `isEmptyClaim` decides the
      // first half, so a non-empty commit with a claim's subject is work.
      const trees = await parentTreesOf(git, rows.map((row) => row.parent));
      const claim = rows.find(
        (row) =>
          isEmptyClaim({ subject: row.subject, tree: row.tree, parentTree: trees.get(row.parent) ?? null }) &&
          row.subject.slice(CLAIM_SUBJECT_PREFIX.length) === branch,
      );
      return answered(claim === undefined ? '' : (claim.trailer.split(',')[0] ?? '').trim());
    },

    commit: async (path, message, trailers = []): Promise<PortResult<void>> => {
      const run = await runProcess(
        'git',
        ['-C', path, 'commit', '--allow-empty', '-m', message, ...trailers.flatMap((trailer) => ['--trailer', trailer])],
        inRepo,
      );
      return run.code === 0 ? answered(undefined) : failed<void>();
    },

    push: async (path, branch): Promise<PortResult<void>> => {
      const run = await runProcess('git', ['-C', path, 'push', '-u', 'origin', branch], inRepo);
      return run.code === 0 ? answered(undefined) : failed<void>();
    },

    stage: async (path, pathspecs): Promise<PortResult<void>> => {
      const run = await runProcess('git', ['-C', path, 'add', '--', ...pathspecs], inRepo);
      return run.code === 0 ? answered(undefined) : failed<void>();
    },

    hasStagedChanges: async (path): Promise<PortResult<boolean>> => {
      const run = await runProcess('git', ['-C', path, 'diff', '--cached', '--quiet'], inRepo);
      if (run.code === 0) return answered(false);
      if (run.code === 1) return answered(true);
      return failed<boolean>();
    },

    commitAs: async (path, who, message): Promise<PortResult<void>> => {
      const run = await runProcess(
        'git',
        ['-C', path, '-c', `user.name=${who}`, 'commit', '-q', '-m', message],
        inRepo,
      );
      return run.code === 0 ? answered(undefined) : failed<void>();
    },

    fetchRef: async (path, ref, into): Promise<PortResult<boolean>> => {
      const asked = await runProcess('git', ['-C', path, 'ls-remote', '--exit-code', 'origin', ref], inRepo);
      if (asked.code === 2) return answered(false);
      if (asked.code !== 0) return failed<boolean>();
      const run = await runProcess('git', ['-C', path, 'fetch', '-q', 'origin', `+${ref}:${into}`], inRepo);
      return run.code === 0 ? answered(true) : failed<boolean>();
    },

    mergeIn: async (path, ref, who): Promise<PortResult<readonly string[]>> => {
      const run = await runProcess(
        'git',
        ['-C', path, '-c', `user.name=${who}`, '-c', 'user.email=plot@localhost', 'merge', '-q', '--no-edit', ref],
        inRepo,
      );
      if (run.code === 0) return answered<readonly string[]>([]);
      const unmerged = await runProcess('git', ['-C', path, 'diff', '--name-only', '--diff-filter=U'], inRepo);
      const files = unmerged.code === 0 ? asText(unmerged.stdout).split('\n').filter((line) => line !== '') : [];
      await runProcess('git', ['-C', path, 'merge', '--abort'], inRepo);
      return files.length > 0 ? answered<readonly string[]>(files) : failed<readonly string[]>();
    },

    commitStaged: async (path, message): Promise<PortResult<void>> => {
      const run = await runProcess('git', ['-C', path, 'commit', '-q', '-m', message], inRepo);
      return run.code === 0 ? answered(undefined) : failed<void>();
    },

    fetch: async (path, branch): Promise<PortResult<void>> => {
      const run = await runProcess('git', ['-C', path, 'fetch', '-q', 'origin', ...(typeof branch === 'string' ? [branch] : branch)], inRepo);
      return run.code === 0 ? answered(undefined) : failed<void>();
    },

    originHead: (path) =>
      runScript(
        'git',
        ['-C', path, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'],
        (stdout) => {
          const name = asText(stdout).replace(/^origin\//, '');
          if (name === '') throw new Error('git symbolic-ref: origin/HEAD names no branch');
          return name;
        },
        inRepo,
      ),

    userName: (path) =>
      runScript('git', ['-C', path, 'config', '--get', 'user.name'], asText, inRepo),

    hasRef: async (path, ref): Promise<PortResult<boolean>> => {
      const run = await runProcess('git', ['-C', path, 'show-ref', '--verify', '--quiet', ref], inRepo);
      if (run.code === 0) return answered(true);
      if (run.code === 1) return answered(false);
      return failed<boolean>();
    },

    mainRoot: async (path): Promise<PortResult<string>> => {
      const common = await commonDir(path);
      if (common === null) return failed<string>();
      return answered(basename(common) === '.git' ? dirname(common) : path);
    },

    excludePath: async (path, line): Promise<PortResult<void>> => {
      // `check-ignore` reads a leading `/` as a filesystem path and exits 128,
      // so the anchored line `/.worktrees/` is asked as `./.worktrees/`.
      const asked = `./${line.replace(/^\//, '')}`;
      const check = await runProcess('git', ['-C', path, 'check-ignore', '-q', asked], inRepo);
      if (check.code === 0) return answered(undefined);
      if (check.code !== 1) return failed<void>();
      const common = await commonDir(path);
      if (common === null) return failed<void>();
      try {
        const exclude = join(common, 'info', 'exclude');
        mkdirSync(dirname(exclude), { recursive: true });
        let held = '';
        try {
          held = readFileSync(exclude, 'utf8');
        } catch {
          // No exclude file yet; the append creates it.
        }
        appendFileSync(exclude, `${held !== '' && !held.endsWith('\n') ? '\n' : ''}${line}\n`);
        return answered(undefined);
      } catch {
        return failed<void>();
      }
    },
  };
};
