import type { GitIdentity } from '../../ports/git-identity.ts';
import { asText, runScript } from '../run-script.ts';

/**
 * Reads the git identity through `git config`.
 *
 * `git config` exits 1 for an unset key, which is the `failed` answer.
 *
 * @param repoRoot - the directory the `git` process starts in.
 * @returns a `GitIdentity` backed by `git config --get`.
 */
export const gitIdentityGit = (repoRoot: string): GitIdentity => ({
  userEmail: (path) => runScript('git', ['-C', path, 'config', '--get', 'user.email'], asText, { cwd: repoRoot }),
});
