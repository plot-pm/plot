import { isAnswered } from '@plot-pm/domain';
import { refsGit, shellContext } from '@plot-pm/domain/adapters';
import { briefPath } from '@plot-pm/domain/rules/brief-path';

/** The ref a brief is read on. */
const BRIEF_REF = 'origin/main';

/**
 * The branches of `candidates` read to have no brief on `origin/main`, and
 * the branches whose read failed: an unread ref is not an absent brief.
 *
 * Presence is asked without reading the content, synchronously, one
 * `git cat-file -e` per branch.
 *
 * @param repoRoot - the repository root where git is run.
 * @param candidates - the branches to check.
 * @returns the branches read as absent, and the branches whose read failed.
 */
export const readAbsentBriefs = (
  repoRoot: string,
  candidates: readonly string[],
): { absent: Set<string>; unread: Set<string> } => {
  const absent = new Set<string>();
  const unread = new Set<string>();
  let refs: ReturnType<typeof refsGit>;
  try {
    refs = refsGit(shellContext(repoRoot));
  } catch {
    for (const branch of candidates) unread.add(branch);
    return { absent, unread };
  }
  for (const branch of candidates) {
    try {
      const read = refs.fileExistsSync(BRIEF_REF, briefPath(branch));
      if (!isAnswered(read)) unread.add(branch);
      else if (!read.value) absent.add(branch);
    } catch {
      unread.add(branch);
    }
  }
  return { absent, unread };
};
