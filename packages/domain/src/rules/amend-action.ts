import { amendTarget, type AmendPr, type AmendRefusal } from './amend-target.js';
import type { EditHold } from './edit-hold.js';
import { holdClock } from './release-hold-person.js';

/** What the board knows of one agent when it draws Amend. */
export interface AmendFacts {
  /** Whether the board runs under `PLOT_UNATTENDED=1`. */
  readonly unattended: boolean;
  /** Whether an amend request of this branch is in flight. */
  readonly busy: boolean;
  /**
   * The agent's worker state word. `elsewhere` reads as no desk on this
   * machine, `waiting` as an unanswered question, and `running` as a live loop
   * that works a turn.
   */
  readonly worker: string;
  /** The branch's pull request; `unanswerable` where the board read none. */
  readonly pr: AmendPr;
  /** Whether a fleetd fixer runs on the PR now. */
  readonly fixerInFlight: boolean;
}

/** Whether Amend acts, and why not. */
export interface AmendAction {
  readonly enabled: boolean;
  /** `null` where Amend acts; otherwise the missing criterion in words. */
  readonly reason: string | null;
}

/** The word the Amend control shows for each refusal of {@link amendTarget}; `fixer-in-flight` adds the PR number, which `amendTarget` always names for that refusal. */
const AMEND_WORDS: Record<AmendRefusal, string> = {
  unattended: 'board runs unattended',
  'no-pulse': 'no pulse read',
  'pulse-partial': 'pulse read in part',
  'unknown-branch': 'branch not in the pulse',
  'no-worktree': 'no desk on this machine',
  'no-pr': 'no PR',
  'pr-merged': 'PR merged',
  'pr-closed': 'PR closed',
  'pr-unanswerable': 'PR not read',
  'blocked-marker': 'question waiting — use Continue',
  'fixer-in-flight': 'fixer running',
  'loop-alive': 'worker running',
};

/**
 * Whether the Amend control of one agent acts. It never hides.
 *
 * Asks {@link amendTarget} with the board's facts as its readings, so the
 * control refuses in the controller's order: `board runs unattended`, then
 * `sending` while a request is in flight, then `no desk on this machine`,
 * `no PR`, `PR merged`, `PR closed`, `PR not read`, `question waiting — use
 * Continue`, `fixer running on #<pr>` and `worker running`. A person's edit
 * hold does not disable Amend, because `amendTarget` has no edit-hold arm.
 *
 * @param facts - the board's facts of the agent.
 * @returns `enabled` with `reason: null`, or disabled with the first reason that holds.
 */
export const amendAction = (facts: AmendFacts): AmendAction => {
  const caller = facts.unattended ? 'unattended' : 'person';
  if (caller === 'person' && facts.busy) return { enabled: false, reason: 'sending' };
  const answer = amendTarget({
    caller,
    lookup: 'listed',
    worktree: facts.worker === 'elsewhere' ? '' : 'desk',
    desk: {
      pr: facts.pr,
      blockedMarker: facts.worker === 'waiting',
      fixerInFlight: facts.fixerInFlight,
      loop: facts.worker === 'running' ? { kind: 'alive', pid: '', source: 'board' } : { kind: 'none' },
      loopWaitsFree: false,
    },
  });
  if (answer.kind === 'refused') {
    const word = AMEND_WORDS[answer.reason];
    return { enabled: false, reason: answer.reason === 'fixer-in-flight' ? `${word} on #${String(answer.pr)}` : word };
  }
  return { enabled: true, reason: null };
};

/** The Hold for edit or Lift edit hold control of one agent. */
export interface EditHoldControl {
  readonly control: 'hold' | 'lift';
  readonly label: 'Hold for edit' | 'Lift edit hold';
  readonly enabled: boolean;
  /** `null` where the control acts; otherwise `board runs unattended` or `sending`. */
  readonly reason: 'board runs unattended' | 'sending' | null;
}

/**
 * The edit hold of one branch among the holds the board payload carries.
 *
 * @param holds - the payload's holds; absent where the payload carries none.
 * @param branch - the branch.
 * @returns the hold, or `null` where none was read. `null` never means the branch is not held.
 */
export const editHoldViewOf = (holds: readonly EditHold[] | undefined, branch: string): EditHold | null =>
  holds?.find((h) => h.holds && h.branch === branch) ?? null;

/**
 * The Hold for edit or Lift edit hold control of one agent. It never hides.
 *
 * A branch that a person hold, an amendment record or an unreadable file holds
 * offers Lift edit hold; any other branch offers Hold for edit. Either control
 * is disabled with `board runs unattended` on an unattended board, then with
 * `sending` while a request is in flight.
 *
 * @param hold - the branch's hold from {@link editHoldViewOf}; `null` where none was read.
 * @param unattended - whether the board runs under `PLOT_UNATTENDED=1`.
 * @param busy - whether a hold or lift request of this branch is in flight.
 * @returns the control.
 */
export const editHoldAction = (hold: EditHold | null, unattended: boolean, busy = false): EditHoldControl => {
  const lift = hold !== null && hold.holds;
  const reason = unattended ? 'board runs unattended' : busy ? 'sending' : null;
  return lift
    ? { control: 'lift', label: 'Lift edit hold', enabled: reason === null, reason }
    : { control: 'hold', label: 'Hold for edit', enabled: reason === null, reason };
};

/**
 * The hold line of one held branch.
 *
 * @param hold - the branch's hold from {@link editHoldViewOf}; `null` where none was read.
 * @returns `held by <by> since <HH:MM UTC> · <reason>` for a person's hold,
 *   `held by an amendment of #<pr> by <by> since <HH:MM UTC>` for an amendment
 *   record (the time left out where `since` does not parse, the reason where it
 *   is empty), the unreadable-file line for `edit-hold-unreadable`, and `null`
 *   where nothing holds.
 */
export const editHoldLine = (hold: EditHold | null): string | null => {
  if (hold === null || !hold.holds) return null;
  if (hold.word === 'edit-hold-unreadable') return `held: the edit-hold file of ${hold.branch} does not read · Lift edit hold ends the hold`;
  const at = Date.parse(hold.since);
  const when = Number.isNaN(at) ? '' : ` since ${holdClock(at)}`;
  if (hold.word === 'amending') return `held by an amendment of #${hold.pr} by ${hold.by}${when}`;
  return `held by ${hold.by}${when}${hold.reason === '' ? '' : ` · ${hold.reason}`}`;
};
