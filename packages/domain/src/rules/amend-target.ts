import type { Caller } from '../workflows/decision.ts';
import type { DeskLoop } from './desk-loop-alive.ts';

/** A slice's pull request, as the amend controller reads it from the host. */
export type AmendPr =
  /** The PR is open; `head` is the head SHA the host named. */
  | { readonly kind: 'open'; readonly number: number; readonly head: string }
  /** The host reports the PR merged. */
  | { readonly kind: 'merged'; readonly number: number }
  /** The host reports the PR closed and not merged. */
  | { readonly kind: 'closed'; readonly number: number }
  /** The host was asked and holds no PR for the branch. */
  | { readonly kind: 'none' }
  /** The host could not say, or named an open PR without its head. */
  | { readonly kind: 'unanswerable' };

/** What the amend controller reads on the desk, once the branch has a desk on this machine. */
export interface AmendDesk {
  /** The branch's pull request. */
  readonly pr: AmendPr;
  /** Whether an unanswered `PLOT-BLOCKED*` marker sits at the desk's root. */
  readonly blockedMarker: boolean;
  /**
   * Whether `.plot/state/fixer-attempts/<pr>.json` carries an `inFlight` mark,
   * as `fixerInFlight` reads it: an unreadable record or a failed read is `true`.
   * Read only for an open PR; `false` otherwise.
   */
  readonly fixerInFlight: boolean;
  /** Whether a loop holds the desk, and which pid. */
  readonly loop: DeskLoop;
  /** Whether the desk's free-wait record names the same pid `loop` names. */
  readonly loopWaitsFree: boolean;
}

/** Where the pulse lookup put the branch: listed, or the lookup's refusal. */
export type AmendLookup = 'listed' | 'no-pulse' | 'pulse-partial' | 'unknown-branch';

/** What {@link amendTarget} decides on. */
export interface AmendReadings {
  /** Who asks; an unattended caller amends nothing. */
  readonly caller: Caller;
  /** The pulse lookup's answer for the branch. */
  readonly lookup: AmendLookup;
  /** The desk the pulse names for the branch on this machine; `''` where it names none. */
  readonly worktree: string;
  /** The desk's readings; `null` where they have not been read. */
  readonly desk: AmendDesk | null;
}

/** Why an amendment was refused, in the order {@link amendTarget} asks. */
export type AmendRefusal =
  | 'unattended'
  | 'no-pulse'
  | 'pulse-partial'
  | 'unknown-branch'
  | 'no-worktree'
  | 'no-pr'
  | 'pr-merged'
  | 'pr-closed'
  | 'pr-unanswerable'
  | 'blocked-marker'
  | 'fixer-in-flight'
  | 'loop-alive';

/** What {@link amendTarget} answers. */
export type AmendTarget =
  /** Amend: start one run on the desk for the open PR `pr` at `head`; stop `stop.pid` first where present. */
  | { readonly kind: 'amend'; readonly pr: number; readonly head: string; readonly stop?: { readonly pid: string } }
  /** Read the desk and ask again: every refusal that needs no desk reading has passed. */
  | { readonly kind: 'read-desk' }
  /** Refused, naming why. */
  | { readonly kind: 'refused'; readonly reason: AmendRefusal; readonly pr?: number };

/**
 * Whether a person's instruction may start a new run on a slice whose PR is open.
 *
 * Asks in this order and answers the first that holds: `unattended`; the pulse
 * lookup's `no-pulse`, `pulse-partial` and `unknown-branch`; `no-worktree`;
 * then, with `desk` read, `no-pr`, `pr-merged`, `pr-closed`, `pr-unanswerable`,
 * `blocked-marker`, `fixer-in-flight` and `loop-alive`. A live loop that waits
 * free does not refuse; the answer carries its pid as `stop`. A `null` desk past
 * `no-worktree` answers `read-desk`, so a caller asks the refusals that need no
 * read before it reads anything.
 *
 * There is no edit-hold arm: a person's hold or an earlier amendment record
 * never refuses an amendment.
 *
 * @param readings - the caller, the pulse lookup, the desk and its readings.
 * @returns `amend` with the PR and its head, `read-desk`, or the refusal.
 */
export const amendTarget = (readings: AmendReadings): AmendTarget => {
  const no = (reason: AmendRefusal, pr?: number): AmendTarget =>
    pr === undefined ? { kind: 'refused', reason } : { kind: 'refused', reason, pr };
  if (readings.caller === 'unattended') return no('unattended');
  if (readings.lookup !== 'listed') return no(readings.lookup);
  if (readings.worktree === '') return no('no-worktree');
  const { desk } = readings;
  if (desk === null) return { kind: 'read-desk' };
  const { pr } = desk;
  if (pr.kind === 'none') return no('no-pr');
  if (pr.kind === 'merged') return no('pr-merged', pr.number);
  if (pr.kind === 'closed') return no('pr-closed', pr.number);
  if (pr.kind === 'unanswerable') return no('pr-unanswerable');
  if (desk.blockedMarker) return no('blocked-marker', pr.number);
  if (desk.fixerInFlight) return no('fixer-in-flight', pr.number);
  if (desk.loop.kind === 'alive' && !desk.loopWaitsFree) return no('loop-alive', pr.number);
  const stop = desk.loop.kind === 'alive' ? { stop: { pid: desk.loop.pid } } : {};
  return { kind: 'amend', pr: pr.number, head: pr.head, ...stop };
};

/**
 * The instruction an amendment run reads: three facts about its situation, then
 * the person's text.
 *
 * @param branch - the slice's branch.
 * @param pr - the number of the branch's open PR.
 * @param instruction - the person's text.
 * @param heldFiles - the desk's uncommitted paths, as `Trees.dirtyPaths` lists them; `null` where they could not be listed.
 * @returns the composed text.
 */
export const amendInstruction = (
  branch: string,
  pr: number,
  instruction: string,
  heldFiles: readonly string[] | null,
): string => {
  const files =
    heldFiles === null
      ? ['The uncommitted files on this desk could not be listed. Run `git status` and treat every uncommitted change as a person\'s edit: keep it and build on it, and never reset, stash or discard it.']
      : heldFiles.length === 0
        ? ['The desk holds no uncommitted files.']
        : [
            'These uncommitted files are a person\'s edits. Keep them and build on them, and never reset, stash or discard them:',
            '',
            ...heldFiles.map((file) => `- \`${file}\``),
          ];
  return [
    `Pull request #${pr} for \`${branch}\` is open. Push your commits to \`${branch}\`; the open pull request takes the new head. Never open a second pull request.`,
    '',
    ...files,
    '',
    'The instruction below supersedes the plan and the brief wherever they disagree.',
    '',
    '### The instruction',
    '',
    instruction.trim(),
  ].join('\n');
};
