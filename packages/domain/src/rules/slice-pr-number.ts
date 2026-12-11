import { REFERENCE } from './cross-repo-reference.js';
import { unquoted } from './slice-foreign-repo.js';

/**
 * The number of the PR of this repository that a slice line names.
 *
 * Reads `→ #N` and `PR: #N` outside the line's HTML comments and code spans; a
 * quoted reference is not one. A reference that names a repository,
 * `→ owner/repo#N`, is not read.
 *
 * @param line - one claim line of a plan, verbatim.
 * @returns the number of the first such reference, or `null` where the line names none.
 */
export const slicePrNumber = (line: string): number | null => {
  const own = [...unquoted(line).matchAll(REFERENCE)].find((m) => m[1] === undefined);
  return own === undefined ? null : Number(own[2]);
};
