import { sameCommit } from './same-commit.ts';

/** A PR as the release row reads it: the commit its head named. */
export interface ReleaseRowCandidate {
  readonly headSha?: string | null;
}

/**
 * The PR a release branch's row shows.
 *
 * - the PR itself, where its `headSha` names the branch tip;
 * - `none`, where a PR and a tip are both known and name different commits, or no PR is known;
 * - `unread`, where the tip or the PR's head is unknown.
 *
 * The heads are compared with {@link sameCommit}, so a 12-character Bitbucket
 * head matches the full tip by prefix.
 *
 * @param tip - the release branch's tip sha, or null where it was not read.
 * @param pr - the PR the host lists for the branch name, or null.
 * @returns the paired PR, `none` or `unread`.
 */
export const releaseRowPr = <T extends ReleaseRowCandidate>(
  tip: string | null | undefined,
  pr: T | null | undefined,
): T | 'none' | 'unread' => {
  if (!pr) return 'none';
  if (!tip || !pr.headSha) return 'unread';
  return sameCommit(pr.headSha, tip) ? pr : 'none';
};
