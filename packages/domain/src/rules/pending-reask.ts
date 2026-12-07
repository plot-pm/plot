/** How many consecutive no-progress re-asks a pending PR gets before its re-ask slows to `PR_PENDING_REASK_SLOW_MS`. */
export const PR_PENDING_REASK_LIMIT = 5;

/** The shortest gap between re-asks once every pending PR has spent `PR_PENDING_REASK_LIMIT`, in ms. */
export const PR_PENDING_REASK_SLOW_MS = 300_000;

/**
 * Selects the pending PR numbers that the next open-PR re-ask folds.
 *
 * A number is due where its streak is under `PR_PENDING_REASK_LIMIT`, or where
 * at least `PR_PENDING_REASK_SLOW_MS` has passed since its last re-ask. One
 * listing answers every open PR, so where one number is due the rule answers
 * all of them, and the caller stamps all of them with one time.
 *
 * @param pending - the pending, failing or `none` open PR numbers to consider.
 * @param streak - the consecutive no-progress re-asks per number; a missing number counts 0.
 * @param lastReaskAt - the epoch ms of the last re-ask per number; a missing number counts 0.
 * @param now - the epoch ms of the current pass.
 * @returns every number of `pending` where at least one is due, else the empty list.
 *   It does not fail.
 */
export const pendingReaskNumbers = (
  pending: readonly number[],
  streak: ReadonlyMap<number, number>,
  lastReaskAt: ReadonlyMap<number, number>,
  now: number,
): number[] => (
  pending.some((n) => (
    (streak.get(n) ?? 0) < PR_PENDING_REASK_LIMIT
    || now - (lastReaskAt.get(n) ?? 0) >= PR_PENDING_REASK_SLOW_MS
  ))
    ? [...pending]
    : []
);
