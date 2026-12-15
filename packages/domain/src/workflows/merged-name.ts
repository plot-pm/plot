import type { PrIndexRow } from '../entities/pr-index.ts';
import type { PortResult } from '../port-result.ts';
import type { MergedAnswer } from '../ports/host.ts';
import { indexMergedPr } from '../rules/known-pr.ts';
import { type MergedNameVerdict, mergedNameVerdict } from '../rules/merged-name.ts';

/**
 * Asks whether a slice claim may take a branch name.
 *
 * Reads the PR index first: a branch the index settles as merged refuses with
 * no host call. Any other branch costs exactly one `prMerged` call. A failed
 * or unaskable call counts as `unknown`.
 *
 * @param branch - the branch name the claim would take.
 * @param rows - the PR index's rows; empty where there is no index.
 * @param prMerged - the host's `prMerged`.
 * @returns what {@link mergedNameVerdict} decides.
 */
export const askMergedName = async (
  branch: string,
  rows: readonly PrIndexRow[],
  prMerged: (branch: string) => Promise<PortResult<MergedAnswer>>,
): Promise<MergedNameVerdict> => {
  const indexPr = indexMergedPr(rows, branch);
  if (indexPr !== null) return mergedNameVerdict(branch, indexPr, null);
  const asked = await Promise.resolve()
    .then(() => prMerged(branch))
    .catch(() => null);
  return mergedNameVerdict(branch, null, asked !== null && asked.ok ? asked.value : 'unknown');
};
