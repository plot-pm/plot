import type { RunLogLine } from '../ports/run-log.ts';
import type { SlicePrStep } from './slice-pr-next.ts';

/**
 * One fixer tick's result for one PR, as {@link whoseTurn} reads it: the step
 * the tick took and, where the step was `fixer` and a start was tried, what the
 * start answered. A fleet `FixerTickResult` satisfies it.
 */
export interface TurnTick {
  readonly step: SlicePrStep;
  readonly started?: { readonly started: true; readonly pid: number } | { readonly started: false; readonly why: string };
}

/**
 * Whose turn it is to move a slice PR.
 *
 * `fleet` — a later fleet tick can move the PR. `unread` — a reading the tick
 * needed was unread. `nobody` — no fleet actor will move the PR; `cause` names
 * the hold reason or the start refusal.
 */
export type WhoseTurn = { readonly turn: 'fleet' } | { readonly turn: 'unread' } | { readonly turn: 'nobody'; readonly cause: string };

/** The hold reasons whose budget is spent, so no later tick starts a fixer on the head. */
const SPENT_HOLDS: ReadonlySet<string> = new Set(['conflict-attempts-spent', 'ci-red-attempts-spent']);

/** The hold reasons where the reviewer routed the head away from the fleet, so no later tick starts a fixer on the head. */
const ROUTED_HOLDS: ReadonlySet<string> = new Set(['route-next-sprint']);

/**
 * The fixer start refusals that hold before an agent ran and that no later
 * tick on the same head clears.
 */
const STUCK_REFUSALS: ReadonlySet<string> = new Set([
  'fixer-start-failed',
  'role-files-failed',
  'role-command-refused',
  'findings-unread',
  'findings-empty',
  'worktree-leftover',
  'worktree-failed',
]);

const FLEET: WhoseTurn = { turn: 'fleet' };

/**
 * Whose turn it is to move a slice PR, from one fixer tick's result.
 *
 * Answers `nobody` for a `conflict-attempts-spent`, `ci-red-attempts-spent`
 * or `route-next-sprint` hold, and for a `fixer` step whose start was refused as `fixer-start-failed`,
 * `role-files-failed`, `role-command-refused`, `findings-unread`,
 * `findings-empty`, `worktree-leftover` or `worktree-failed`. Answers `unread`
 * for an `unread` hold. Every other result answers `fleet`, including the
 * refusals a later tick can clear (`lock-held`, `pr-not-open`, `head-moved`,
 * `not-conflicting`, `unaskable`, `fixer-busy`, `queue-unread`,
 * `no-free-agent`, `starved`) and the refusals with no settled answer
 * (`no-branch`, `no-head`, `append-failed`, `command-exited-unstarted`, a
 * `PortResult`'s `failed`, and any refusal added later).
 *
 * @param tick - the step and start outcome of one PR's fixer tick.
 * @returns the turn, with the cause where it is `nobody`.
 */
export const whoseTurn = (tick: TurnTick): WhoseTurn => {
  const { step, started } = tick;
  if (step.step === 'hold') {
    if (step.reason === 'unread') return { turn: 'unread' };
    return SPENT_HOLDS.has(step.reason) || ROUTED_HOLDS.has(step.reason) ? { turn: 'nobody', cause: step.reason } : FLEET;
  }
  if (step.step === 'fixer' && started !== undefined && !started.started && STUCK_REFUSALS.has(started.why)) {
    return { turn: 'nobody', cause: started.why };
  }
  return FLEET;
};

/**
 * The key of one `nobody` episode.
 *
 * @param branch - the PR's head branch.
 * @param head - the PR's head SHA.
 * @param cause - the `nobody` cause.
 * @returns a key that differs for every distinct branch, head and cause.
 */
export const nobodyEpisodeKey = (branch: string, head: string, cause: string): string => `${branch}\t${head}\t${cause}`;

/**
 * The cause a `nobody` line's outcome names: the text after the outcome's first `: `.
 *
 * @param outcome - the line's outcome, as `encodeNotifyOutcome(status, [cause])` writes it.
 * @returns the cause, or `null` where the outcome holds no `: `.
 */
export const nobodyCauseOf = (outcome: string): string | null => {
  const at = outcome.indexOf(': ');
  return at < 0 ? null : outcome.slice(at + 2);
};

/**
 * The `nobody` episodes the run log already records.
 *
 * Reads each `nobody` line's branch, head, and the cause after the outcome's
 * first `: `, as `encodeNotifyOutcome(status, [cause])` writes it.
 *
 * @param lines - the run log's lines.
 * @returns the episode keys; a `nobody` line whose outcome holds no `: ` adds none.
 */
export const nobodyEpisodesOf = (lines: readonly RunLogLine[]): ReadonlySet<string> => {
  const keys = new Set<string>();
  for (const line of lines) {
    if (line.step !== 'nobody') continue;
    const cause = nobodyCauseOf(line.outcome);
    if (cause === null) continue;
    keys.add(nobodyEpisodeKey(line.branch, line.head, cause));
  }
  return keys;
};
