/** The branch prefix Changesets writes its release PR from. */
export const RELEASE_BRANCH_PREFIX = 'changeset-release/';

/**
 * Every regex metacharacter, escaped so a string matches as literal text.
 *
 * @param text - the text to match literally.
 * @returns the text with each metacharacter escaped.
 */
const literal = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/**
 * The whole-line pattern for one form, capturing the PR number, with the
 * branch held to a `changeset-release/` branch.
 *
 * @param form - one subject template carrying `<branch>` and `<number>`.
 * @returns the pattern, anchored to both ends of the line.
 */
const releasePatternOf = (form: string): RegExp =>
  new RegExp(
    `^${literal(form)
      .split('<branch>')
      .join(`${literal(RELEASE_BRANCH_PREFIX)}\\S+`)
      .split('<number>')
      .join('(\\d+)')
      .split('<owner>')
      .join('[^/\\s]+')}$`,
  );

/**
 * The release PR a merge commit's subject names.
 *
 * A release tag resolves to the release PR's merge commit, and a host's merge
 * subject names the PR's number and its head branch. A subject names the
 * release PR only where it is the whole of one form and the branch starts
 * `changeset-release/`.
 *
 * @param subject - the merge commit's subject line.
 * @param forms - the subject templates to match, each carrying `<branch>` and
 *   `<number>`, and optionally `<owner>`; a form missing either is skipped.
 * @returns the PR number, or `null` where no form matches, including a squash
 *   or rebase merge whose subject names no branch.
 */
export const releasePrOfSubject = (subject: string, forms: readonly string[]): number | null => {
  for (const form of forms) {
    if (!form.includes('<branch>') || !form.includes('<number>')) continue;
    const hit = releasePatternOf(form).exec(subject);
    const pr = hit === null ? Number.NaN : Number(hit[1]);
    if (Number.isSafeInteger(pr) && pr > 0) return pr;
  }
  return null;
};
