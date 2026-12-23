import { answered, failed } from '../../port-result.ts';
import type { GitIdentity } from '../../ports/git-identity.ts';

/** What a {@link gitIdentityFixture} answers. */
export interface GitIdentityFixture {
  /**
   * The `user.email` each checkout reports, keyed by path. A path absent from
   * the table has none configured, which `userEmail` answers as `failed`.
   */
  emails?: Readonly<Record<string, string>>;
}

/**
 * Answers git identity questions from a table.
 *
 * @param fixture - the emails by checkout path.
 * @returns a `GitIdentity` that starts no process.
 */
export const gitIdentityFixture = (fixture: GitIdentityFixture = {}): GitIdentity => ({
  userEmail: async (path) => {
    const email = fixture.emails?.[path];
    return email === undefined ? failed<string>() : answered(email);
  },
});
