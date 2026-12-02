/** The width one character of a branch or plan name takes on the Delivery tab, in rem: 13 px monospace, rounded up. */
export const NAME_CHAR_REM = 0.5;

/**
 * The number of name characters a width holds.
 *
 * @param rem - the width, in rem.
 * @returns `rem / NAME_CHAR_REM`, rounded down.
 */
export const charsFor = (rem: number): number => Math.floor(rem / NAME_CHAR_REM);

/** The width the Fleet grid's Acting on column budgets for a branch or plan name, in rem. */
export const ACTING_ON_BUDGET_REM = 16;

/** The characters of a branch or plan name the Fleet row's Acting on cell shows: `charsFor(ACTING_ON_BUDGET_REM)`. */
export const ACTING_ON_CHARS = charsFor(ACTING_ON_BUDGET_REM);

/** The width the Work items Item column budgets for the branch chip, in rem. */
export const WORK_BRANCH_BUDGET_REM = 12;

/** The characters of a branch name the Work items chip shows: `charsFor(WORK_BRANCH_BUDGET_REM)`. */
export const WORK_BRANCH_CHARS = charsFor(WORK_BRANCH_BUDGET_REM);

const ELLIPSIS = '…';

/**
 * A name shortened in the middle to at most `max` characters, so that its end stays readable.
 *
 * A name of `max` characters or fewer is returned unchanged. A longer name keeps the prefix up to and including its
 * first `/` (`infra/`, `feature/`) where that prefix is no longer than the end it leaves, then `…`, then the end of
 * the name, for exactly `max` characters: `infra/base-without-probe` at 18 reads `infra/…thout-probe`. A name with no
 * slash, or whose prefix is too long, keeps its start and its end around the `…`, with the end the longer half.
 *
 * @param name - the branch or plan name.
 * @param max - the most characters the result may hold.
 * @returns the name, or its elided form of `max` characters; `''` where `max` is below 1.
 */
export const elideMiddle = (name: string, max: number): string => {
  if (name.length <= max) return name;
  if (max < 1) return '';
  const room = max - 1;
  const slash = name.indexOf('/');
  const prefix = slash < 0 ? '' : name.slice(0, slash + 1);
  const head = prefix !== '' && prefix.length <= room - prefix.length ? prefix : name.slice(0, Math.floor(room / 2));
  const tail = room - head.length;
  return `${head}${ELLIPSIS}${tail === 0 ? '' : name.slice(-tail)}`;
};
