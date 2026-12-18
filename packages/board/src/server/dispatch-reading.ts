import type { DispatchReading, DispatchReadingFor } from '@plot-pm/domain/rules/auto-dispatch';

/** A branch name a request body may carry. Rejected rather than sanitized. */
export const BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;

/**
 * The optional `branch` of a request body.
 *
 * @param body - the parsed request body.
 * @returns `{}` where the body names no branch, `{ branch }` for a valid name, or `null` for any other value.
 */
export const bodyBranch = (body: unknown): { branch?: string } | null => {
  const branch = (body as { branch?: unknown } | null)?.branch;
  if (branch === undefined) return {};
  return typeof branch === 'string' && BRANCH_RE.test(branch) ? { branch } : null;
};

/**
 * The branch an implement run briefs for a reading, or `null` for a branchless run.
 *
 * @param reading - the reading.
 * @returns the branch of a `branch` reading, else `null`.
 */
export const briefBranchOf = (reading: DispatchReadingFor): string | null =>
  reading.kind === 'branch' ? reading.branch : null;

/**
 * The refusal detail for a `held` reading: each held branch and what it waits on.
 *
 * @param reading - a `held` reading.
 * @returns one sentence per held branch, joined by `; `.
 */
export const nothingStartableDetail = (reading: Extract<DispatchReading, { kind: 'held' }>): string => {
  const parts = reading.held.map((h) => {
    const names = h.waits_on;
    const prerequisite =
      names.length === 0
        ? 'an unnamed prerequisite'
        : names.length === 1
          ? (names[0] as string)
          : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    const missing = names.length > 1 ? 'one of which has no pull request' : 'which has no pull request';
    return `${h.branch} ${h.state === 'blocked' ? `waits for ${prerequisite}, ${missing}` : `waits for ${prerequisite}`}`;
  });
  return `nothing to start: ${parts.join('; ')}`;
};
