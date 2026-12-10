/** How long a desk-reset refusal holds its slice before fleetd retries it once, in milliseconds: 10 minutes. */
export const REFUSED_RETRY_MS = 10 * 60 * 1000;

/** The opening every desk-reset refusal reason carries, as `agentLoop` writes it. */
export const DESK_RESET_REFUSAL = 'the desk reset at take-up was refused';

/**
 * What git says where another worktree holds the branch: `already checked out`
 * in older git, `already used by worktree` in newer git.
 */
const HELD_BRANCH_CAUSES = ['already checked out', 'already used by worktree'] as const;

/** Whether fleetd releases a refused slice now (`due`), later (`waiting`) or never (`spent`). */
export type RefusedRetry = 'due' | 'waiting' | 'spent';

/**
 * Whether fleetd retries a refused slice by releasing its hold once.
 *
 * Only a reason that starts {@link DESK_RESET_REFUSAL} is ever retried. A
 * reason naming a branch another worktree holds — it contains
 * `already checked out` or `already used by worktree` — answers `spent` at
 * once, because a retry meets the same worktree. Every other desk-reset
 * refusal answers `waiting` until {@link REFUSED_RETRY_MS} has passed since
 * `at`, then `due`, while no retry was recorded for the branch.
 *
 * @param at - when the refusal was recorded, ISO 8601; an unparseable or
 *   empty time answers `spent`.
 * @param reason - the refusal's reason text.
 * @param retries - how many retries the branch's mark records.
 * @param now - the current time, epoch milliseconds.
 * @returns `due`, `waiting` or `spent`.
 */
export const refusedRetryDue = (at: string, reason: string, retries: number, now: number): RefusedRetry => {
  if (!reason.startsWith(DESK_RESET_REFUSAL)) return 'spent';
  if (retries > 0) return 'spent';
  if (HELD_BRANCH_CAUSES.some((cause) => reason.includes(cause))) return 'spent';
  const since = Date.parse(at);
  if (Number.isNaN(since)) return 'spent';
  return now - since >= REFUSED_RETRY_MS ? 'due' : 'waiting';
};

/**
 * The command that ends a refused slice's hold and starts the slice again.
 *
 * @param slug - the plan slug.
 * @param branch - the refused branch.
 * @returns `node skills/plot/scripts/board/plot-dispatch-command.mjs <slug> --branch <branch>`.
 */
export const dispatchCommandHint = (slug: string, branch: string): string =>
  `node skills/plot/scripts/board/plot-dispatch-command.mjs ${slug} --branch ${branch}`;
