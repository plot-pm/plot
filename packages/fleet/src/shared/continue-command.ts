import { branchFromPulse, pulseBranchReading, type Caller, type FleetReading } from '@plot-pm/domain';
import {
  continueOnDesk,
  type ContinuationOptions,
  type DeskContinuation,
} from './continuation.ts';
import type { DeskMonitors } from '@plot-pm/domain';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { appendDeskActLine } from './person-line.ts';

const REFUSAL_DETAIL = {
  'no-pulse': 'no current fleet reading to look the branch up in',
  'pulse-partial':
    "the board's scan has not finished and the last finished scan does not name that branch; ask again after the next pulse",
  'unknown-branch': 'no plan on this board names that branch',
  'no-worktree': 'this machine holds no worktree for that branch',
  unattended: "an unattended caller does not amend a slice; an amendment is a person's instruction",
  'no-pr': 'the host holds no pull request for that branch; restart or continue it instead',
  'pr-merged': "the branch's pull request is merged; nothing is left to amend",
  'pr-closed': "the branch's pull request is closed; reopen it before you amend it",
  'pr-unanswerable': 'the host could not say whether the branch has an open pull request',
  'blocked-marker': 'an unanswered PLOT-BLOCKED marker sits in the tree; continue answers it',
  'fixer-in-flight': 'a fixer runs on the pull request now, or its record could not be read',
  'loop-alive': 'a live agent is working a turn on this desk; stop it and ask again',
} as const;

/** The refusals that say the branch or its desk was not found, answered 404. */
const NOT_FOUND: ReadonlySet<string> = new Set(['no-pulse', 'pulse-partial', 'unknown-branch', 'no-worktree']);

/**
 * The refusal for a reason {@link REFUSAL_DETAIL} names: 404 where the pulse
 * lookup found no branch or no worktree, 409 otherwise.
 *
 * @param reason - the refusal.
 * @param pr - the pull request the refusal is about, named first in the detail where given.
 * @returns a refusal carrying the reason's detail.
 */
export const refusal = (reason: keyof typeof REFUSAL_DETAIL, pr?: number): DeskContinuation => ({
  kind: 'refused',
  status: NOT_FOUND.has(reason) ? 404 : 409,
  reason,
  detail: pr === undefined ? REFUSAL_DETAIL[reason] : `#${pr}: ${REFUSAL_DETAIL[reason]}`,
});

/** What {@link continueBranch} needs. */
export interface ContinueBranchInput {
  opts: ContinuationOptions;
  /** Reads `## Plot Config` keys; the continuation engine's own reader where absent. */
  readCfg?: (opts: ContinuationOptions, key: string, fallback: string) => string;
  /** The fleet reading the branch is looked up in; `null` where there is none. */
  pulse: FleetReading | null;
  /** Whether the scan behind `pulse` finished; absent reads as `true`. */
  pulseComplete?: boolean;
  /** The pulse of the last scan that finished; absent reads as `null`. */
  lastCompletePulse?: FleetReading | null;
  branch: string;
  /** Who is asking; an unattended caller is refused before any read. */
  caller: Caller;
  /** The answer the new run reads; the caller has bounded it. */
  answer: string;
  /**
   * The `askedAt` of the question this answer targets, where the caller named
   * one. Absent, today's behaviour: the desk's current marker is used with no
   * comparison.
   */
  questionKey?: string;
  /** Who gave this answer: `unblocker`, or a person's handle. */
  author?: string;
  /** Starts the desk's monitor; the shell script where absent. */
  monitors?: DeskMonitors;
  /** The run log a started run appends its `person` line to; the repository's own where absent. */
  runLog?: RunLog;
}

/**
 * Continues the work on a branch's desk with a person's answer.
 *
 * Refuses `no-pulse` where there is no fleet reading, `pulse-partial` where an
 * unfinished scan and the last finished one both miss the branch,
 * `unknown-branch` where a finished reading does not list it, and
 * `no-worktree` where it lists no worktree on this machine. All four come before the `unattended` check. A
 * missing reading is unknown, so it refuses rather than starting an agent in a
 * directory it guessed.
 *
 * A started run appends one `person` line, `continue: <branch>`, to the run
 * log; a failed append is reported on stderr and leaves the answer unchanged.
 *
 * @param input - the repository, the reading, the branch and the answer.
 * @returns what {@link continueOnDesk} answers, or a 404 refusal.
 */
export const continueBranch = async (input: ContinueBranchInput): Promise<DeskContinuation> => {
  const reading = pulseBranchReading(
    input.pulse,
    input.pulseComplete ?? true,
    input.lastCompletePulse ?? null,
    input.branch,
  );
  if (reading.kind !== 'listed') return refusal(reading.kind);
  const found = branchFromPulse(reading.pulse, input.branch);
  if (!found) return refusal('unknown-branch');
  if (!found.worktree) {
    return {
      kind: 'refused',
      status: 404,
      reason: 'no-worktree',
      detail: 'this machine holds no worktree for that branch',
    };
  }
  const outcome = await continueOnDesk({
    opts: input.opts,
    readCfg: input.readCfg,
    caller: input.caller,
    branch: input.branch,
    worktree: found.worktree,
    main: input.pulse?.main ?? '',
    previousPid: found.pid,
    answer: input.answer,
    expectedAskedAt: input.questionKey,
    author: input.author,
    monitors: input.monitors,
  });
  return appendDeskActLine(input.runLog ?? runLogFile({ cwd: input.opts.repoRoot }), 'continue', input.branch, outcome);
};
