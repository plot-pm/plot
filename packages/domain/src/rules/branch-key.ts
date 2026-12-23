/**
 * The key a per-branch file is named by: the full branch name with every `/`
 * replaced by `--`. `feature/x` and `bug/x` give two keys.
 *
 * @param branch - the branch name, with its prefix.
 * @returns the key, safe as one path segment.
 */
export const branchKey = (branch: string): string => branch.replaceAll('/', '--');
