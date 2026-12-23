/** One branch a start is held on. */
export interface HeldBranch {
  branch: string;
  state: 'waiting' | 'blocked';
  waits_on: string[];
}

/** What a reading says about starting a plan with no branch named. */
export type DispatchReading =
  | { kind: 'no-reading' }
  | { kind: 'branch'; branch: string }
  | { kind: 'held'; held: HeldBranch[] }
  | { kind: 'briefed'; branches: string[] }
  | { kind: 'no-branch' };

/** Why a start that names its branch refuses it. */
export type NamedBranchRefusal =
  | 'no-pulse-reading'
  | 'branch-not-in-plan'
  | 'branch-not-startable'
  | 'branch-foreign'
  | 'pulse-partial';

/** What a reading says about starting a plan, refusals of a named branch included. */
export type DispatchReadingFor =
  | DispatchReading
  | { kind: 'pulse-partial'; detail: string }
  | { kind: 'branch-refused'; reason: NamedBranchRefusal; branch: string; detail: string };

/**
 * The reading where no pulse is read: a branchless start reads `no-reading`, and a named branch is refused as `no-pulse-reading`, because no reading says the branch is startable.
 *
 * @param slug - the plan slug.
 * @param branch - the branch the caller names, or `undefined`.
 * @returns the reading.
 */
export const noPulseReading = (slug: string, branch?: string): DispatchReadingFor =>
  branch === undefined
    ? { kind: 'no-reading' }
    : { kind: 'branch-refused', reason: 'no-pulse-reading', branch, detail: `no pulse reading of plan ${slug} says ${branch} is startable` };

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
