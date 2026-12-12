import { realpathSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';

import { FleetReadingSchema, type FleetReading } from '../../entities/fleet.js';
import { compareVersions } from '../../entities/version.js';
import { answered, failed, unaskable, type PortResult } from '../../port-result.js';
import type { RemoteTipReading } from '../../rules/checks-verdict.js';
import type {
  BranchDate,
  BranchTip,
  CommitLine,
  CommitSubject,
  Containment,
  FileChange,
  FirstParentCommit,
  MergeCommit,
  MergeStatus,
  RefScope,
  RefState,
  Refs,
  RemoteHeadAnswer,
  RemoteShaReading,
  RemoteTipsReading,
  StagedEntry,
  StagedPath,
  TreeBlob,
  TreeEntry,
} from '../../ports/refs.js';
import {
  asLines,
  asText,
  runBytes,
  runProcess,
  runProcessSync,
  runScript,
  runScriptSync,
  resultOf,
} from '../run-script.js';
import { parseDiff } from './diff-parse.js';
import { listBlobsThrough, type ObjectsBatch } from './objects-batch.js';
import { processObjects, type ObjectReaders } from './object-readers.js';
import { refFilesFs, type RefFiles } from './ref-files-fs.js';
import { parseTree } from '../../rules/git-tree.js';
import { processAnswers, type FixedAnswers } from '../git-dirs/git-dirs.js';
import { agentsFs } from '../agents/agents-fs.js';
import { hostForReads } from '../host/process-host-reads.js';
import { planStoreRef } from '../plan-store/plan-store-ref.js';
import { processesFiles } from '../processes/processes-files.js';
import { scriptsShell } from '../scripts/scripts-shell.js';
import { treesGit } from '../trees/trees-git.js';
import { type ShellContext } from '../scripts.js';
import { readBranchConflicts, readBranchReadings } from '../../workflows/plan-walk-branches.js';
import { readDeskReadings } from '../../workflows/plan-walk-desks.js';
import { readEstate } from '../../workflows/plan-walk-estate.js';
import { assemblePlanWalk, fleetReading } from '../../workflows/plan-walk-assembly.js';

/**
 * Sixty-four megabytes, for the batch read.
 *
 * The WHOLE plan estate arrives in one response here — 2.1 MB measured on this
 * repository — and the failure mode of guessing low is a silent truncation
 * midway through a stream that is parsed by declared offset, not by delimiter.
 */
const BATCH_MAX_BUFFER = 64 * 1024 * 1024;

/** `<mode> <type> <sha>\t<path>`, the format `ls-tree -r` emits. */
const TREE_LINE = /^(\d{6}) (\w+) ([0-9a-f]+)\t(.+)$/;

/** A full object id, SHA-1 or SHA-256. */
const FULL_OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** A repository path the object reader answers as `ls-tree` would: no empty, `.` or `..` segment, no newline or NUL. */
const PLAIN_PATH = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^/\n\0]+(?:\/[^/\n\0]+)*$/;

/** `<sha> blob <size>`, the header `cat-file --batch` frames each entry with. */
const BATCH_HEADER = /^([0-9a-f]+) blob (\d+)$/;

/**
 * Walks a `cat-file --batch` stream, decoding each body by its DECLARED length.
 *
 * The stream is bytes and is parsed as bytes: the header states a size in
 * BYTES, so decoding the whole stream to a string first would make every
 * subsequent offset wrong the moment any blob holds a non-ASCII character.
 *
 * A missing object answers `<sha> missing` and carries no body; the walk
 * resumes at the next header rather than desynchronising.
 *
 * @param stream - the batch response.
 * @returns each readable blob's content, keyed by its sha.
 */
const blobsOf = (stream: Buffer): ReadonlyMap<string, string> => {
  const found = new Map<string, string>();
  let at = 0;
  while (at < stream.length) {
    const nl = stream.indexOf(0x0a, at);
    if (nl === -1) break;
    const header = BATCH_HEADER.exec(stream.toString('utf8', at, nl));
    if (!header) {
      at = nl + 1;
      continue;
    }
    const size = Number(header[2]);
    const start = nl + 1;
    found.set(header[1]!, stream.toString('utf8', start, start + size));
    at = start + size + 1; // the newline that follows every body
  }
  return found;
};

/** Thirty-two megabytes: the whole ref database of a large estate in one reply. */
const REFS_MAX_BUFFER = 32 * 1024 * 1024;


/** Which ref namespaces each scope asks `for-each-ref` about. */
const NAMESPACES: Record<RefScope, readonly string[]> = {
  local: ['refs/heads'],
  remote: ['refs/remotes/origin'],
  both: ['refs/heads', 'refs/remotes'],
};

/**
 * Reads `<ref> <sha>` pairs, dropping anything that is not one.
 *
 * @param stdout - the listing.
 * @returns each readable pair, in the order given.
 */
const refStatesOf = (stdout: string): readonly RefState[] =>
  asLines(stdout).flatMap((line) => {
    const [ref, sha, head] = line.split(' ');
    return ref && sha ? [head === '*' ? { ref, sha, head: true as const } : { ref, sha }] : [];
  });

/**
 * Pairs the oids `hash-object --stdin-paths` printed with the paths it was given.
 *
 * A SHORT reply is a failure and throws, which is what makes the batch's
 * all-or-nothing contract enforceable: the command aborts at the first
 * unreadable path having already printed the oids before it, so a caller handed
 * the short list would read a complete answer about a smaller set.
 *
 * @param stdout - one oid per line.
 * @param paths - the paths hashed, in the order they were sent.
 * @returns each path's oid.
 */
const oidsOf = (
  stdout: string,
  paths: readonly string[],
): ReadonlyMap<string, string> => {
  const oids = asLines(stdout);
  if (oids.length !== paths.length) {
    throw new Error(`git hash-object: ${oids.length} oids for ${paths.length} paths`);
  }
  return new Map(paths.map((path, at) => [path, oids[at]!]));
};

/**
 * Reads git refs directly, and the fleet's pulse through the in-process plan walk.
 *
 * Git is called without a wrapper script because there is none to wrap: the
 * ref questions are single `git` invocations, and a shell script around one
 * `git rev-parse` would add a process without adding an implementation.
 *
 * The pulse is the exception: it runs the plan walk's four stages in process,
 * which derive every plan's slice verdicts in one pass.
 *
 * @param context - where the scripts and the repository are.
 * @returns a `Refs` backed by git and the plan walk.
 */
/**
 * Each file's first adding commit, from a newest-first
 * `git log --diff-filter=AR --name-status --format=@%H` walk.
 *
 * An `A` line maps a path to its commit; the walk runs newest first, so the
 * last `A` seen for a path is its first add. An `R` line maps a new path to an
 * old one, and each chain is followed back to an `A` after the walk, because a
 * rename may be listed before the add it renames from. A chain that ends in no
 * `A` line leaves its path out.
 *
 * @param stdout - the walk's output.
 * @returns each resolved path to its adding commit.
 */
export const additionsOf = (stdout: string): ReadonlyMap<string, string> => {
  const added = new Map<string, string>();
  const renamedFrom = new Map<string, string>();
  let commit = '';
  for (const line of stdout.split('\n')) {
    if (line.startsWith('@')) {
      commit = line.slice(1);
      continue;
    }
    const fields = line.split('\t');
    if (fields[0] === 'A' && fields.length === 2) added.set(fields[1], commit);
    else if (fields[0].startsWith('R') && fields.length === 3) renamedFrom.set(fields[2], fields[1]);
  }
  const resolved = new Map(added);
  for (const path of renamedFrom.keys()) {
    let current = path;
    const seen = new Set<string>();
    while (renamedFrom.has(current) && !seen.has(current)) {
      seen.add(current);
      current = renamedFrom.get(current) as string;
    }
    const commitOf = added.get(current);
    if (commitOf !== undefined) resolved.set(path, commitOf);
  }
  return resolved;
};

/**
 * Each file's first adding commit's author, from a newest-first
 * `git log --diff-filter=AR --name-status --format=@%H\t%an` walk.
 *
 * The SAME rename-chain-following as {@link additionsOf}, because the two
 * answer the same walk read two ways: this one carries the header's author
 * name through instead of its commit sha. A retitled file keeps the author who
 * first added it, not whoever last touched its latest name.
 *
 * @param stdout - the walk's output.
 * @returns each resolved path to its adding commit's author name.
 */
export const authorsOf = (stdout: string): ReadonlyMap<string, string> => {
  const added = new Map<string, string>();
  const renamedFrom = new Map<string, string>();
  let author = '';
  for (const line of stdout.split('\n')) {
    if (line.startsWith('@')) {
      author = line.slice(line.indexOf('\t') + 1);
      continue;
    }
    const fields = line.split('\t');
    if (fields[0] === 'A' && fields.length === 2) added.set(fields[1], author);
    else if (fields[0].startsWith('R') && fields.length === 3) renamedFrom.set(fields[2], fields[1]);
  }
  const resolved = new Map(added);
  for (const path of renamedFrom.keys()) {
    let current = path;
    const seen = new Set<string>();
    while (renamedFrom.has(current) && !seen.has(current)) {
      seen.add(current);
      current = renamedFrom.get(current) as string;
    }
    const authorOf = added.get(current);
    if (authorOf !== undefined) resolved.set(path, authorOf);
  }
  return resolved;
};

/**
 * The merges a `git log --merges --format='%H %s'` walk printed.
 *
 * @param stdout - the walk's output.
 * @returns each merge's hash and subject; a line with no subject is dropped.
 */
export const mergesOf = (stdout: string): readonly MergeCommit[] =>
  asLines(stdout).flatMap((line) => {
    const at = line.indexOf(' ');
    return at <= 0 ? [] : [{ sha: line.slice(0, at), subject: line.slice(at + 1) }];
  });

/** `<mark>|<sha>|<tree>|<parents>|<epoch seconds>|<subject>`, the format {@link commitSubjectsOf} reads. */
const SUBJECT_LINE = /^([->= ])\|([0-9a-f]+)\|([0-9a-f]+)\|([0-9a-f ]*)\|(\d+)\|(.*)$/;

/**
 * Walks a `git log --boundary --format='%m|%H|%T|%P|%at|%s'` listing into
 * {@link CommitSubject} values.
 *
 * **`%P` CARRIES EVERY PARENT, SPACE-SEPARATED; ONLY THE FIRST IS READ.** A
 * merge commit's later parents are not the branch's own history.
 *
 * **A BOUNDARY COMMIT (`git log`'s `%m` mark `-`) IS NOT A RANGE MEMBER AND
 * NEVER APPEARS IN THE ANSWER.** `--boundary` is what puts it in the stream at
 * all: it carries the excluded side's tip, read here only so a later commit's
 * `parentTree` can resolve to it without a second call per commit.
 *
 * **A PARENT NOT FOUND IN THIS SAME STREAM READS `null`.** A root commit's
 * `%P` is empty; a non-root commit whose parent lies outside the range and
 * outside the boundary (deeper history `--boundary` did not surface) is the
 * same absence. Both are a missing reading, not a claim about the tree.
 *
 * @param stdout - the walk's output.
 * @returns the range's own commits (boundary commits excluded), newest first.
 */
export const commitSubjectsOf = (stdout: string): readonly CommitSubject[] => {
  const trees = new Map<string, string>();
  const rows: { mark: string; sha: string; tree: string; parent: string; at: number; subject: string }[] = [];
  for (const line of asLines(stdout)) {
    const parsed = SUBJECT_LINE.exec(line);
    if (!parsed) continue;
    const [, mark, sha, tree, parents, at, subject] = parsed;
    trees.set(sha, tree);
    rows.push({ mark, sha, tree, parent: parents.split(' ')[0] ?? '', at: Number(at), subject });
  }
  return rows
    .filter((row) => row.mark !== '-')
    .map((row) => ({
      at: row.at * 1000,
      subject: row.subject,
      tree: row.tree,
      parentTree: row.parent === '' ? null : (trees.get(row.parent) ?? null),
    }));
};

/**
 * Walks a `git log --topo-order --format='%H|%T|%P|%s'` listing of a range into
 * its first-parent line.
 *
 * The walk starts at the first row (the tip) and follows each first parent
 * while the parent is a row of the listing. A commit with a second parent that
 * is not a row of the listing is `forward`: that parent lies on the range's
 * excluded side.
 *
 * @param stdout - the range's commits, tip first.
 * @returns the first-parent commits, newest first.
 */
export const firstParentCommitsOf = (stdout: string): readonly FirstParentCommit[] => {
  const rows = new Map<string, { tree: string; subject: string; parents: readonly string[] }>();
  let tip: string | null = null;
  for (const line of asLines(stdout)) {
    // The subject is last and may hold `|`, so the fields after the third rejoin.
    const [sha, tree, parents, ...subject] = line.split('|');
    if (!sha || !tree) continue;
    rows.set(sha, { tree, subject: subject.join('|'), parents: (parents ?? '').split(' ').filter((p) => p !== '') });
    tip ??= sha;
  }
  const line: FirstParentCommit[] = [];
  for (let at = tip; at !== null && rows.has(at); ) {
    const row = rows.get(at)!;
    line.push({ sha: at, tree: row.tree, subject: row.subject, forward: row.parents.slice(1).some((p) => !rows.has(p)) });
    at = row.parents[0] ?? null;
  }
  return line;
};

/**
 * Walks a `git diff --cached --name-status -M` listing into {@link StagedPath}
 * values.
 *
 * `A` and `M` map straight to `added`/`modified`. An `R`-prefixed status (git
 * emits `R100`, `R87`, …) carries two paths, tab-separated — the old path and
 * the new one — and only the new path is kept, since a rename's new path is
 * the one that can land a staged generated bundle. Any other status (`D`,
 * `C`, `T`, `U`, `X`) is dropped: a delete is never a status this type
 * carries, and this adapter has no caller asking about a copy, a type change,
 * an unmerged path, or git's own "unknown" marker.
 *
 * @param stdout - the listing.
 * @returns each staged path with its status, in the order given.
 */
export const stagedPathsOf = (stdout: string): readonly StagedPath[] =>
  asLines(stdout).flatMap((line): readonly StagedPath[] => {
    const [status, a, b] = line.split('\t');
    if (status === 'A') return a ? [{ status: 'added', path: a }] : [];
    if (status === 'M') return a ? [{ status: 'modified', path: a }] : [];
    if (status?.startsWith('R')) return b ? [{ status: 'renamed', path: b, ...(a ? { from: a } : {}) }] : [];
    return [];
  });

/**
 * Finds the first commit in a `git log -p` stream that adds a filled record.
 *
 * @param stdout - commits as `@@<sha>`, each followed by its zero-context patch.
 * @param field - the record's field name.
 * @returns the sha of the newest such commit, or `null` where none adds a value.
 */
export const recordCommitOf = (stdout: string, field: string): string | null => {
  const escaped = field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const added = new RegExp(`^\\+[ \\t]*[-*][ \\t]*\\*\\*${escaped}:\\*\\*[ \\t]*(?!<!--)\\S`);
  let sha: string | null = null;
  for (const line of stdout.split('\n')) {
    if (line.startsWith('@@') && /^@@[0-9a-f]{7,64}$/.test(line)) sha = line.slice(2);
    else if (sha !== null && added.test(line)) return sha;
  }
  return null;
};

/**
 * Walks a `git diff --cached --raw -M --no-abbrev` listing into
 * {@link StagedEntry} values.
 *
 * Each line is `:<head mode> <index mode> <sha> <sha> <status>`, a tab, and
 * one path — two for a rename or a copy. `A`, `M`, `T` (a type change), `D`
 * and an `R`-prefixed status map to their entry; a `C`-prefixed copy reads as
 * an addition of its new path. `U`, `X` and a line in any other shape are
 * dropped.
 *
 * @param stdout - the listing.
 * @returns each staged entry, in the order given.
 */
export const stagedEntriesOf = (stdout: string): readonly StagedEntry[] =>
  asLines(stdout).flatMap((line): readonly StagedEntry[] => {
    const [meta = '', a, b] = line.split('\t');
    const fields = /^:(\d{6}) (\d{6}) \S+ (\S+) ([A-Z])\d*$/.exec(meta);
    if (fields === null || !a) return [];
    const modes = { headMode: fields[1]!, indexMode: fields[2]!, indexSha: fields[3]! };
    switch (fields[4]) {
      case 'A':
        return [{ status: 'added', path: a, ...modes }];
      case 'M':
      case 'T':
        return [{ status: 'modified', path: a, ...modes }];
      case 'D':
        return [{ status: 'deleted', path: a, ...modes }];
      case 'R':
        return b ? [{ status: 'renamed', path: b, from: a, ...modes }] : [];
      case 'C':
        return b ? [{ status: 'added', path: b, ...modes }] : [];
      default:
        return [];
    }
  });

/**
 * Walks the plans in process and returns the fleet's pulse.
 *
 * Runs the estate, branch, desk and assembly stages that `plot-scan-walk.mjs`
 * runs, over the remote-tracking refs as the last scan fetched them. It starts
 * no `git fetch`: a caller that runs once per open PR (the sprint scope of an
 * auto-review, auto-merge or fixer step) would otherwise fetch once per PR on
 * every idle pass. The reading carries `fetch_failed: false`.
 *
 * It asks the host about no pull request: the branch stage walks offline, so
 * the reading carries `host: 'unasked'` and no branch holds a PR state. A
 * merge commit on the default branch still asks the backend once, for the
 * merge subject's form.
 *
 * @param context - where the scripts and the repository are.
 * @param refs - the ref reader the stages read through.
 * @returns the pulse.
 * @throws where a stage fails or the assembled document is not a pulse.
 */
const walkPulse = async (context: ShellContext, refs: Refs) => {
  const scripts = scriptsShell(context);
  const cfg = async (key: string, fallback: string): Promise<string> => {
    const answer = await scripts.config(key, fallback);
    return answer.ok && answer.value.trim() !== '' ? answer.value.trim() : fallback;
  };
  const planDir = await cfg('Plan directory', 'docs/plans/');
  const activeDir = await cfg('Active index', 'docs/plans/active/');
  const deliveredDir = await cfg('Delivered index', 'docs/plans/delivered/');
  const prefixes = (await cfg('Branch prefixes', 'idea/, feature/, bug/, docs/, infra/'))
    .split(',').map((p) => p.trim().replace(/\/$/, '')).filter((p) => p !== '');
  const configured = await scripts.config('Main branch', '');
  let mainBranch = configured.ok ? configured.value.trim() : '';
  if (mainBranch === '') {
    const found = await refs.defaultBranch();
    mainBranch = found.ok && found.value !== '' ? found.value : 'main';
  }
  const trees = treesGit(context);
  const short = async (ref: string): Promise<string> => {
    const sha = await runScript('git', ['rev-parse', '--short', ref], asText, { cwd: context.repoRoot });
    return sha.ok && sha.value.trim() !== '' ? sha.value.trim() : 'unknown';
  };
  const readRef = await short(`origin/${mainBranch}`);
  const localHead = await short('HEAD');
  const stateBranch = await cfg('State branch', '');
  const estate = await readEstate(refs, planStoreRef(refs, context, `origin/${mainBranch}`), {
    mainBranch, stateBranch, planDir, activeDir, deliveredDir, prefixes: prefixes.length > 0 ? prefixes : ['idea', 'feature', 'bug', 'docs', 'infra'],
  });
  const host = hostForReads(context);
  const branches = estate.ok ? await readBranchReadings(refs, host, estate.value, { mainBranch, planDir, offline: true }) : estate;
  const desks = branches.ok
    ? await readDeskReadings(trees, agentsFs(context), processesFiles(context), branches.value)
    : branches;
  const assembled = assemblePlanWalk({ estate, branches: branches as never, desks: desks as never }, { slug: '', offer: false });
  if (!assembled.ok) {
    const stage = !estate.ok ? 'estate' : !branches.ok ? 'branches' : !desks.ok ? 'desks' : 'assembly';
    throw new Error(`pulse: the ${stage} stage failed`);
  }
  const conflicts = await readBranchConflicts(
    refs,
    mainBranch,
    assembled.value.plans.flatMap((plan) => plan.slices.flatMap((slice) => slice.branches)),
  );
  const reading = FleetReadingSchema.safeParse(
    fleetReading(assembled.value, {
      main: mainBranch,
      readRef,
      localHead,
      fetchFailed: false,
      fetchError: '',
      planDir,
      host: branches.ok ? branches.value.hostReach : 'failed',
      ...(branches.ok && branches.value.hostCause !== undefined ? { hostCause: branches.value.hostCause } : {}),
      mergeDetect: 'unaskable',
      nowSeconds: Math.floor(Date.now() / 1000),
    }, conflicts),
  );
  if (!reading.success) throw new Error('pulse: the walk produced a document that is not a pulse');
  return reading.data;
};

/**
 * The reader's answer, or git's where the reader answers `unaskable`.
 *
 * @param files - the file reader's answer.
 * @param git - asks git; called only where the files cannot answer.
 * @returns the first answer that is not `unaskable`.
 */
const filesFirst = <T>(files: PortResult<T>, git: () => Promise<PortResult<T>>): Promise<PortResult<T>> =>
  !files.ok && files.why === 'unaskable' ? git() : Promise.resolve(files);

/**
 * The synchronous twin of {@link filesFirst}.
 *
 * @param files - the file reader's answer.
 * @param git - asks git; called only where the files cannot answer.
 * @returns the first answer that is not `unaskable`.
 */
const filesFirstSync = <T>(files: PortResult<T>, git: () => PortResult<T>): PortResult<T> =>
  !files.ok && files.why === 'unaskable' ? git() : files;

/** How many `commitFiles` answers one process holds, at most. */
const COMMIT_FILES_HELD = 2000;

/**
 * The `commitFiles` answers this process read, by repository, rename mode and
 * full object name. A commit's diff never changes, so an answer stays true;
 * only an `ok` answer is held, so a failed read is asked again.
 */
const commitFilesMemo = new Map<string, readonly string[]>();

/** Holds one answer, dropping the oldest where the memo is full. */
const rememberCommitFiles = (key: string, files: readonly string[]): void => {
  if (commitFilesMemo.size >= COMMIT_FILES_HELD) {
    const oldest = commitFilesMemo.keys().next();
    if (!oldest.done) commitFilesMemo.delete(oldest.value);
  }
  commitFilesMemo.set(key, files);
};

/**
 * Reads refs, commits and the working tree through git.
 *
 * `refState`, `refStateSync`, `defaultBranch`, `listBranches`, `branchTips`,
 * `resolve`, `currentBranch` and `remoteHead` read the ref files first and
 * start `git` only where the reader answers `unaskable`.
 *
 * Where `objects` holds a reader for this repository, `readBlobs`,
 * `listBlobs`, `entriesAt`, `showFile` and `containsMany`'s revision check read
 * through it and start no process, resolving a ref name through `files`.
 * Where no reader is held, where only git can resolve the name, and while the
 * reader answers `unaskable`, each runs its own `git`.
 *
 * @param context - where the scripts and the repository are.
 * @param answers - the held top-level and git-directory answers; this process's own by default.
 * @param objects - the object readers; this process's own by default.
 * @param files - the ref file reader; `null` asks git for every answer.
 * @returns a `Refs` backed by the ref files, the object reader and git.
 */
export const refsGit = (
  context: ShellContext,
  answers: FixedAnswers = processAnswers,
  objects: ObjectReaders = processObjects,
  files: RefFiles | null = refFilesFs(context.repoRoot),
): Refs => {
  const inRepo = { cwd: context.repoRoot };

  /** Asks the reader, or answers `unaskable` where there is none. */
  const read = <T>(ask: (reader: RefFiles) => PortResult<T>): PortResult<T> =>
    files === null ? unaskable<T>('no file reader') : ask(files);

  const installed = async (): Promise<ObjectsBatch | undefined> => {
    if (objects.empty()) return undefined;
    const dirs = await answers.gitDirs(context.repoRoot);
    return dirs.code === 0 ? objects.readerFor(dirs.stdout.split('\n')[1]?.trim() ?? '') : undefined;
  };

  /** The reader and the object id `ref` names, where both are known without a process. */
  const throughReader = async (ref: string): Promise<{ reader: ObjectsBatch; oid: string } | undefined> => {
    const reader = await installed();
    if (reader === undefined) return undefined;
    if (FULL_OID.test(ref)) return { reader, oid: ref };
    const found = read((names) => names.resolve(ref));
    return found.ok ? { reader, oid: found.value } : undefined;
  };

  /**
   * Where the checkout root sits below the repository's top level, as a
   * `/`-joined path; `''` at the top level, undefined where git names no top
   * level or the root lies outside it. `ls-tree` lists relative to it.
   */
  let prefix: Promise<string | undefined> | undefined;
  const prefixOf = (): Promise<string | undefined> =>
    (prefix ??= (async () => {
      const top = await answers.toplevel(context.repoRoot);
      if (top.code !== 0 || top.stdout.trim() === '') return undefined;
      try {
        const rel = relative(realpathSync(top.stdout.trim()), realpathSync(context.repoRoot));
        return rel.startsWith('..') || isAbsolute(rel) ? undefined : rel.split(sep).join('/');
      } catch {
        return undefined;
      }
    })());

  /** Whether a reader answer settles the call: an answer or a failure does, `unaskable` hands it to the per-call path. */
  const settled = <T>(read: PortResult<T>): boolean => read.ok || read.why === 'failed';

  /**
   * Names the commit each revision resolves to: through the reader where every
   * revision resolves without a process and none names a tag, else in one
   * `cat-file --batch-check`. A revision missing from the checkout is left out.
   *
   * @returns the commits by revision, or null for a failed read.
   */
  const commitsOf = async (revs: readonly string[]): Promise<ReadonlyMap<string, string> | null> => {
    const vias = await Promise.all(revs.map((rev) => throughReader(rev)));
    const reader = vias[0]?.reader;
    if (reader !== undefined && vias.every((via) => via !== undefined)) {
      const read = await reader.info(vias.map((via) => via!.oid));
      if (!read.ok && settled(read)) return null;
      // A tag's commit needs peeling, which `info` does not do.
      if (read.ok && read.value.every((one) => !one.found || one.type !== 'tag')) {
        return new Map(read.value.flatMap((one, at): [string, string][] =>
          one.found && one.type === 'commit' ? [[revs[at]!, one.oid]] : []));
      }
    }
    const named = await runBytes(
      'git',
      ['cat-file', '--batch-check'],
      revs.map((rev) => `${rev}^{commit}`).join('\n') + '\n',
      { ...inRepo, maxBuffer: BATCH_MAX_BUFFER },
    );
    if (named.code !== 0) return null;
    const lines = named.stdout.toString('utf8').split('\n').filter((line) => line !== '');
    if (lines.length !== revs.length) return null;
    const shaOf = new Map<string, string>();
    lines.forEach((line, at) => {
      const [sha, type] = line.split(' ');
      if (type === 'commit' && sha !== undefined) shaOf.set(revs[at]!, sha);
    });
    return shaOf;
  };

  const perCallListBlobs = (ref: string, dir: string): Promise<PortResult<readonly TreeBlob[]>> =>
    runScript(
      'git',
      ['ls-tree', '-r', '-z', ref, '--', dir],
      // `-z` prints each path verbatim: without it git quotes a non-ASCII path.
      (stdout): readonly TreeBlob[] =>
        stdout.split('\0').flatMap((record) => {
          const m = TREE_LINE.exec(record);
          return m && m[2] === 'blob'
            ? [{ mode: m[1]!, sha: m[3]!, path: m[4]! }]
            : [];
        }),
      inRepo,
    );

  const entriesThrough = async (
    ref: string,
    paths: readonly string[],
  ): Promise<PortResult<Readonly<Record<string, TreeEntry | null>>> | undefined> => {
    if (!paths.every((path) => PLAIN_PATH.test(path))) return undefined;
    const via = await throughReader(ref);
    if (via === undefined) return undefined;
    const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
    const parents = [...new Set(paths.map(parentOf))];
    const read = await via.reader.contents(parents.map((parent) => `${via.oid}:${parent}`));
    if (!read.ok) return settled(read) ? read : undefined;
    const trees = new Map<string, ReturnType<typeof parseTree>>();
    for (const [at, answer] of read.value.entries()) {
      const records = answer.found && answer.type === 'tree' ? parseTree(answer.body, via.oid.length / 2) : [];
      if (records === null) return failed();
      trees.set(parents[at]!, records);
    }
    return answered(Object.fromEntries(paths.map((path) => {
      const name = path.slice(path.lastIndexOf('/') + 1);
      const record = trees.get(parentOf(path))!.find((one) => one.name === name);
      return [path, record?.kind === 'blob' ? { mode: record.mode, sha: record.oid } : null];
    })));
  };

  const defaultBranch = (): Promise<PortResult<string>> =>
    filesFirst(read((reader) => reader.defaultBranch()), () =>
      runScript(
        'bash',
        ['-c', 'git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed "s|^origin/||" || git rev-parse --abbrev-ref HEAD'],
        asText,
        inRepo,
      ));

  /** `remoteHead` through git. */
  const remoteHeadGit = async (branch: string): Promise<PortResult<RemoteHeadAnswer>> => {
    // The last-fetched `origin/<branch>`, read locally: `--verify --quiet`
    // prints the SHA and exits 0 for a ref that exists, exits 1 silently for
    // one that does not, and exits 128 outside a repository.
    const run = await runProcess(
      'git',
      ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`],
      inRepo,
    );
    if (run.code === 0 && run.stdout.trim() !== '') return answered<RemoteHeadAnswer>('present');
    if (run.code !== 1) return answered<RemoteHeadAnswer>('unknown');
    // `runProcess` also answers 1 for a git that could not start, so exit 1
    // reads `absent` only where git proves it ran in a repository.
    const repoCheck = await runProcess('git', ['rev-parse', '--git-dir'], inRepo);
    return answered<RemoteHeadAnswer>(repoCheck.code === 0 ? 'absent' : 'unknown');
  };

  const self: Refs = {
    defaultBranch,

    listBranches: (remote) =>
      filesFirst(read((reader) => reader.listBranches(remote)), () =>
        runScript(
          'git',
          remote
            ? ['for-each-ref', '--format=%(refname:strip=3)', 'refs/remotes/origin']
            : ['for-each-ref', '--format=%(refname:strip=2)', 'refs/heads'],
          (stdout) => asLines(stdout).filter((name) => name !== 'HEAD'),
          inRepo,
        )),

    isMergedByAncestry: async (branch): Promise<PortResult<MergeStatus>> => {
      const main = await defaultBranch();
      if (!main.ok) return answered<MergeStatus>('unknown');
      const run = await runProcess(
        'git',
        // plot-ancestry: evidence — this port answers `unknown` where it cannot
        // tell, and the caller decides. It is named for its source precisely so
        // no caller mistakes it for the host's answer.
        ['merge-base', '--is-ancestor', branch, `origin/${main.value}`],
        inRepo,
      );
      if (run.code === 0) return answered<MergeStatus>('merged');
      if (run.code === 1) return answered<MergeStatus>('not-merged');
      return answered<MergeStatus>('unknown');
    },

    resolve: (ref) =>
      filesFirst(read((reader) => reader.resolve(ref)), () => runScript('git', ['rev-parse', ref], asText, inRepo)),

    mergeBase: (a, b, ...more) =>
      runScript('git', ['merge-base', a, b, ...more], asText, inRepo),

    headOf: async (dir) => {
      // The repository is asked first, so a directory outside one answers
      // `unaskable` rather than reading as a HEAD with no commit.
      const repo = await runProcess('git', ['rev-parse', '--git-dir'], { cwd: dir });
      if (repo.code !== 0) return unaskable<string>(`${dir} is not in a repository`);
      return runScript('git', ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], asText, { cwd: dir });
    },

    configValue: async (key) => {
      const repo = await runProcess('git', ['rev-parse', '--git-dir'], inRepo);
      if (repo.code !== 0) return unaskable<string | null>(`${context.repoRoot} is not in a repository`);
      // `git config --get` exits 1 for a key no level sets: an answer, not a failure.
      const read = await runProcess('git', ['config', '--get', key], inRepo);
      if (read.code === 0) return answered<string | null>(read.stdout.replace(/\n$/, ''));
      if (read.code === 1) return answered<string | null>(null);
      return failed<string | null>();
    },


    entriesAt: async (ref, paths) =>
      paths.length === 0
        ? answered<Readonly<Record<string, TreeEntry | null>>>({})
        : (await entriesThrough(ref, paths)) ?? runScript(
            'git',
            ['ls-tree', '-z', '--full-tree', ref, '--', ...paths],
            (stdout) => {
              const held = new Map<string, TreeEntry>();
              for (const record of stdout.split('\0')) {
                const m = TREE_LINE.exec(record);
                if (m && m[2] === 'blob') held.set(m[4]!, { mode: m[1]!, sha: m[3]! });
              }
              return Object.fromEntries(paths.map((path) => [path, held.get(path) ?? null]));
            },
            inRepo,
          ),

    changedFiles: async (branch, against) => {
      const main = against === undefined ? await defaultBranch() : answered(against);
      if (!main.ok) return main as PortResult<readonly string[]>;
      return runScript(
        'git',
        // A full object id names the base itself; a branch name is read off `origin`.
        ['diff', '--name-only', `${/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(main.value) ? main.value : `origin/${main.value}`}...${branch}`],
        asLines,
        inRepo,
      );
    },

    headChanges: async (sha) => {
      const main = await defaultBranch();
      if (!main.ok) return main as PortResult<readonly FileChange[]>;
      return runScript(
        'git',
        // The object id is the pin: a branch name can be force-pushed between the read and the merge.
        ['-c', 'core.quotepath=off', 'diff', '--no-renames', '--no-color', '-U0', `origin/${main.value}...${sha}`, '--'],
        parseDiff,
        inRepo,
      );
    },

    // Exit 0 is a clean merge and 1 a conflicted one; both print the merged
    // tree's object id first, and a git older than 2.38 prints none. Each
    // conflict line is `<mode> <oid> <stage>\t<path>`, so the path is
    // everything after the tab, and a blank line ends the list.
    conflictPaths: async (base, branch) => {
      const run = await runProcess('git', ['merge-tree', '--write-tree', base, branch], inRepo);
      const lines = run.stdout.split('\n');
      if ((run.code !== 0 && run.code !== 1) || !/^[0-9a-f]{40,64}$/.test(lines[0] ?? '')) {
        return failed<readonly string[]>();
      }
      const paths = new Set<string>();
      for (const line of lines.slice(1)) {
        if (line === '') break;
        const tab = line.indexOf('\t');
        if (tab > 0) paths.add(line.slice(tab + 1));
      }
      return answered([...paths].sort());
    },

    workingChanges: () =>
      runScript(
        'git',
        ['status', '--porcelain', '--untracked-files=all'],
        (stdout) =>
          stdout
            .split('\n')
            .filter((line) => line.length > 3)
            .map((line) => line.slice(3))
            .map((path) => (path.includes(' -> ') ? path.slice(path.indexOf(' -> ') + 4) : path))
            .map((path) => path.replace(/^"(.*)"$/, '$1')),
        inRepo,
      ),

    stagedPaths: () =>
      runScript(
        'git',
        ['diff', '--cached', '--name-status', '-M'],
        stagedPathsOf,
        inRepo,
      ),

    stagedEntries: () => runScript('git', ['diff', '--cached', '--raw', '-M', '--no-abbrev'], stagedEntriesOf, inRepo),

    untrackedPaths: (pathspec) =>
      runScript(
        'git',
        ['ls-files', '--others', '--exclude-standard', '--full-name', ...(pathspec === null ? [] : ['--', pathspec])],
        asLines,
        inRepo,
      ),

    showPrefix: () => runScript('git', ['rev-parse', '--show-prefix'], (stdout) => stdout.trim(), inRepo),

    currentBranch: () =>
      filesFirst(read((reader) => reader.currentBranch()), () =>
        runScript('git', ['rev-parse', '--abbrev-ref', 'HEAD'], asText, inRepo)),

    linkedWorktree: async () =>
      resultOf(await answers.gitDirs(context.repoRoot), (stdout) => {
        const [gitDir, commonDir] = asLines(stdout);
        return commonDir !== undefined && gitDir !== commonDir;
      }),

    mergeParents: () =>
      runScript(
        'bash',
        ['-c', 'cat "$(git rev-parse --git-path MERGE_HEAD)" 2>/dev/null || true'],
        asLines,
        inRepo,
      ),

    pickedHead: () =>
      runScript(
        'bash',
        [
          '-c',
          'cat "$(git rev-parse --git-path REBASE_HEAD)" 2>/dev/null || cat "$(git rev-parse --git-path CHERRY_PICK_HEAD)" 2>/dev/null || true',
        ],
        (stdout) => {
          const sha = stdout.trim();
          return sha === '' ? null : sha;
        },
        inRepo,
      ),

    indexTree: () => runScript('git', ['write-tree'], asText, inRepo),

    filesNaming: async (term, globs) => {
      if (globs.length === 0) return answered<readonly string[]>([]);
      // `git grep` exits 1 when nothing matches, which is an answer, not a failure.
      const run = await runProcess(
        'git',
        ['grep', '-l', '-F', '-e', term, '--', ...globs.map((glob) => `:(glob)${glob}`)],
        inRepo,
      );
      if (run.code === 0) return answered<readonly string[]>(asLines(run.stdout));
      if (run.code === 1) return answered<readonly string[]>([]);
      return failed<readonly string[]>();
    },

    mergeUnset: async (paths) => {
      if (paths.length === 0) return answered<readonly string[]>([]);
      return runScript(
        'git',
        ['check-attr', 'merge', '--', ...paths],
        (stdout) =>
          asLines(stdout)
            .filter((line) => line.endsWith(': merge: unset'))
            .map((line) => line.slice(0, -': merge: unset'.length)),
        inRepo,
      );
    },

    commitFiles: async (sha, options) => {
      const key = FULL_OID.test(sha) ? `${context.repoRoot}\0${options?.noRenames ? 1 : 0}\0${sha}` : undefined;
      const held = key === undefined ? undefined : commitFilesMemo.get(key);
      if (held !== undefined) return answered(held);
      // `--format=` empties the header so only the name-status body remains.
      // `-m --first-parent` is one reading and the two flags are inseparable.
      // Without `-m`, git prints NOTHING for a commit with two parents, so every
      // true merge reads as carrying no files. Without `--first-parent`, `-m`
      // emits one diff per parent and the answer gains paths the branch never
      // touched — measured on `109cce0ac`, 6 paths instead of 5. What remains is
      // what the default branch gained, which is also what a squash merge's one
      // parent already gave.
      const read = await runScript(
        'git',
        ['show', '--name-only', '--format=', ...(options?.noRenames ? ['--no-renames'] : []), '-m', '--first-parent', sha],
        asLines,
        inRepo,
      );
      if (read.ok && key !== undefined) rememberCommitFiles(key, read.value);
      return read;
    },

    recordCommit: async (file, field, ref) => {
      const escaped = field.replace(/[.[\]\\*^$+?(){}|]/g, '\\$&');
      // `-G` narrows the walk to commits whose diff touches a line of this
      // field; the patch then says whether the line was ADDED with a value.
      // `-m --first-parent` is one reading, as in `commitFiles`: a squash or a
      // merge commit carries the plan's diff against its first parent.
      return runScript(
        'git',
        [
          'log', '-m', '--first-parent', '-U0', '--format=@@%H',
          `-G^[ \t]*[-*][ \t]*\\*\\*${escaped}:\\*\\*`,
          ref, '--', file,
        ],
        (stdout) => recordCommitOf(stdout, field),
        { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
      );
    },

    pulse: async () => {
      try {
        return answered(await walkPulse(context, self));
      } catch {
        return failed<FleetReading>();
      }
    },

    listBlobs: async (ref, dir) => {
      // `ls-tree` reads `dir` and prints each path relative to the checkout
      // root, which can sit below the top level; the reader reads from the top.
      const plain = !/[\n\0]/.test(dir) && !/(?:^|\/)\.\.(?:\/|$)/.test(dir);
      const via = plain ? await throughReader(ref) : undefined;
      const under = via === undefined ? undefined : await prefixOf();
      if (via !== undefined && under !== undefined) {
        const inner = dir.replace(/^(?:\.\/)+/, '').replace(/^\.$/, '');
        const read = await listBlobsThrough(via.reader, via.oid, under === '' ? inner : `${under}/${inner}`);
        if (read.ok && under !== '') {
          return answered(read.value.map((blob) => ({ ...blob, path: blob.path.slice(under.length + 1) })));
        }
        if (settled(read)) return read;
      }
      return perCallListBlobs(ref, dir);
    },

    readBlobs: async (shas) => {
      // An empty list is an answer, and asking git for one would hang: `--batch`
      // reads until stdin closes and reports nothing, so the round trip buys a
      // spawn and an empty map either way.
      if (shas.length === 0) return answered<ReadonlyMap<string, string>>(new Map());
      const reader = await installed();
      if (reader !== undefined) {
        const read = await reader.contents(shas);
        if (read.ok) {
          return answered<ReadonlyMap<string, string>>(new Map(read.value.flatMap((answer, at): [string, string][] =>
            answer.found && answer.type === 'blob' ? [[shas[at]!, answer.body.toString('utf8')]] : [])));
        }
        if (settled(read)) return read;
      }
      const run = await runBytes(
        'git',
        ['cat-file', '--batch'],
        shas.join('\n') + '\n',
        { ...inRepo, maxBuffer: BATCH_MAX_BUFFER },
      );
      return run.code === 0
        ? answered(blobsOf(run.stdout))
        : failed<ReadonlyMap<string, string>>();
    },

    branchTips: (patterns) =>
      patterns.length === 0
        ? Promise.resolve(answered<readonly BranchTip[]>([]))
        : filesFirst(read((reader) => reader.branchTips(patterns)), () =>
            runScript(
              'git',
              ['for-each-ref', '--format=%(refname:short)\t%(objectname)', ...patterns],
              (stdout): readonly BranchTip[] =>
                asLines(stdout).flatMap((line) => {
                  const [ref, sha] = line.split('\t');
                  if (!ref || !sha) return [];
                  return [{ branch: ref.replace(/^origin\//, ''), sha }];
                }),
              inRepo,
            )),

    repoRoot: async () => resultOf(await answers.toplevel(context.repoRoot), asText),

    countBehind: async (ref) => {
      // IS THE QUESTION ANSWERABLE, THEN ANSWER IT. A detached HEAD parked at
      // the ref's tip counts 0 commits behind, which reads exactly like a
      // current branch — so `symbolic-ref` is asked first and a detached HEAD
      // answers null rather than falling through to a confident zero.
      const head = await runProcess('git', ['symbolic-ref', '--quiet', 'HEAD'], inRepo);
      if (head.code !== 0 || head.stdout.trim() === '') return answered<number | null>(null);
      const count = await runProcess('git', ['rev-list', '--count', `HEAD..${ref}`], inRepo);
      if (count.code !== 0) return failed<number | null>();
      const raw = count.stdout.trim();
      // A non-numeric reading is a failed measurement rather than a zero one:
      // parsing loosely here turns every unforeseen git error into "up to date".
      return /^\d+$/.test(raw) ? answered<number | null>(Number(raw)) : failed<number | null>();
    },

    countAhead: async (ref) => {
      const count = await runProcess('git', ['rev-list', '--count', `${ref}..HEAD`], inRepo);
      if (count.code !== 0) return failed<number>();
      const raw = count.stdout.trim();
      return /^\d+$/.test(raw) ? answered(Number(raw)) : failed<number>();
    },

    showFile: async (ref, path) => {
      const via = /[\n\0]/.test(path) ? undefined : await throughReader(ref);
      if (via !== undefined) {
        const read = await via.reader.contents([`${via.oid}:${path}`]);
        if (!read.ok && settled(read)) return read;
        const answer = read.ok ? read.value[0]! : undefined;
        if (answer !== undefined && !answer.found) return failed<string>();
        if (answer?.found === true && answer.type === 'blob') return answered(answer.body.toString('utf8'));
      }
      return runScript('git', ['show', `${ref}:${path}`], (stdout) => stdout, inRepo);
    },

    isRepository: async () => {
      const run = await runProcess('git', ['rev-parse', '--git-dir'], inRepo);
      // A non-zero exit IS the answer here, and the only one this call can give
      // wrongly: `rev-parse --git-dir` reaches no network and no remote, so it
      // fails for exactly one reason.
      return answered(run.code === 0);
    },

    refState: (scope) =>
      filesFirst(read((reader) => reader.refState(scope)), () =>
        runScript(
          'git',
          ['for-each-ref', '--format=%(refname) %(objectname) %(HEAD)', ...NAMESPACES[scope]],
          refStatesOf,
          { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
        )),

    refStateSync: (scope) =>
      filesFirstSync(read((reader) => reader.refState(scope)), () =>
        runScriptSync(
          'git',
          ['for-each-ref', '--format=%(refname) %(objectname) %(HEAD)', ...NAMESPACES[scope]],
          refStatesOf,
          { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
        )),

    countAheadSync: (branch) =>
      runScriptSync(
        'git',
        ['rev-list', '--count', `refs/remotes/origin/${branch}..refs/heads/${branch}`],
        (stdout) => {
          const raw = asText(stdout);
          // A non-numeric reading is a failed measurement, never a zero one:
          // zero reads as *nothing to push*, which is a claim about the branch.
          if (!/^\d+$/.test(raw)) throw new Error(`git rev-list: unreadable count ${raw}`);
          return Number(raw);
        },
        inRepo,
      ),

    lastCommitTouching: (path) =>
      runScript('git', ['log', '-1', '--format=%H', 'HEAD', '--', path], asText, inRepo),

    hashFilesSync: (paths) => {
      if (paths.length === 0) {
        return answered<ReadonlyMap<string, string>>(new Map());
      }
      // Through stdin rather than an argument vector: a plan estate is
      // unbounded and an argument list is not, which is the reason
      // `--stdin-paths` is the form asked for.
      const run = runProcessSync(
        'git',
        ['hash-object', '--stdin-paths'],
        { ...inRepo, maxBuffer: REFS_MAX_BUFFER, stdin: paths.join('\n') + '\n' },
      );
      return resultOf(run, (stdout) => oidsOf(stdout, paths));
    },

    fileExistsSync: (ref, path) => {
      const run = runProcessSync('git', ['cat-file', '-e', `${ref}:${path}`], inRepo);
      // Exit 128 is *no such object*, exit 0 is *there*. Both are answers about
      // presence; neither is a failure of the call.
      return answered(run.code === 0);
    },

    branchDates: (patterns) =>
      patterns.length === 0
        ? Promise.resolve(answered<readonly BranchDate[]>([]))
        : runScript(
            'git',
            [
              'for-each-ref',
              '--format=%(refname:short)\t%(committerdate:unix)',
              ...patterns,
            ],
            (stdout): readonly BranchDate[] =>
              asLines(stdout).flatMap((line) => {
                const [ref, at] = line.split('\t');
                if (!ref || !at || !/^\d+$/.test(at)) return [];
                return [{ branch: ref.replace(/^origin\//, ''), committedAt: Number(at) }];
              }),
            { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
          ),

    unmergedBranches: (ref) =>
      runScript(
        'git',
        // plot-ancestry: evidence — the branches git cannot see in `ref`,
        // reported as a list. A squash-merged branch appears here, and what
        // reads the list asks the host about each one.
        ['branch', '-r', '--no-merged', ref, '--format=%(refname:short)'],
        (stdout) =>
          asLines(stdout)
            .map((name) => name.replace(/^origin\//, ''))
            .filter((name) => name !== 'HEAD'),
        { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
      ),

    remoteUrl: (remote) =>
      runScript('git', ['remote', 'get-url', remote], asText, inRepo),

    commitsSync: (dir, range, max) =>
      runScriptSync(
        'git',
        ['-C', dir, 'log', '--no-merges', `--max-count=${max}`, '--format=%h %s', range],
        (stdout): readonly CommitLine[] =>
          asLines(stdout).flatMap((line) => {
            const at = line.indexOf(' ');
            return at === -1
              ? []
              : [{ sha: line.slice(0, at), subject: line.slice(at + 1) }];
          }),
        inRepo,
      ),

    commitSubjects: (range) =>
      runScript(
        'git',
        ['log', '--boundary', '--format=%m|%H|%T|%P|%at|%s', range],
        commitSubjectsOf,
        { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
      ),

    firstParentCommits: (range) =>
      runScript(
        'git',
        ['log', '--topo-order', '--format=%H|%T|%P|%s', range],
        firstParentCommitsOf,
        { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
      ),

    planAdditions: (ref, dir) =>
      runScript(
        'git',
        ['log', ref, '--diff-filter=AR', '--name-status', '--format=@%H', '--', dir],
        additionsOf,
        { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
      ),

    planAuthors: (ref, dir) =>
      runScript(
        'git',
        ['log', ref, '--diff-filter=AR', '--name-status', '--format=@%H\t%an', '--', dir],
        authorsOf,
        { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
      ),

    branchPlanAuthors: (base, tip, dir) =>
      runScript(
        'git',
        ['log', `${base}..${tip}`, '--diff-filter=AR', '--name-status', '--format=@%H\t%an', '--', dir],
        authorsOf,
        { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
      ),

    firstParentAddition: (ref, path) =>
      runScript(
        'git',
        ['log', '--first-parent', '--diff-merges=first-parent', '--diff-filter=A', '--max-count=1', '--no-patch', '--format=%H', ref, '--', path],
        asText,
        inRepo,
      ),

    mergeSubjects: (ref, max) =>
      runScript(
        'git',
        ['log', ref, '--merges', `--max-count=${max}`, '--format=%H %s'],
        mergesOf,
        { ...inRepo, maxBuffer: REFS_MAX_BUFFER },
      ),

    contains: async (ancestor, descendant): Promise<PortResult<Containment>> => {
      const run = await runProcess(
        'git',
        // plot-ancestry: evidence — the reaper's branch kind (reap.ts) decides:
        // a wrong "yes" on containment can delete a pinned local ref, the one
        // case `CLAUDE.md`'s *One Answer To "Did This Land"* allows; `unknown`
        // proves nothing and keeps the branch.
        ['merge-base', '--is-ancestor', ancestor, descendant],
        inRepo,
      );
      if (run.code === 0) return answered<Containment>('yes');
      if (run.code === 1) return answered<Containment>('no');
      return answered<Containment>('unknown');
    },

    containsMany: async (pairs): Promise<PortResult<readonly Containment[]>> => {
      if (pairs.length === 0) return answered<readonly Containment[]>([]);
      const unknowns = pairs.map((): Containment => 'unknown');
      // A SHALLOW CHECKOUT OR A REWRITTEN GRAPH REFUSES THE WHOLE BATCH, and the
      // refusal answers `unknown` — a walk over history git cannot see would
      // answer `no` for a commit that is contained.
      const shallow = await runProcess('git', ['rev-parse', '--is-shallow-repository'], inRepo);
      if (shallow.code !== 0) return failed<readonly Containment[]>();
      if (shallow.stdout.trim() !== 'false') return answered(unknowns);
      const replaced = await runProcess('git', ['for-each-ref', '--count=1', 'refs/replace'], inRepo);
      if (replaced.code !== 0) return failed<readonly Containment[]>();
      if (replaced.stdout.trim() !== '') return answered(unknowns);

      // ONE READ NAMES EVERY REVISION: a revision this checkout lacks prints
      // `<rev> missing` on its own line and does not stop the rest.
      const revs = [...new Set(pairs.flatMap((p) => [p.ancestor, p.descendant]))];
      const shaOf = await commitsOf(revs);
      if (shaOf === null) return failed<readonly Containment[]>();

      // ONE WALK PER DISTINCT DESCENDANT, not per pair: the walk lists every
      // commit the descendant reaches, and each ancestor is a set lookup.
      const reach = new Map<string, Set<string>>();
      for (const rev of new Set(pairs.map((p) => p.descendant))) {
        const sha = shaOf.get(rev);
        if (sha === undefined || reach.has(sha)) continue;
        // plot-ancestry: evidence — the same question as `contains` above, asked
        // for a list; the caller decides what containment means and reads
        // `unknown` as proving nothing.
        const walk = await runBytes('git', ['rev-list', '--end-of-options', sha], '', {
          ...inRepo,
          maxBuffer: BATCH_MAX_BUFFER,
        });
        if (walk.code !== 0) return failed<readonly Containment[]>();
        reach.set(sha, new Set(walk.stdout.toString('utf8').split('\n')));
      }
      return answered(
        pairs.map(({ ancestor, descendant }): Containment => {
          const a = shaOf.get(ancestor);
          const d = shaOf.get(descendant);
          if (a === undefined || d === undefined) return 'unknown';
          return reach.get(d)?.has(a) === true ? 'yes' : 'no';
        }),
      );
    },

    firstParentLine: (sha, max) =>
      runScript(
        'git',
        // plot-ancestry: evidence — the default-branch refresh reads the line
        // only to find the commits between its head and its settled commit;
        // a failed walk advances nothing.
        ['rev-list', '--first-parent', `--max-count=${max}`, '--end-of-options', sha],
        (stdout): readonly string[] => asLines(stdout),
        inRepo,
      ),

    remoteHead: (branch) => filesFirst(read((reader) => reader.remoteHead(branch)), () => remoteHeadGit(branch)),

    tagsContaining: async (sha) => {
      const run = await runProcess('git', ['tag', '--contains', sha], inRepo);
      // `--contains` on an unknown sha exits non-zero; an empty answer for a
      // valid commit with no containing tags is not that — git exits 0 and
      // prints nothing.
      if (run.code !== 0) return failed<readonly string[]>();
      const tags = run.stdout
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => /^v\d+\.\d+\.\d+$/.test(line))
        .sort(compareVersions);
      return answered(tags);
    },

    tagDate: (tag) =>
      runScript('git', ['log', '-1', '--format=%as', tag], asText, inRepo),

    releaseTagsMerged: async (ref) => {
      // plot-ancestry: evidence — names the newest release tag the ref carries;
      //   releaseUnbooked reports from it and books, deletes or merges nothing,
      //   and a failed read answers unaskable.
      const run = await runProcess('git', ['tag', '--merged', ref], inRepo);
      if (run.code !== 0) return failed<readonly string[]>();
      return answered(
        run.stdout
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => /^v\d+\.\d+\.\d+$/.test(line))
          .sort(compareVersions),
      );
    },

    // The board's adapter holds no network call: `remoteTip` and
    // `fetchRemoteHead` are composed from `refs-remote-git.ts` at the loop's
    // own wiring, and a poll path that asks this instance gets `unaskable`
    // rather than a read over the wire.
    remoteTip: async () => unaskable<RemoteTipReading>(),
    fetchRemoteHead: async () => unaskable<RemoteHeadAnswer>(),
    remoteSha: async () => unaskable<RemoteShaReading>(),
    remoteTips: async () => unaskable<RemoteTipsReading>(),
  };
  return self;
};
