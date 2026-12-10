/**
 * Where an implement run returns the shared main checkout when it ends.
 */

/** What {@link checkoutRestore} reads. */
export interface CheckoutRestoreInput {
  /** The branch the checkout was on when the run started; `''` for a detached HEAD. */
  readonly startedOn: string;
  /** Whether another implement or brief run held the same checkout when this run started. */
  readonly overlappedAtStart: boolean;
  /** The branch the checkout is on when the run ends; `''` for a detached HEAD or an unread branch. */
  readonly endedOn: string;
  /** The repository's default branch; `''` where it could not be read. */
  readonly defaultBranch: string;
  /** Whether another implement or brief run holds the same checkout when this run ends. */
  readonly siblingLive: boolean;
}

/** Why {@link checkoutRestore} leaves the checkout where it is. */
export type CheckoutKeepReason = 'another-run' | 'detached' | 'unchanged';

/** The answer of {@link checkoutRestore}. */
export type CheckoutRestore = { readonly kind: 'restore'; readonly to: string } | { readonly kind: 'keep'; readonly reason: CheckoutKeepReason };

/**
 * Decides whether an ending implement run checks the main checkout out, and to which branch.
 *
 * The checks run in this order:
 * 1. A live sibling run keeps the checkout (`another-run`).
 * 2. The target is `defaultBranch` where the run started while a sibling was live, else `startedOn`.
 * 3. An empty target keeps the checkout (`detached`).
 * 4. A checkout already on the target keeps (`unchanged`).
 * 5. Any other checkout restores to the target.
 *
 * @param input - the run's readings of the checkout at start and at end.
 * @returns `restore` with the branch to check out, or `keep` with the reason.
 */
export const checkoutRestore = (input: CheckoutRestoreInput): CheckoutRestore => {
  if (input.siblingLive) return { kind: 'keep', reason: 'another-run' };
  const target = input.overlappedAtStart ? input.defaultBranch : input.startedOn;
  if (target === '') return { kind: 'keep', reason: 'detached' };
  if (input.endedOn === target) return { kind: 'keep', reason: 'unchanged' };
  return { kind: 'restore', to: target };
};
