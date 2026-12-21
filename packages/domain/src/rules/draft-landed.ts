import { planSlugOf } from './plan-pr.ts';

/** The finding kind of a Draft plan on the default branch with a merged slice. */
export const DRAFT_LANDED = 'draft-landed';

/** One slice branch of the plan and whether a PR under it merged. */
export interface DraftLandedSlice {
  /** The slice's branch name. */
  readonly branch: string;
  /** `true` where the host answers merged, `false` where it answers not merged, `'unknown'` where it could not answer. */
  readonly merged: boolean | 'unknown';
}

/** The readings {@link draftLanded} judges for one plan file. */
export interface DraftLandedReading {
  /** The plan file, relative to the repository root. */
  readonly file: string;
  /** The plan's phase, in any letter case. */
  readonly phase: string;
  /** Whether the default branch holds the plan file, or `'unknown'` where it could not be read. */
  readonly onDefaultBranch: boolean | 'unknown';
  /** The slice branches the plan names, deferred ones left out. */
  readonly slices: readonly DraftLandedSlice[];
}

/** The answer of {@link draftLanded}. */
export type DraftLandedAnswer =
  | { readonly kind: 'clean' }
  | { readonly kind: 'unknown'; readonly file: string; readonly reason: 'default-branch-unread' | 'merge-unread' }
  | {
      readonly kind: typeof DRAFT_LANDED;
      readonly file: string;
      readonly slug: string;
      /** The slice branches whose PR merged. */
      readonly merged: readonly string[];
      /** The slice branches whose PR did not merge or could not be read. */
      readonly pending: readonly string[];
      /** The commands that repair the drift. */
      readonly fix: string;
    };

/**
 * Whether a Draft plan already sits on the default branch with a merged slice.
 *
 * A plan that is not Draft, a plan file the default branch does not hold, and
 * a plan with no merged slice are clean. The fix names `/plot-approve <slug>`,
 * and adds `/plot-deliver <slug>` where every slice merged.
 *
 * @param reading - the plan file, its phase, whether the default branch holds
 *   it, and each slice branch's merge answer.
 * @returns `clean`; `unknown` with `default-branch-unread` or `merge-unread`
 *   where a reading the answer depends on could not be taken; or
 *   `draft-landed` with the merged and pending slices and the fix.
 */
export const draftLanded = (reading: DraftLandedReading): DraftLandedAnswer => {
  if (reading.phase.toLowerCase() !== 'draft') return { kind: 'clean' };
  if (reading.onDefaultBranch === 'unknown') return { kind: 'unknown', file: reading.file, reason: 'default-branch-unread' };
  if (!reading.onDefaultBranch) return { kind: 'clean' };
  const merged = reading.slices.filter((s) => s.merged === true).map((s) => s.branch);
  const pending = reading.slices.filter((s) => s.merged !== true).map((s) => s.branch);
  if (merged.length === 0) {
    return reading.slices.some((s) => s.merged === 'unknown')
      ? { kind: 'unknown', file: reading.file, reason: 'merge-unread' }
      : { kind: 'clean' };
  }
  const slug = planSlugOf(reading.file);
  const fix = pending.length === 0 ? `/plot-approve ${slug}, then /plot-deliver ${slug}` : `/plot-approve ${slug}`;
  return { kind: DRAFT_LANDED, file: reading.file, slug, merged, pending, fix };
};
