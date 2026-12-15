/**
 * Whether a slice claim may take a branch name.
 *
 * A name whose pull request merged is never claimed again, so one name means
 * one pull request to every reader that settles a branch by name.
 *
 * @concept merged-name
 */

import type { MergedAnswer } from '../ports/host.ts';

/** What the host answered to `prMerged(branch)`; `null` where the host was not asked. */
export type MergedNameHostAnswer = MergedAnswer | null;

/** Why a slice claim refuses a branch name. */
export type MergedNameRefusal = 'branch-merged-before' | 'unaskable';

/** What {@link mergedNameVerdict} decided. */
export type MergedNameVerdict =
  | { readonly kind: 'free' }
  | {
      readonly kind: 'refused';
      readonly reason: MergedNameRefusal;
      /** The merged pull request's number; `null` where the host said merged and named no number. */
      readonly pr: number | null;
      readonly detail: string;
    };

/**
 * Decides whether a slice claim may take a branch name.
 *
 * A PR number from the PR index refuses `branch-merged-before` and the host
 * answer is not read. Otherwise the host's `merged` refuses
 * `branch-merged-before`, `not-merged` answers `free`, and `unknown` or an
 * unasked host refuses `unaskable`.
 *
 * @param branch - the branch name the claim would take.
 * @param indexPr - the number `indexMergedPr` answers for the branch, or null
 *   where the index does not settle it.
 * @param host - the host's answer to `prMerged(branch)`, or null where it was
 *   not asked.
 * @returns `free`, or a refusal naming the branch and, where known, the PR.
 */
export const mergedNameVerdict = (
  branch: string,
  indexPr: number | null,
  host: MergedNameHostAnswer,
): MergedNameVerdict => {
  if (indexPr !== null) {
    return {
      kind: 'refused',
      reason: 'branch-merged-before',
      pr: indexPr,
      detail: `${branch} already has a merged pull request (#${indexPr}); a new slice needs a new branch name`,
    };
  }
  if (host === 'merged') {
    return {
      kind: 'refused',
      reason: 'branch-merged-before',
      pr: null,
      detail: `${branch} already has a merged pull request; a new slice needs a new branch name`,
    };
  }
  if (host === 'not-merged') return { kind: 'free' };
  return {
    kind: 'refused',
    reason: 'unaskable',
    pr: null,
    detail: `the host could not say whether a pull request for ${branch} merged; the claim is asked again on the next pass`,
  };
};
