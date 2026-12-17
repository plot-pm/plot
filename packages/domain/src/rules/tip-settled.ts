/** Whether two commit names agree, one a prefix of the other: Bitbucket answers a 12-character hash. */
const sameCommit = (a: string, b: string): boolean => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return /^[0-9a-f]{7,}$/.test(x) && /^[0-9a-f]{7,}$/.test(y) && (x.startsWith(y) || y.startsWith(x));
};

/**
 * Whether the PR index settles one branch as merged.
 *
 * A branch with no remote ref is settled by any settled merged row. A branch
 * whose remote ref exists is settled only where a merged row's `headSha` names
 * the ref's tip, so a recreated branch name inherits no earlier merge; a row
 * with no `headSha` settles no branch that has a ref. A slice claim refuses a
 * name that already has a merged PR (`branch-merged-before`), so a merged name
 * is never claimed again. A name two plans' slices already share holds as
 * `branch-name-reused` (`reusedSliceBranches`), and the plan walk reads
 * it `unknown` whatever this answers. A head the index does not settle answers false,
 * which means *ask the host* and never *not merged*.
 *
 * @param tips - the branch's entry from `indexSettledMergedTips`, or undefined.
 * @param refTip - the branch's remote ref tip, or null where it has no ref.
 * @returns true where the index answers `MERGED` for the branch.
 */
export const indexSettlesBranch = (tips: readonly string[] | undefined, refTip: string | null): boolean => {
  if (tips === undefined) return false;
  if (refTip === null) return true;
  return tips.some((sha) => sameCommit(sha, refTip));
};

