import type { PortResult } from '../port-result.ts';
import type { ReapRecordRow, ReapRecordSnapshot } from '../ports/reap-record.ts';
import { reapProblems, type ReapProblem, type TreeReadings } from './reapable.ts';

/** Why a whole record is refused before any row is checked. */
export type RecordRefusal = 'foreign-repo' | 'stale';

/**
 * Whether a record may be acted on at all, before any row is checked.
 *
 * Two whole-record gates, checked once rather than per row: a record written
 * for a different checkout (`repoIdentity` mismatch — a copied or shared
 * file), and a record old enough that `Checks wait` no longer vouches for it.
 * Neither is a per-row concern, so neither belongs in
 * {@link recordedBranchVerdict} or {@link recordedWorktreeVerdict}.
 *
 * @param snapshot - the record `--dry-run` wrote.
 * @param currentRepoIdentity - this run's own `git rev-parse --git-common-dir` realpath.
 * @param nowMs - the current time, in epoch milliseconds.
 * @param checksWaitMs - how long a record stays trustworthy, in milliseconds.
 * @returns the refusal, or `null` when the record may be read for rows.
 */
export const recordRefusal = (
  snapshot: ReapRecordSnapshot,
  currentRepoIdentity: string,
  nowMs: number,
  checksWaitMs: number,
): RecordRefusal | null => {
  if (snapshot.repoIdentity !== currentRepoIdentity) return 'foreign-repo';
  const at = Date.parse(snapshot.at);
  if (!Number.isFinite(at) || nowMs - at > checksWaitMs) return 'stale';
  return null;
};

/**
 * Why a recorded row no longer survives the intersection `--yes` runs against
 * it.
 *
 * `not-recorded` is the one reason with no row at all — a bare `--yes` with no
 * record, or a branch/worktree/claim a person removed from the record by hand
 * (the brief's "removing rows from the record narrows a run"). Every other
 * reason but `tip-unread` names a LIVE reading that changed since the dry run
 * looked. `tip-unread` names a recorded tip of `''`: the dry run could not
 * read the tip, so no live tip can match it.
 */
export type RecordedRowRefusal =
  | 'not-recorded'
  | 'tip-changed'
  | 'tip-unread'
  | 'now-checked-out'
  | 'default-branch'
  | ReapProblem['refusal'];

/**
 * Whether a tip reading is unread.
 *
 * The reaper passes `''` for a tip whose read failed. An unread tip never
 * matches another tip, so a row with one is kept in every mode.
 *
 * @param tipSha - the tip sha as read, `''` where the read failed.
 * @returns true for `''`, false for any sha.
 */
export const tipUnread = (tipSha: string): boolean => tipSha === '';

/** What a dry run's record write came to. */
export type RecordOutcome = 'recorded' | 'no-repo-identity' | 'write-failed';

/**
 * Whether a dry run recorded what it decided.
 *
 * A dry run with no repository identity writes no record, and a write that
 * does not answer leaves the previous record in place. In both cases a later
 * `--yes` must not trust the record as this dry run's.
 *
 * @param identity - this run's repository identity, `null` where it could not
 *   be read.
 * @param writeResult - the result of `ReapRecord.write`, `null` where no write
 *   ran.
 * @returns `recorded` when the identity was read and the write answered,
 *   `no-repo-identity` when the identity is `null`, `write-failed` otherwise.
 */
export const recordOutcome = (
  identity: string | null,
  writeResult: PortResult<undefined> | null,
): RecordOutcome => {
  if (identity === null) return 'no-repo-identity';
  return writeResult !== null && writeResult.ok ? 'recorded' : 'write-failed';
};

/** One recorded row's fate: delete it, or keep it for a named reason. */
export interface RecordedRowVerdict {
  /** The row's identity — a branch name, or a worktree path. */
  identity: string;
  /** Whether the row survives the intersection. */
  act: boolean;
  /** Why it was kept, in order of urgency; empty when {@link act} is true. */
  refusals: readonly RecordedRowRefusal[];
}

/** What a fresh, narrow check reads about one recorded branch or claim row. */
export interface BranchRowCheck {
  /** The branch's current tip sha, read live. */
  tipSha: string;
  /** Whether any worktree holds the branch NOW, read live. */
  checkedOut: boolean;
  /** The repository's default branch. */
  defaultBranch: string;
}

/**
 * Whether a recorded branch or claim row still holds.
 *
 * Three live readings, each able to withdraw the record's permission on its
 * own: the branch moved since the dry run looked, something checked it out
 * since, or it turned out to BE the default branch (a record from before a
 * default-branch rename, say). None of the three is re-derived from the
 * record — each is read fresh, per the brief's settled decision that the
 * record is read by content and never trusted as a bare confirmation token.
 *
 * A recorded tip of `''` refuses as `tip-unread` in place of `tip-changed`,
 * whatever the live tip reads.
 *
 * @param row - the recorded row, or `undefined` when nothing recorded this
 *   identity — the brief's "removing rows from the record narrows a run".
 * @param check - what a fresh, narrow re-check found.
 * @returns the verdict: act, or keep for the reasons found — `tip-unread` or
 *   `tip-changed` first, then `now-checked-out`, then `default-branch`.
 */
export const recordedBranchVerdict = (
  row: ReapRecordRow | undefined,
  check: BranchRowCheck,
): RecordedRowVerdict => {
  if (row === undefined) {
    return { identity: '', act: false, refusals: ['not-recorded'] };
  }
  const refusals: RecordedRowRefusal[] = [];
  if (tipUnread(row.tipSha)) refusals.push('tip-unread');
  else if (check.tipSha !== row.tipSha) refusals.push('tip-changed');
  if (check.checkedOut) refusals.push('now-checked-out');
  if (row.identity === check.defaultBranch) refusals.push('default-branch');
  return { identity: row.identity, act: refusals.length === 0, refusals };
};

/**
 * Whether a recorded worktree row still holds.
 *
 * TWO GATES, NEITHER WAIVED BY THE OTHER. The live gate is
 * {@link reapProblems} run again, unchanged — the same five refusals a bare
 * `--yes` always ran, because the record names no exemption from them. The
 * record's OWN limit is additional: a desk whose tip moved since the dry run
 * recorded it is not the desk the operator approved, even where the live gate
 * alone would allow it today.
 *
 * @param row - the recorded row, or `undefined` when nothing recorded this
 *   worktree's path.
 * @param live - a fresh reading of the worktree, taken now.
 * @returns the verdict: act, or keep for the reasons found — the record's own
 *   `tip-unread` (a recorded tip of `''`) or `tip-changed` first, then every
 *   live refusal in {@link reapProblems}'s own order.
 */
export const recordedWorktreeVerdict = (
  row: ReapRecordRow | undefined,
  live: TreeReadings & { tipSha: string },
): RecordedRowVerdict => {
  if (row === undefined) {
    return { identity: '', act: false, refusals: ['not-recorded'] };
  }
  const refusals: RecordedRowRefusal[] = [];
  if (tipUnread(row.tipSha)) refusals.push('tip-unread');
  else if (live.tipSha !== row.tipSha) refusals.push('tip-changed');
  for (const problem of reapProblems(live)) refusals.push(problem.refusal);
  return { identity: row.identity, act: refusals.length === 0, refusals };
};
