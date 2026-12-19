import type { Containment } from '../ports/refs.ts';

/** One entry of a tree listing, as `Refs.listBlobs` answers it. */
export interface BranchPlanBlob {
  readonly path: string;
  readonly sha: string;
  readonly mode: string;
}

/** One prefixed branch, its containment in the default branch, and its plan directory's listing. */
export interface BranchPlanTree {
  readonly branch: string;
  /** Whether the default branch contains the branch's tip. */
  readonly merged: Containment;
  /** The branch's plan-directory listing; `null` where it was not listed, which only a merged branch may be. */
  readonly blobs: readonly BranchPlanBlob[] | null;
}

/** One plan file a branch carries and the default branch does not. */
export interface BranchPlanRef {
  readonly branch: string;
  readonly path: string;
  readonly sha: string;
}

/**
 * Whether a listing entry is a plan file: a regular blob ending in `.md`, never
 * the symlink an index directory holds.
 *
 * @param blob - one listing entry.
 * @returns true for a plan file.
 */
export const isPlanBlob = (blob: BranchPlanBlob): boolean =>
  (blob.mode === '100644' || blob.mode === '100755') && blob.path.endsWith('.md');

/**
 * Selects the plan files on prefixed branches that the default branch does
 * not hold: the Draft plans.
 *
 * A branch the default branch contains is skipped. A path the default branch
 * (or the state ref) holds is skipped. A path two branches carry is taken from
 * the first branch in `branches` order.
 *
 * @param branches - the prefixed branches, in listing order.
 * @param onDefault - the plan paths the default branch holds.
 * @returns the selected files, in branch order and listing order.
 */
export const branchPlanSet = (
  branches: readonly BranchPlanTree[],
  onDefault: ReadonlySet<string>,
): BranchPlanRef[] => {
  const seen = new Set<string>();
  const picked: BranchPlanRef[] = [];
  for (const { branch, merged, blobs } of branches) {
    if (merged === 'yes' || blobs === null) continue;
    for (const blob of blobs) {
      if (!isPlanBlob(blob) || onDefault.has(blob.path) || seen.has(blob.path)) continue;
      seen.add(blob.path);
      picked.push({ branch, path: blob.path, sha: blob.sha });
    }
  }
  return picked;
};

/** One branch tip as a ref listing answers it. */
export interface ListedTip {
  readonly branch: string;
  readonly sha: string;
}

/** One prefixed branch the board's cards read, and the tip they read it at. */
export interface CardBranchTip {
  readonly branch: string;
  /** The commit the plan directory is read at. */
  readonly sha: string;
  /** Whether the tip is a local head that no remote ref holds: a plan read there is not pushed. */
  readonly local: boolean;
}

/**
 * The branches whose local tip differs from their remote tip: the pairs
 * {@link cardBranchTips} needs a containment answer for.
 *
 * @param remote - the remote-tracking tips under the prefixes.
 * @param local - the local heads under the same prefixes.
 * @returns one pair per branch listed on both sides at different commits,
 *   with the remote tip as `ancestor` and the local tip as `descendant`.
 */
export const divergedTips = (
  remote: readonly ListedTip[],
  local: readonly ListedTip[],
): { branch: string; ancestor: string; descendant: string }[] => {
  const remoteOf = new Map(remote.map((tip) => [tip.branch, tip.sha] as const));
  return local.flatMap((tip) => {
    const at = remoteOf.get(tip.branch);
    return at === undefined || at === tip.sha ? [] : [{ branch: tip.branch, ancestor: at, descendant: tip.sha }];
  });
};

/**
 * The tip each prefixed branch's card is read at, one entry per branch name.
 *
 * A branch listed only remotely is read at its remote tip. A branch listed
 * only locally is read at its local tip and marked `local`. A branch listed on
 * both sides at the same commit is read at the remote tip. A branch whose
 * local tip contains its remote tip (`aheadOf` answers `yes`) is read at the
 * local tip and marked `local`; any other answer, `unknown` included, reads
 * the remote tip.
 *
 * @param remote - the remote-tracking tips, in listing order.
 * @param local - the local heads, in listing order.
 * @param aheadOf - branch name → whether its local tip contains its remote
 *   tip, for the pairs {@link divergedTips} names.
 * @returns the remote branches in listing order, then the local-only ones.
 */
export const cardBranchTips = (
  remote: readonly ListedTip[],
  local: readonly ListedTip[],
  aheadOf: ReadonlyMap<string, Containment>,
): CardBranchTip[] => {
  const localOf = new Map(local.map((tip) => [tip.branch, tip.sha] as const));
  const remoteNames = new Set(remote.map((tip) => tip.branch));
  const shown: CardBranchTip[] = [];
  const seen = new Set<string>();
  for (const { branch, sha } of remote) {
    if (seen.has(branch)) continue;
    seen.add(branch);
    const mine = localOf.get(branch);
    const ahead = mine !== undefined && mine !== sha && aheadOf.get(branch) === 'yes';
    shown.push(ahead ? { branch, sha: mine, local: true } : { branch, sha, local: false });
  }
  for (const { branch, sha } of local) {
    if (remoteNames.has(branch) || seen.has(branch)) continue;
    seen.add(branch);
    shown.push({ branch, sha, local: true });
  }
  return shown;
};
