import { REFERENCE, unquoted } from './cross-repo-reference.js';

/**
 * The numbers of the PRs of this repository that a slice line names.
 *
 * Reads `→ #N` and `PR: #N` outside the line's HTML comments and code spans; a
 * quoted reference is not one. A reference that names a repository,
 * `→ owner/repo#N`, is not read. A line may name several PRs, as
 * `branchClaims` reads them: `→ #12 → #13`.
 *
 * @param line - one claim line of a plan, verbatim.
 * @returns every such number in line order, each once; empty where the line names none.
 */
export const slicePrNumber = (line: string): readonly number[] => [
  ...new Set(
    [...unquoted(line).matchAll(REFERENCE)].filter((m) => m[1] === undefined).map((m) => Number(m[2])),
  ),
];
