// THROUGH THE NARROW PATHS, as `verify.ts` does, so the bundle carries the
// adapters and rules this command uses and no more.
import { hostShell } from '@plot-pm/domain/adapters/host/host-shell';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import { runProcess } from '@plot-pm/domain/adapters/run-script';
import { processAnswers } from '@plot-pm/domain/adapters/git-dirs/git-dirs';
import { stateHomeAt } from '@plot-pm/domain/adapters/state-home/state-home-git';
import { processesShell } from '@plot-pm/domain/adapters/processes/processes-shell';
import { boundedRunProcess } from '@plot-pm/domain/adapters/bounded-run/bounded-run-process';
import { agentRunCommand } from '@plot-pm/domain/adapters/agent-run/agent-run-command';
import { HARNESS_LIMIT_LINES } from '@plot-pm/domain/adapters/harness/limit-lines';
import { checkedReview, type JudgedReview } from '@plot-pm/domain/rules/checked-review';
import type { Host, Pr, Refs, Trees } from '@plot-pm/domain';
import type { AgentRun } from '@plot-pm/domain/ports/agent-run';
import { roleFilesAt } from '@plot-pm/fleet/shared/role-files';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { isSyncPr, mayBeSyncPr, syncPathVerdict, type UnreadSyncGate } from '@plot-pm/domain/rules/state-sync';
import { stateSyncGateFor, type StateSyncGate } from './state-sync-gate.ts';
import {
  emptyChange,
  reviewerCommand,
  reviewerRoleFloor,
  reviewRequestBlock,
  reviewSliceOf,
  keyedFindingLines,
  reviewVerdict,
  type ReviewCounts,
} from '@plot-pm/domain/rules/review-verdict';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { planningCloneGit } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import { planForBranch } from '@plot-pm/domain/rules/plan-for-branch';
import { findPlanForBranch } from './plan-lookup.ts';
import { carriedReview, type CarriedReview, type PriorReview } from '@plot-pm/domain/rules/review-carry';
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';

/**
 * Reviews one pull request and records the result as the `plot/review` commit
 * status on the head that was reviewed.
 *
 * ```
 * plot-review.mjs [<pr>]
 * ```
 *
 * With no number, the current branch's PR. The head SHA is read from the host
 * at the start of the run, never from the caller. The reviewer agent runs in a
 * detached worktree at that SHA, and the worktree is removed whatever the
 * outcome. Before the run, the change is read in that worktree: the merge base
 * of `origin/<base>` and the head, the changed files, and the full diff. The
 * diff is written to `<pr>-<sha>.diff` in the reviews directory under the git
 * common directory, never inside the reviewed tree, and the request names the
 * files and that file and tells the reviewer to judge only this change. A diff
 * that cannot be read refuses. The agent runs read-only on the `command` runner with the fragment
 * `reviewerCommand` builds: read and search tools only, no MCP server, no
 * settings from the reviewed tree, the reviews directory as its one added
 * read directory, and never the `Verify command` fragment.
 * The agent's final answer is written to a verdict file under the git common
 * directory and read through `reviewVerdict`, never as free text.
 *
 * No finding opens a follow-up issue: a HIGH finding holds the PR at
 * `plot/review=failure` until #2903's fixer loop owns the ticket. Zero HIGH findings writes
 * `success` with `no HIGH findings`; one or more writes `failure` with the HIGH
 * count. The status's `target_url` is the PR.
 *
 * Every finding, of any severity, goes into one PR comment instead: a marked
 * comment (`findingsMarker`) that a later run on the same PR edits in place
 * rather than duplicating, so one PR carries at most one findings comment
 * however many heads were reviewed. The comment and the status description
 * carry the same run marker, the review's UTC timestamp to the second, so a
 * reader can match the two. A verdict with no finding at all posts no comment.
 *
 * On a host that cannot take PR comments (`unaskable`, as Bitbucket answers),
 * or where posting the comment fails, the status is still written, the output
 * names the verdict file holding the findings, and the run exits
 * {@link EXIT.issueNotOpened}.
 *
 * A change whose file list is empty, or holds only `PLOT-BLOCKED*` markers
 * (`emptyChange`), starts no reviewer and posts no comment: the run writes
 * `failure` with `empty-change: PR #<n> changes no file` and exits
 * {@link EXIT.refused}. The check runs before the diff file is written and
 * before an earlier review is carried, so a passed review of an empty diff
 * never carries to a head that changes nothing.
 *
 * Every other refusal writes no status and exits non-zero with the reason.
 */

/** The exit codes the caller reads. */
export const EXIT = {
  /** A status was written. */
  ok: 0,
  /** The arguments were unusable. */
  usage: 2,
  /** The run refused; no status was written, except `failure` for an empty change. */
  refused: 3,
  /**
   * A status was written, and the findings were not posted: the host cannot
   * take PR comments, or posting the comment failed.
   */
  issueNotOpened: 4,
} as const;

/** The commit-status context this command writes. */
export const REVIEW_CONTEXT = 'plot/review';

/** How long one review may run before it is ended, in seconds. */
export const REVIEW_BOUND_SECONDS = 3600;

/** The change a pull request carries, read in the review worktree. */
export type ReviewChange =
  | { ok: true; mergeBase: string; files: string[]; diff: string }
  | { ok: false; why: string };

/** What a review run touches, so a test can supply values instead of a machine. */
export interface ReviewDeps {
  host: Host;
  trees: Trees;
  /** Reads the reviewer's role file from `origin/<default>`. */
  refs: Pick<Refs, 'defaultBranch' | 'showFile'>;
  /** The agent connector that runs `command`, the reviewer's shell fragment. */
  agentRun: (command: string) => AgentRun;
  repoRoot: string;
  /** The git common directory, absolute. */
  commonDir: string;
  /** The base branch name the PR targets. */
  base: string;
  /** The current branch, for a run given no PR number. */
  currentBranch: string;
  /** Makes `sha` available locally; true when it is. */
  fetchSha: (sha: string) => Promise<boolean>;
  /**
   * Reads the change in `tree`: fetches `origin/<base>`, then the merge base
   * with `sha`, the changed files, and the full diff.
   */
  readChange: (tree: string, base: string, sha: string) => Promise<ReviewChange>;
  /**
   * The sync PR path gate; null or absent where no `State branch` key is
   * declared, so a review runs as it did before the key existed. An
   * {@link UnreadSyncGate} where the key or the default branch could not be read.
   */
  stateSync?: StateSyncGate | UnreadSyncGate | null;
  readText: (file: string) => string | null;
  /** The file names in `dir`; an empty list where it does not exist or cannot be read. */
  listFiles: (dir: string) => string[];
  /** A file's modification time in milliseconds; null where it does not exist or cannot be read. */
  modifiedMs: (file: string) => number | null;
  /**
   * The text of the plan whose slices name `branch`, read through the plan
   * lookup; null where no plan names it or the lookup did not read.
   */
  planText: (branch: string) => Promise<string | null>;
  writeText: (file: string, text: string) => void;
  removeFile: (file: string) => void;
  /** The current time, UTC to the second, as `2026-10-19T16:44:37Z`. */
  now: () => string;
  /** This process's id, for the run lock. */
  pid: () => number;
  /** A fresh unique id, for the run lock and the newest-pending check. */
  runId: () => string;
  /**
   * Whether a pid is a live process. `null` where the question could not be
   * put at all — the same three-way answer `pidAlive` in `slots-file.ts`
   * gives, so a lock whose liveness cannot be determined is never treated as
   * dead.
   */
  isAlive: (pid: number) => boolean | null;
  /**
   * Publishes `content` under `path`, whole, the way `slots-file.ts` claims a
   * slot: write a scratch file first, then `link` it into `path`. `wx` alone
   * publishes the name before the content, so a second reader could open an
   * empty file; `link` only ever makes a complete one visible.
   *
   * @returns `taken` where `path` is now held by this write, `held` where a
   *   name was already there, `failed` where the filesystem refused outright.
   */
  publishLock: (path: string, content: string) => 'taken' | 'held' | 'failed';
  /** Removes a lock file; a missing file is success, matching `removeFile`. */
  removeLock: (path: string) => void;
}

/** One run's claim on a `<pr>-<sha>` lock. */
interface RunLock {
  pid: number;
  runId: string;
}

/** How a run lock is written — one line, two fields, no parser needed. */
const encodeLock = (lock: RunLock): string => `${Math.trunc(lock.pid)}\t${lock.runId}\n`;

/** Reads a run lock back, or null where the text is not one this wrote. */
const decodeLock = (text: string): RunLock | null => {
  const [pid, runId] = text.trim().split('\t');
  const parsedPid = Number(pid);
  if (!Number.isFinite(parsedPid) || runId === undefined || runId === '') return null;
  return { pid: parsedPid, runId };
};

/** What one review run answered. */
export interface ReviewOutcome {
  /** The exit code. */
  code: number;
  /** The lines to print, without newlines. */
  lines: string[];
}

const refuse = (why: string): ReviewOutcome => ({ code: EXIT.refused, lines: [`plot-review: ${why}`] });

/**
 * Refuses a run whose PR-state read failed. A failed read is not an absent PR,
 * so it never says "has no pull request".
 *
 * @param deps - the ports; the host's last refusal names the reason.
 * @param asked - the PR number or branch the run asked about.
 * @param looked - the failed read.
 * @returns the refusal naming the host's reason.
 */
const unanswered = (deps: ReviewDeps, asked: string, looked: { why: 'failed' } | { why: 'unaskable'; reason?: string }): ReviewOutcome => {
  const said = looked.why === 'unaskable' ? looked.reason : deps.host.lastRefusal()?.said;
  const subject = /^[0-9]+$/.test(asked) ? `#${asked}` : asked;
  return refuse(`the host did not answer the PR state of ${subject}: ${said ?? 'no reason given'}`);
};

/** `deps.writeText(file, text)` fails with a message naming `file`, instead of throwing. */
const writeTextOutcome = (deps: ReviewDeps, file: string, text: string): ReviewOutcome | null => {
  try {
    deps.writeText(file, text);
    return null;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return refuse(`could not write ${file}: ${reason}`);
  }
};

/**
 * Takes the exclusive run lock at `path`, the way `slots-file.ts` claims a
 * slot: write the whole claim to a scratch file, then publish it with `link`
 * so the name and the content always arrive together. A lock already held by
 * a dead pid is moved aside and the take is tried once more; held by a live
 * one, this run refuses.
 *
 * @returns this run's own lock, or null where another live run holds it or
 *   the filesystem refused outright.
 */
const acquireRunLock = (deps: ReviewDeps, path: string): RunLock | null => {
  const mine: RunLock = { pid: deps.pid(), runId: deps.runId() };
  const scratch = `${path}.${mine.pid}.${mine.runId}.tmp`;
  try {
    deps.writeText(scratch, encodeLock(mine));
  } catch {
    return null;
  }
  try {
    const first = deps.publishLock(scratch, path);
    if (first === 'taken') return mine;
    if (first === 'failed') return null;
    const held = decodeLock(deps.readText(path) ?? '');
    if (held !== null && deps.isAlive(held.pid) !== false) return null;
    deps.removeLock(path);
    const retaken = deps.publishLock(scratch, path);
    return retaken === 'taken' ? mine : null;
  } finally {
    deps.removeLock(scratch);
  }
};

/**
 * The findings comment's body, naming the PR URL, the reviewed head and the
 * counts, followed by the reviewer's verdict text.
 *
 * @param sha - the reviewed head.
 * @param prUrl - the PR's URL.
 * @param counts - the verdict's counts.
 * @param verdictText - the reviewer's final answer.
 * @param run - this run's marker, shared with the status description so a
 *   reader can match the two.
 * @returns the comment body.
 */
const findingsBody = (
  sha: string,
  prUrl: string,
  counts: ReviewCounts,
  verdictText: string,
  run: string,
): string => [
  `The reviewer found HIGH ${counts.high}, MEDIUM ${counts.medium}, LOW ${counts.low} on ${prUrl} at ${sha}.`,
  '',
  verdictText.trim(),
  '',
  `run ${run}`,
].join('\n');

/**
 * The most UTF-8 bytes a PR comment body may hold. GitHub caps a comment at
 * 65,536 characters, and a character is at least one byte, so a byte cap of the
 * same number holds under it. It also keeps the body, which reaches `gh` as one
 * argv string, under Linux's 128 KiB limit for a single argument.
 */
const PR_COMMENT_BYTES = 65536;

const utf8Bytes = (text: string): number => Buffer.byteLength(text, 'utf8');

/** The marker one PR's findings comment carries, so a later run edits it instead of posting a second. */
const findingsMarker = (pr: number): string => `<!-- plot-review-findings pr-${pr} -->`;

/**
 * The PR comment that carries a review's findings, cut to {@link PR_COMMENT_BYTES}.
 *
 * Only the verdict text is cut, at a code-point boundary, so the counts line
 * and the closing `run` marker always survive. A cut comment names the verdict
 * file by its basename: the full path is the reviewing machine's and a PR
 * reader cannot open it.
 *
 * @param text - builds the comment from a (possibly cut) verdict text.
 * @param verdictText - the reviewer's final answer, verbatim.
 * @param verdictFile - the local path holding the uncut verdict.
 * @returns the comment body, at most {@link PR_COMMENT_BYTES} UTF-8 bytes.
 */
const prCommentBody = (text: (verdict: string) => string, verdictText: string, verdictFile: string): string => {
  const whole = text(verdictText);
  if (utf8Bytes(whole) <= PR_COMMENT_BYTES) return whole;
  const note = `\n\n…truncated; the full verdict is in ${path.basename(verdictFile)} under the reviewing machine's plot/state/reviews/`;
  const room = PR_COMMENT_BYTES - utf8Bytes(text('')) - utf8Bytes(note);
  let kept = '';
  let used = 0;
  for (const point of verdictText.trim()) {
    used += utf8Bytes(point);
    if (used > room) break;
    kept += point;
  }
  return text(kept + note);
};

/**
 * Reads the head's `plot/review` status as the Review app wrote it.
 *
 * A status from another writer is never this run's to read: a forged `success`
 * does not end the run, and a foreign `pending` does not supersede it.
 *
 * @param deps - the ports.
 * @param number - the PR number.
 * @returns the judged reading, or null where the host did not answer the status or the Review app's login.
 */
const readTrusted = async (deps: ReviewDeps, number: number): Promise<JudgedReview | null> => {
  const [read, writer] = await Promise.all([deps.host.prReview(number), deps.host.reviewWriter()]);
  if (!read.ok || !writer.ok) return null;
  return checkedReview(read.value, writer.value);
};

/**
 * Refuses a sync PR whose diff leaves the paths Plot writes, and a PR that
 * could be a sync PR while the gate is unread; null where it is no sync PR or
 * the diff is inside the set.
 */
const syncPathRefusal = async (deps: ReviewDeps, pr: Pr, sha: string): Promise<ReviewOutcome | null> => {
  const gate = deps.stateSync;
  if (!gate) return null;
  if ('unread' in gate) {
    return mayBeSyncPr(pr, gate)
      ? refuse(`the ${gate.unread === 'state-branch-key' ? 'State branch key' : 'default branch'} could not be read, and PR #${pr.number} could be a sync PR: sync-gate-unread. Nothing was reviewed.`)
      : null;
  }
  if (!isSyncPr(pr, gate.target, gate.defaultBranch)) return null;
  const verdict = syncPathVerdict(await gate.diff(sha), gate.pathSet);
  if (verdict.ok) return null;
  return refuse(verdict.refusal === 'sync-diff-unread'
    ? `the diff of sync PR #${pr.number} could not be read: ${verdict.refusal}. Nothing was reviewed.`
    : `sync PR #${pr.number} changes ${verdict.paths.join(', ')}, outside the paths Plot writes: ${verdict.refusal}. Nothing was reviewed.`);
};

/**
 * Reads the head's `plot/review` status, then writes this run's `pending`
 * status with `run <run id>` in its description.
 *
 * The read comes first because `pending` becomes the newest status on the
 * head: a `failure` written before this run is only visible before that
 * write. A head that reads `failure` gets no `pending` write, so a run that
 * stops before its final write leaves the `failure` in place.
 *
 * @param deps - the ports.
 * @param pr - the pull request under review.
 * @param sha - the reviewed head.
 * @param lock - this run's lock, whose run id the description carries.
 * @returns null where `pending` was written; otherwise the refusal, which
 *   names a failed read, a reading for another head, an existing `failure`,
 *   or a refused write.
 */
const markPending = async (deps: ReviewDeps, pr: Pr, sha: string, lock: RunLock): Promise<ReviewOutcome | null> => {
  const before = await readTrusted(deps, pr.number);
  if (before === null) return refuse(`the host did not answer the review status of PR #${pr.number}`);
  if (before.sha !== sha) return refuse(`the host read the review status of PR #${pr.number} on ${before.sha}, not on ${sha}`);
  if (before.state === 'failure') return refuse(`${sha} already carries a failure status; no run replaces it`);
  const pending = await deps.host.commitStatus({
    sha, state: 'pending', context: REVIEW_CONTEXT, description: `run ${lock.runId}`, targetUrl: pr.url,
  });
  return pending.ok ? null : refuse(`the host did not accept the pending status on ${sha}`);
};

/**
 * Writes `plot/review: failure` on `sha` for a change that holds no work, under
 * the same two write-time guards as {@link finishReview}: no write over a
 * `failure` on the head, and none over another run's `pending`.
 *
 * @param deps - the ports.
 * @param pr - the pull request under review.
 * @param sha - the reviewed head.
 * @param lock - this run's lock, whose run id the `pending` description carries.
 * @returns {@link EXIT.refused} with one line naming `empty-change`, or the
 *   refusal naming the guard or the refused write.
 */
const emptyChangeFailure = async (deps: ReviewDeps, pr: Pr, sha: string, lock: RunLock): Promise<ReviewOutcome> => {
  const reading = await readTrusted(deps, pr.number);
  if (reading !== null && reading.sha === sha) {
    if (reading.state === 'failure') return refuse(`${sha} already carries a failure status; no run replaces it`);
    if (reading.state === 'pending' && reading.description !== `run ${lock.runId}`) {
      return refuse(`superseded by ${reading.description || 'another run'} before the status could be written`);
    }
  }
  const description = `empty-change: PR #${pr.number} changes no file`;
  const written = await deps.host.commitStatus({
    sha, state: 'failure', context: REVIEW_CONTEXT, description, targetUrl: pr.url,
  });
  if (!written.ok) return refuse(`the host did not accept the status on ${sha}`);
  return refuse(`PR #${pr.number} ${sha} failure, ${description}; no reviewer ran`);
};

/**
 * Runs one review.
 *
 * @param deps - the ports and file operations.
 * @param ref - the PR number, or `''` for the current branch's PR.
 * @returns the exit code and the lines to print.
 */
/**
 * The earlier reviews of PR `number` that `reviews` holds a verdict and a diff
 * for, except the review of `sha`, in file-name order.
 */
const priorReviews = (deps: ReviewDeps, reviews: string, number: number, sha: string): PriorReview[] => {
  const name = new RegExp(`^${number}-([0-9a-f]{40})\\.md$`);
  return deps.listFiles(reviews).sort().flatMap((file) => {
    const head = name.exec(file)?.[1];
    if (head === undefined || head === sha) return [];
    const verdictText = deps.readText(path.join(reviews, file));
    const diff = deps.readText(path.join(reviews, `${number}-${head}.diff`));
    return verdictText === null || diff === null ? [] : [{ head, diff, verdictText }];
  });
};

/**
 * The keyed finding lines of PR `number`'s previous verdict: the newest
 * `<number>-<head>.md` in `reviews` by modification time, other than the
 * verdict of `sha`. An empty list where there is none.
 */
export const previousFindings = (deps: Pick<ReviewDeps, 'listFiles' | 'modifiedMs' | 'readText'>, reviews: string, number: number, sha: string): string[] => {
  const name = new RegExp(`^${number}-([0-9a-f]{40})\\.md$`);
  const newest = deps.listFiles(reviews)
    .filter((file) => { const head = name.exec(file)?.[1]; return head !== undefined && head !== sha; })
    .map((file) => ({ file, at: deps.modifiedMs(path.join(reviews, file)) }))
    .filter((entry): entry is { file: string; at: number } => entry.at !== null)
    .sort((a, b) => b.at - a.at || (a.file < b.file ? 1 : -1))[0];
  if (newest === undefined) return [];
  const text = deps.readText(path.join(reviews, newest.file));
  return text === null ? [] : keyedFindingLines(text);
};

export const reviewPr = async (deps: ReviewDeps, ref: string): Promise<ReviewOutcome> => {
  const asked = ref === '' ? deps.currentBranch : ref;
  if (asked === '') return refuse('no PR number given and the current branch is unknown');
  const looked = await deps.host.prState(asked);
  if (!looked.ok) return unanswered(deps, asked, looked);
  const pr = looked.value;
  if (pr === null) return refuse(`${asked} has no pull request`);
  if (pr.state !== 'OPEN') return refuse(`PR #${pr.number} is ${pr.state}, not open`);
  const sha = pr.headSha ?? '';
  if (sha === '') return refuse(`the host named no head commit for PR #${pr.number}`);
  if (pr.url === '') return refuse(`the host named no URL for PR #${pr.number}`);
  if (pr.base === '') return refuse(`the host named no base branch for PR #${pr.number}`);
  const outside = await syncPathRefusal(deps, pr, sha);
  if (outside !== null) return outside;

  const key = `${pr.number}-${sha}`;
  const reviews = path.join(deps.commonDir, 'plot', 'state', 'reviews');
  const verdictFile = path.join(reviews, `${key}.md`);
  const diffFile = path.join(reviews, `${key}.diff`);
  const lockFile = path.join(reviews, `${key}.lock`);
  const lines: string[] = [];

  const role = await roleFilesAt(
    { repoRoot: deps.repoRoot, trees: deps.trees, refs: deps.refs },
    { role: 'reviewer', outDir: path.join(deps.repoRoot, '.plot', 'state', 'reviewer'), settings: false },
  );
  if (role.read === 'refused') return refuse(`.claude/agents/reviewer.md is not usable: ${role.why}`);
  const floor = reviewerRoleFloor(role.definition);
  if (floor.read === 'refused') return refuse(`.claude/agents/reviewer.md is not usable: ${floor.why}`);
  const command = reviewerCommand({ model: floor.model, effort: floor.effort, maxTurns: role.maxTurns, agentsFile: role.agentsFile }, [reviews]);
  if (command.read === 'refused') return refuse(command.why);
  const agentRun = deps.agentRun(command.command);

  const lock = acquireRunLock(deps, lockFile);
  if (lock === null) return refuse(`PR #${pr.number} at ${sha} is already under review: review-running`);
  try {
    const started = await markPending(deps, pr, sha, lock);
    if (started !== null) return started;

    deps.removeFile(verdictFile);
    deps.removeFile(diffFile);
    const tree = path.join(deps.repoRoot, '.worktrees', `review-${pr.number}-${sha.slice(0, 7)}`);
    const logFile = path.join(deps.repoRoot, '.plot', 'logs', `review-${pr.number}-${sha.slice(0, 7)}.log`);
    if (!(await deps.fetchSha(sha))) return refuse(`commit ${sha} is not available locally and could not be fetched`);
    await deps.trees.prune();
    const added = await deps.trees.add(tree, sha);
    if (!added.ok) return refuse(`could not create the review worktree ${tree}`);
    let ran;
    let carried: CarriedReview | null = null;
    try {
      const change = await deps.readChange(tree, pr.base, sha);
      if (!change.ok) return refuse(`the change of PR #${pr.number} could not be read: ${change.why}`);
      if (emptyChange(change.files)) return await emptyChangeFailure(deps, pr, sha, lock);
      const diffWrite = writeTextOutcome(deps, diffFile, change.diff);
      if (diffWrite !== null) return diffWrite;
      carried = carriedReview(sha, change.diff, priorReviews(deps, reviews, pr.number, sha));
      if (carried !== null) {
        lines.push(`plot-review: the change of PR #${pr.number} at ${sha} equals the change reviewed at ${carried.from}; no reviewer ran`);
      }
      const planText = carried === null && pr.head !== '' ? await deps.planText(pr.head) : null;
      const request = reviewRequestBlock({
        pr: pr.number,
        headSha: sha,
        base: pr.base,
        mergeBase: change.mergeBase,
        files: change.files,
        diffPath: diffFile,
        diff: change.diff,
        slice: planText === null ? null : reviewSliceOf(planText, pr.head),
        previousFindings: previousFindings(deps, reviews, pr.number, sha),
      });
      if (carried === null) ran = await agentRun.run({
        worktree: tree,
        prompt: request,
        resumeId: '',
        role: 'reviewer',
        harness: '',
        model: floor.model,
        effort: floor.effort,
        maxTurns: role.maxTurns,
        maxSpendUsd: 0,
        boundSeconds: REVIEW_BOUND_SECONDS,
        contextWindow: 0,
        capabilities: ['read-only'],
        env: {},
        logFile,
        onStarted: () => {},
      });
    } finally {
      await deps.trees.removeOnly(tree);
    }
    if (carried !== null) {
      const carriedWrite = writeTextOutcome(deps, verdictFile, carried.verdictText);
      if (carriedWrite !== null) return carriedWrite;
      return finishReview(deps, pr, sha, verdictFile, carried.verdictText, carried.counts, lock, lines, carried.from);
    }
    if (ran === undefined || !ran.ok) return refuse('the reviewer run could not be started');
    if (ran.value.end.answer !== 'ran') return refuse(`the reviewer run ended without finishing: ${ran.value.end.answer}`);

    const verdictText = ran.value.finalText ?? '';
    if (verdictText.trim() === '') return refuse('the reviewer gave no final answer');
    const verdictWrite = writeTextOutcome(deps, verdictFile, verdictText);
    if (verdictWrite !== null) return verdictWrite;
    const verdict = reviewVerdict(verdictText);
    if (verdict.read === 'refused') return refuse(`verdict ${verdictFile} refused: ${verdict.why}`);

    return finishReview(deps, pr, sha, verdictFile, verdictText, verdict.counts, lock, lines);
  } finally {
    deps.removeLock(lockFile);
  }
};

/**
 * Writes the status tail alone, for a run that already has a verdict file
 * from an earlier, interrupted attempt: no fetch, no worktree, no agent.
 * Takes the same lock and the same two write-time guards as a full run.
 *
 * @param deps - the ports and file operations.
 * @param ref - the PR number, or `''` for the current branch's PR.
 * @returns the exit code and the lines to print.
 */
export const reviewStatusOnly = async (deps: ReviewDeps, ref: string): Promise<ReviewOutcome> => {
  const asked = ref === '' ? deps.currentBranch : ref;
  if (asked === '') return refuse('no PR number given and the current branch is unknown');
  const looked = await deps.host.prState(asked);
  if (!looked.ok) return unanswered(deps, asked, looked);
  const pr = looked.value;
  if (pr === null) return refuse(`${asked} has no pull request`);
  if (pr.state !== 'OPEN') return refuse(`PR #${pr.number} is ${pr.state}, not open`);
  const sha = pr.headSha ?? '';
  if (sha === '') return refuse(`the host named no head commit for PR #${pr.number}`);
  if (pr.url === '') return refuse(`the host named no URL for PR #${pr.number}`);
  const outside = await syncPathRefusal(deps, pr, sha);
  if (outside !== null) return outside;

  const key = `${pr.number}-${sha}`;
  const reviews = path.join(deps.commonDir, 'plot', 'state', 'reviews');
  const verdictFile = path.join(reviews, `${key}.md`);
  const lockFile = path.join(reviews, `${key}.lock`);
  const lines: string[] = [];

  const verdictText = deps.readText(verdictFile);
  if (verdictText === null) return refuse(`no verdict file ${verdictFile} to write a status from`);
  const verdict = reviewVerdict(verdictText);
  if (verdict.read === 'refused') return refuse(`verdict ${verdictFile} refused: ${verdict.why}`);

  const lock = acquireRunLock(deps, lockFile);
  if (lock === null) return refuse(`PR #${pr.number} at ${sha} is already under review: review-running`);
  try {
    const started = await markPending(deps, pr, sha, lock);
    if (started !== null) return started;
    return finishReview(deps, pr, sha, verdictFile, verdictText, verdict.counts, lock, lines);
  } finally {
    deps.removeLock(lockFile);
  }
};

/**
 * The status-write tail, shared by a full run and `--status-only`: posts the
 * findings comment, then writes the final status under the newest-pending
 * and no-replace-failure guards.
 */
const finishReview = async (
  deps: ReviewDeps,
  pr: Pr,
  sha: string,
  verdictFile: string,
  verdictText: string,
  counts: ReviewCounts,
  lock: RunLock,
  lines: string[],
  carriedFrom?: string,
): Promise<ReviewOutcome> => {
  const after = await deps.host.prState(String(pr.number));
  if (after.ok && after.value !== null && (after.value.headSha ?? '') !== sha) {
    lines.push(`plot-review: the head of PR #${pr.number} moved to ${after.value.headSha} during review; the status is written on the reviewed ${sha}`);
  }

  const findings = counts.high + counts.medium + counts.low;
  const run = deps.now();
  let posted = true;
  if (findings !== 0) {
    const marker = findingsMarker(pr.number);
    const body = prCommentBody(
      (v) => `${marker}\n${findingsBody(sha, pr.url, counts, v, run)}`,
      verdictText,
      verdictFile,
    );
    const result = await deps.host.prComment(pr.number, body, marker);
    if (!result.ok) {
      posted = false;
      const why = result.why === 'unaskable'
        ? result.reason ?? 'this git host cannot take PR comments'
        : deps.host.lastRefusal()?.said ?? 'the host answered failed with no reason';
      lines.push(`plot-review: the findings were not posted on the PR: ${why}; they are only in ${verdictFile}`);
    }
  }

  const reading = await readTrusted(deps, pr.number);
  if (reading !== null && reading.sha === sha) {
    if (reading.state === 'failure') {
      return { code: EXIT.refused, lines: [...lines, `plot-review: ${sha} already carries a failure status; no run replaces it`] };
    }
    const newest = reading.description;
    if (reading.state === 'pending' && newest !== `run ${lock.runId}`) {
      return { code: EXIT.refused, lines: [...lines, `plot-review: superseded by ${newest || 'another run'} before the status could be written`] };
    }
  }

  const state = counts.high === 0 ? 'success' : 'failure';
  const counted = counts.high === 0 ? 'no HIGH findings' : `${counts.high} HIGH finding${counts.high === 1 ? '' : 's'}`;
  const description = carriedFrom === undefined ? counted : `${counted}; carried from ${carriedFrom.slice(0, 7)}`;
  const written = await deps.host.commitStatus({
    sha,
    state,
    context: REVIEW_CONTEXT,
    description: findings === 0
      ? description
      : posted ? `${description}; run ${run}` : `${description}; findings not posted`,
    targetUrl: pr.url,
  });
  if (!written.ok) {
    return { code: EXIT.refused, lines: [...lines, `plot-review: the host did not accept the status on ${sha}`] };
  }
  const found = counts.high === 0 ? 'no HIGH findings' : `${counts.high} HIGH`;
  const summary = carriedFrom === undefined ? found : `${found}, carried from ${carriedFrom}`;
  lines.push(`plot-review: PR #${pr.number} ${sha} ${state}, ${summary}`);
  return { code: posted ? EXIT.ok : EXIT.issueNotOpened, lines };
};

/** `git`, run in `cwd`. */
const git = (cwd: string, args: readonly string[], maxBuffer?: number) =>
  runProcess('git', ['-C', cwd, ...args], maxBuffer === undefined ? {} : { maxBuffer });

/** The largest diff, in bytes, that a review reads; a larger one refuses. */
export const REVIEW_DIFF_MAX_BYTES = 64 * 1024 * 1024;

/**
 * Reads the change between `origin/<base>` and `sha` in `tree`.
 *
 * @param tree - the review worktree, checked out at `sha`.
 * @param base - the base branch name.
 * @param sha - the head commit.
 * @returns the merge base, the changed files and the diff, or the step that failed.
 */
export const readChange = async (tree: string, base: string, sha: string): Promise<ReviewChange> => {
  const fetched = await git(tree, ['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`]);
  if (fetched.code !== 0) return { ok: false, why: `git fetch of origin/${base} failed` };
  const merged = await git(tree, ['merge-base', `origin/${base}`, sha]);
  const mergeBase = merged.stdout.trim();
  if (merged.code !== 0 || mergeBase === '') return { ok: false, why: `no merge base of origin/${base} and ${sha}` };
  const range = `${mergeBase}..${sha}`;
  const names = await git(tree, ['diff', '--no-ext-diff', '--name-only', range], REVIEW_DIFF_MAX_BYTES);
  if (names.code !== 0) return { ok: false, why: `git diff --name-only ${range} failed` };
  const diff = await git(tree, ['diff', '--no-ext-diff', '--no-color', range], REVIEW_DIFF_MAX_BYTES);
  if (diff.code !== 0) return { ok: false, why: `git diff ${range} failed or exceeded ${REVIEW_DIFF_MAX_BYTES} bytes` };
  return { ok: true, mergeBase, files: names.stdout.split('\n').filter((line) => line !== ''), diff: diff.stdout };
};

/**
 * Builds the dependencies from the machine this process runs on.
 *
 * @param cwd - a directory inside the repository or one of its linked trees.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @returns the dependencies, or null outside a repository.
 */
const machineDeps = async (cwd: string, scriptDir: string): Promise<ReviewDeps | null> => {
  const common = await processAnswers.absoluteCommonDir(cwd, cwd);
  const commonDir = common.stdout.trim();
  if (common.code !== 0 || commonDir === '') return null;
  // Where the state home is unread, the checkout itself is the root.
  const home = await stateHomeAt(cwd);
  const repoRoot = 'home' in home ? home.home : cwd;
  const context = { repoRoot, scriptDir };
  const host = hostShell(context);
  const branch = await git(cwd, ['branch', '--show-current']);
  const head = await git(repoRoot, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const boundedRun = boundedRunProcess(processesShell(context));
  const trees = treesGit(context);
  const refs = refsGit(context);
  const scripts = scriptsShell(context);
  const stateSync = await stateSyncGateFor(
    async (key, fallback) => {
      const answer = await scripts.config(key, fallback);
      return answer.ok ? { ok: true, value: answer.value.trim() || fallback } : answer;
    },
    { refs, trees, repoRoot },
  );
  return {
    host,
    trees,
    refs,
    stateSync,
    agentRun: (command) =>
      agentRunCommand({ boundedRun, fragment: command, limitPatterns: HARNESS_LIMIT_LINES.claude, now: Date.now }),
    repoRoot,
    commonDir,
    base: head.code === 0 ? head.stdout.trim().replace(/^origin\//, '') : 'main',
    currentBranch: branch.stdout.trim(),
    fetchSha: async (sha) => (await git(repoRoot, ['cat-file', '-e', `${sha}^{commit}`])).code === 0
      || (await git(repoRoot, ['fetch', '--quiet', 'origin', sha])).code === 0,
    readChange,
    readText: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null),
    listFiles: (dir) => {
      try {
        return readdirSync(dir);
      } catch {
        return [];
      }
    },
    modifiedMs: (file) => {
      try {
        return statSync(file).mtimeMs;
      } catch {
        return null;
      }
    },
    planText: (branch) => planTextFor(repoRoot, scriptDir, branch),
    writeText: (file, text) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, text);
      renameSync(`${file}.tmp`, file);
    },
    removeFile: (file) => rmSync(file, { force: true }),
    now: () => new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    pid: () => process.pid,
    runId: () => randomUUID(),
    isAlive: (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ESRCH') return false;
        if (code === 'EPERM') return true;
        return null;
      }
    },
    publishLock: (scratch, target) => {
      try {
        linkSync(scratch, target);
        return 'taken';
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EEXIST' ? 'held' : 'failed';
      }
    },
    removeLock: (file) => rmSync(file, { force: true }),
  };
};

/**
 * The text of the plan whose slices name `branch`: in the declared planning
 * clone, whose plans are listed and parsed at `origin/<default>`, read offline,
 * and whose text is read from the clone's checkout; or else in `Plan
 * directory` of the checkout at `repoRoot`.
 *
 * @returns the text; null where no plan names the branch, or where the
 *   clone, the plan directory, a parse or the file did not read.
 */
const planTextFor = async (repoRoot: string, scriptDir: string, branch: string): Promise<string | null> => {
  const context = { repoRoot, scriptDir };
  const source = await planningCloneGit(context).read({ offline: true });
  if (source.kind === 'unknown') return null;
  if (source.kind === 'source') {
    const store = source.plans(`origin/${source.mainBranch}`);
    const files = await store.listPlans();
    if (!files.ok) return null;
    const texts = new Map<string, string>();
    for (const file of files.value) {
      const read = await store.readText(file);
      if (read.ok && read.value !== null && read.value.includes(branch)) texts.set(file, read.value);
    }
    const records = await store.readPlans([...texts.keys()]);
    if (!records.ok) return null;
    const found = planForBranch(records.value, branch);
    return found === undefined ? null : (texts.get(found.file) ?? null);
  }
  const store = planStoreShell(context);
  const dir = await store.config('Plan directory', 'docs/plans/');
  const planDir = dir.ok && dir.value.trim() !== '' ? dir.value.trim() : 'docs/plans/';
  const found = await findPlanForBranch(store, planDir, branch);
  if (found.kind !== 'found') return null;
  const text = await store.readText(found.plan.file);
  return text.ok ? text.value : null;
};

/**
 * The command line.
 *
 * @param argv - the arguments after the script name.
 * @param cwd - a directory inside the repository or one of its linked trees.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @param write - where output goes.
 * @param warn - where refusals go.
 * @returns the process exit code.
 */
export const run = async (
  argv: readonly string[],
  cwd: string,
  scriptDir: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
  warn: (s: string) => void = (s) => process.stderr.write(s),
): Promise<number> => {
  let statusOnly = false;
  const positional: string[] = [];
  for (const arg of argv) {
    if (arg === '--status-only') statusOnly = true;
    else positional.push(arg);
  }
  if (positional.length > 1 || (positional[0] !== undefined && !/^\d+$/.test(positional[0]))) {
    warn('plot-review: usage: plot-review.mjs [<pr-number>] [--status-only]\n');
    return EXIT.usage;
  }
  const deps = await machineDeps(cwd, scriptDir);
  if (deps === null) {
    warn('plot-review: not a git repository — run this from inside the checkout\n');
    return EXIT.usage;
  }
  const outcome = statusOnly
    ? await reviewStatusOnly(deps, positional[0] ?? '')
    : await reviewPr(deps, positional[0] ?? '');
  const out = outcome.code === EXIT.ok ? write : warn;
  for (const line of outcome.lines) out(`${line}\n`);
  return outcome.code;
};

// Only when RUN as plot-review.mjs, never when imported — bundles share
// `import.meta.url`, so the basename tells this one from a bundle that includes it.
if (
  process.argv[1] &&
  path.basename(process.argv[1]) === 'plot-review.mjs' &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  void endEntry(await run(process.argv.slice(2), process.cwd(), scriptDir));
}
