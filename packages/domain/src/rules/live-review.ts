import type { RoleRun } from './agent-roles.js';
import type { PrReading } from './delivery-placement.js';

/** Whether two commit names, either of which may be abbreviated, name the same commit. Empty names match nothing. */
const sameHead = (a: string, b: string): boolean =>
  a !== '' && b !== '' && (a.length <= b.length ? b.startsWith(a) : a.startsWith(b));

/**
 * The review word the board shows for one open PR, with live reviewer runs applied.
 *
 * Answers `pending` where the index reads `none` or `pending` and a live
 * reviewer run (no `stopped` fact) names this PR and the PR's current head.
 * Heads compare by prefix, because either side can be abbreviated. A run with
 * no `head`, an empty head, or an unknown PR head matches nothing. Every other
 * case answers the index's word unchanged: a finished verdict (`passed`,
 * `high`) is never overridden, and `unread` stays `unread`.
 *
 * The answer is a view word only; no decision reads it.
 *
 * @param index - the review word the PR index gives for the PR.
 * @param runs - the role runs the server read; runs of other roles and other PRs are ignored.
 * @param headSha - the PR's current head commit, or `undefined` where nobody read it.
 * @param pr - the PR number.
 * @returns the review word to show. Never throws.
 */
export const liveReviewOf = (
  index: PrReading['review'],
  runs: readonly RoleRun[],
  headSha: string | undefined,
  pr: number,
): PrReading['review'] => {
  if (index !== 'none' && index !== 'pending') return index;
  if (headSha === undefined) return index;
  const live = runs.some((run) =>
    run.role === 'reviewer' && run.stopped === undefined && run.pr === pr && run.head !== undefined && sameHead(run.head, headSha));
  return live ? 'pending' : index;
};
