import type { RunLogLine, RunLogStep } from '../ports/run-log.js';
import { nobodyCauseOf } from './whose-turn.js';

/** The row facts {@link nobodyHolds} reads. */
export interface NobodyRowReading {
  /** The PR's head SHA; `''` where the row carries none. */
  readonly headSha: string;
  /** The PR is OPEN. */
  readonly open: boolean;
  /** The PR's head branch. */
  readonly branch: string;
}

/** A `nobody` line that still holds: its cause, its head and when fleetd wrote it. */
export interface NobodyHold {
  readonly cause: string;
  readonly head: string;
  readonly at: string;
}

/** The steps that send a message about a slice and move nothing on it. */
const NOTICE_STEPS: ReadonlySet<RunLogStep> = new Set<RunLogStep>(['nobody', 'notified', 'release-notified']);

/** Whether a line records a step that moved its branch: outcome `moved`, or `moved: ` and detail. */
const movesBranch = (line: RunLogLine, branch: string): boolean =>
  line.branch === branch && !NOTICE_STEPS.has(line.step) && (line.outcome === 'moved' || line.outcome.startsWith('moved: '));

/**
 * The `nobody` line that still holds for one row, read from the run log.
 *
 * Answers the newest `nobody` line, in file order, whose branch is the row's
 * branch and whose head equals the row's `headSha`, while the PR is OPEN and
 * no later line on the branch records a moved step. A `nobody`, `notified` or
 * `release-notified` line moves nothing. The cause is the text after the
 * outcome's first `: `, as {@link nobodyCauseOf} reads it.
 *
 * @param row - the row's head SHA, whether its PR is OPEN, and its branch.
 * @param lines - the run log's lines, oldest first.
 * @returns the hold, or `undefined` where the PR is not OPEN, the row's
 *   `headSha` or branch is empty, no `nobody` line on the branch names the
 *   head, the newest such line holds no `: ` or an empty head, or a later
 *   moved line names the branch.
 */
export const nobodyHolds = (row: NobodyRowReading, lines: readonly RunLogLine[]): NobodyHold | undefined => {
  if (!row.open || row.headSha === '' || row.branch === '') return undefined;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i]!;
    if (movesBranch(line, row.branch)) return undefined;
    if (line.step !== 'nobody' || line.branch !== row.branch || line.head !== row.headSha) continue;
    const cause = nobodyCauseOf(line.outcome);
    return cause === null ? undefined : { cause, head: line.head, at: line.at };
  }
  return undefined;
};
