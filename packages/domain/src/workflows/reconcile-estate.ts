import {
  type ClaimRefReadings,
  type DirtyTreeReadings,
  type LocalBranchReadings,
  dirtyTreeOwner,
  firstBranchRefusal,
  firstClaimRefusal,
  isUnownedDirtyTree,
} from '../rules/sweepable.ts';
import { deskExit, deskState, type DeskReadings } from '../rules/desk-lifecycle.ts';
import type { Decision, Refusal } from './decision.ts';
import { type ReapCandidate, type ReapReadings } from './reap.ts';
import {
  type DriftFinding,
  type ReconcileDetail,
  type ReconcilePlanReadings,
  type ReconcileRefusal,
  type ReconcileScope,
  reconcile as reconcilePlans,
} from './reconcile.ts';

/** What `reconcile` reads about the estate. */
export interface ReconcileReadings extends ReconcilePlanReadings {
  /** Every local branch considered, with what was measured of each. */
  readonly branches: readonly LocalBranchReadings[];
  /** Every orphaned claim ref considered. */
  readonly claims: readonly ClaimRefReadings[];
  /** Every worktree considered, dirty or not. */
  readonly trees: readonly DirtyTreeReadings[];
  /**
   * The desks, as {@link reap} reads them.
   *
   * Passed through untouched so one condition set serves two blast radii:
   * `/plot-reap --yes` performs the writes this workflow discards.
   */
  readonly desks: ReapReadings;
}

/**
 * Reads one candidate's {@link DeskReadings}, for {@link deskState}.
 *
 * Every field not carried by {@link ReapCandidate} today is read absent rather
 * than guessed: `claimRef` defaults to `true` (a ref the shell did not check is
 * not thereby reported gone) and `markerRecordsWork` defaults to `true` so an
 * unmeasured marker still reads `refused-with-work` rather than the reapable
 * `refused-empty` — the same absent-is-not-false direction `rules/reapable.ts`
 * takes on its own field of the same name. `fileChangingCommits` falls back to
 * `0` only when the tree is otherwise clean; a dirty, unmeasured tree is read
 * as holding at least one, so the state is never read as cleaner than the
 * caller found it.
 *
 * `manifestKnown` DEFAULTS TO `true` RATHER THAN READING `evidence.manifest`
 * DIRECTLY — a discovery this slice's wiring surfaced rather than anticipated.
 * `plot-reconcile-scan.sh` §21 has always passed `manifest: ""` for every
 * desk, never populating it from the registry, so `evidence.manifest !== ''`
 * would read EVERY desk through this path as `unplaced` — not because none is
 * named, but because this caller never measured the question. `unplaced`'s
 * reading (`rules/desk-lifecycle.ts`'s `manifestKnown`, answering
 * `deskManifest`) stays real and tested in the domain; wiring §21 to actually
 * resolve a manifest per desk is unbuilt and out of this slice's scope.
 *
 * @param candidate - one desk, as {@link reap} reads it.
 * @returns the readings `deskState` needs.
 */
const deskReadingsOf = ({ tree, evidence }: ReapCandidate): DeskReadings => ({
  workerPid: evidence.workerAlive ? 'alive' : null,
  dirtyPath: tree.clean ? '' : 'unlanded',
  blockedMarker: evidence.blockedMarker,
  merge: evidence.hasMergedPr ? 'merged' : 'not-merged',
  fileChangingCommits: evidence.fileChangingCommits ?? (tree.clean ? 0 : 1),
  claimRef: evidence.claimRef ?? true,
  markerRecordsWork: evidence.markerRecordsWork ?? true,
  manifestKnown: true,
});

/**
 * What has drifted about the desks, through {@link deskState}.
 *
 * ASKS THE LIFECYCLE RULE DIRECTLY, rather than combining `reap()`'s kept
 * reasons with a locally-kept set of which ones need a person. That set —
 * `uncommitted-changes`, `blocked-marker`, `on-default-branch` — was this
 * workflow's own re-derivation of a question `rules/desk-lifecycle.ts` now
 * answers in one place, for the reaper and for this report alike.
 *
 * A DESK A LIVE WORKER SITS AT IS NOT REPORTED AT ALL — a finding an operator
 * cannot act on is noise. `working`'s exit is `re-read`, so it is skipped
 * rather than printed as drift. Every other state is reported: `finished` and
 * `orphaned` name their reap, `refused-empty` names the copy that precedes it,
 * and the three person-exits each carry the reason {@link deskExit} gives.
 *
 * AND A TREE NO RECOGNITION TEST PLACED IS REPORTED TOO, through
 * {@link unclassifiedFindings}. That population is the one `reap` skips before
 * judging anything, so it was silent: not reaped, not kept, not counted, not
 * named. Reporting it is what this workflow adds; classifying it is not.
 *
 * @param readings - the desks, as the reaper reads them.
 * @returns one finding per desk whose state is not `working`, or which could
 *   not be classified at all.
 */
const deskFindings = (readings: ReapReadings): DriftFinding[] => {
  const findings: DriftFinding[] = [];

  for (const candidate of readings.candidates) {
    if (!candidate.evidence.isDispatchTree) continue;
    const state = deskState(deskReadingsOf(candidate));
    if (state === 'working') continue;
    const exit = deskExit(state);

    // WHY A DESK IS FINISHED, and the two reasons are not the same sentence. A
    // desk that held a slice is finished because its PR merged; a DETACHED one
    // never held a slice and is finished because it carries nothing to land.
    const evidence =
      state === 'finished' && candidate.tree.detached
        ? 'the desk is finished — detached, carrying nothing to land, and nothing runs in it'
        : state === 'finished'
          ? 'the desk is finished — its PR merged and nothing runs in it'
          : exit.kind === 'person'
            ? `${state}: ${exit.reason}`
            : state;

    // ONE REPAIR PER EXIT KIND, and no two are the same command. `reap` is a
    // bare removal; `copy-then-reap` is `plot-reap.sh`, which copies the
    // marker's text to `.plot/state/refusals.tsv` before it removes anything.
    // `detach-then-reap` names no command: the detach `plot-dispatch.sh
    // --release` performs is scoped to the branch its OWN release names, and
    // no existing tool detaches an arbitrary orphaned desk found by a sweep —
    // printing one here would claim a fix that does not exist.
    const repair =
      exit.kind === 'reap'
        ? `git worktree remove ${candidate.tree.path}`
        : exit.kind === 'copy-then-reap'
          ? 'skills/plot/scripts/plot-reap.sh --dry-run, then skills/plot/scripts/plot-reap.sh --yes'
          : '';

    findings.push({
      kind: 'worktree',
      subject: candidate.tree.path,
      evidence,
      repair,
      blocking: false,
    });
  }

  findings.push(...unclassifiedFindings(readings));
  return findings;
};

/**
 * The trees no recognition test could place.
 *
 * IT READS THE CANDIDATES AND NOT THE DECISION, because a tree carrying
 * `unclassified` never reaches the decision at all — `reap` skips it at the
 * population boundary, which is exactly the silence this reports. Nothing here
 * re-derives one of `reap`'s conditions: the reading was taken by the shell
 * and is carried through as the finding.
 *
 * NEVER PROMOTED TO REAPABLE, and never handed a `git worktree remove`. The
 * recognition test stays exactly as strict — widening it would trade a safe
 * refusal for a wider blast radius, while reporting the refusal costs nothing.
 * So the repair is empty and a person decides.
 *
 * @param readings - the desks, as the reaper reads them.
 * @returns one finding per tree the shell measured but could not place.
 */
const unclassifiedFindings = (readings: ReapReadings): DriftFinding[] => {
  const findings: DriftFinding[] = [];
  for (const { tree, evidence } of readings.candidates) {
    if (evidence.unclassified !== true) continue;
    // A tree the reaper judged is reported through its verdict, once. Both
    // readings true is a caller's bug rather than a shape to render twice.
    if (evidence.isDispatchTree) continue;
    findings.push({
      kind: 'unclassified-tree',
      subject: tree.path,
      evidence:
        'sits under the worktree root and could not be classified — no worker pid file and no recognised name',
      repair: '',
      blocking: false,
    });
  }
  return findings;
};

/**
 * What has drifted about the branches, claims and trees the sweep reads.
 *
 * Every verdict comes from `sweepable.ts` rather than a second copy: the
 * refusals it names are the ones that keep a squash-merged branch and a
 * checked-out one apart, and re-deriving them here is the drift this workflow
 * reports about everything else.
 *
 * @param readings - what the shell measured.
 * @returns the leftover findings, in the order they were read.
 */
const leftoverFindings = (readings: ReconcileReadings): DriftFinding[] => {
  const findings: DriftFinding[] = [];
  for (const branch of readings.branches) {
    const refusal = firstBranchRefusal(branch);
    if (refusal === null) {
      findings.push({
        kind: 'local-branch',
        subject: branch.branch,
        evidence: 'merged on the host and held by no worktree',
        repair: `git branch -D ${branch.branch}`,
        blocking: false,
      });
    }
  }
  for (const claim of readings.claims) {
    if (firstClaimRefusal(claim) === null) {
      findings.push({
        kind: 'claim-ref',
        subject: claim.branch,
        evidence: 'an empty claim its plan already gave up',
        repair: `git push origin --delete ${claim.branch}`,
        blocking: false,
      });
    }
  }
  for (const tree of readings.trees) {
    if (isUnownedDirtyTree(tree)) {
      findings.push({
        kind: 'dirty-tree',
        subject: tree.path,
        evidence: `${tree.dirtyCount} uncommitted paths, owned by ${dirtyTreeOwner(tree)}`,
        repair: '',
        blocking: false,
      });
    }
  }
  return findings;
};


/**
 * What has drifted about the branches, claims, trees and desks, in that order.
 *
 * @param readings - what the shell measured.
 * @returns the leftover findings, then the desk findings.
 */
export const estateFindings = (readings: ReconcileReadings): readonly DriftFinding[] => [
  ...leftoverFindings(readings),
  ...deskFindings(readings.desks),
];

/**
 * Reports what has drifted, at one scope, and repairs nothing: the plan and
 * sprint findings of the planning `reconcile`, plus {@link estateFindings} at
 * workspace scope.
 *
 * @param readings - what the shell measured, at the scope it was asked for.
 * @param scope - the plan, the sprint, or the whole workspace.
 * @returns the findings, or the refusal naming a scope nothing answers.
 */
export const reconcile = (
  readings: ReconcileReadings,
  scope: ReconcileScope,
): Decision<ReconcileDetail> | Refusal<ReconcileRefusal> => reconcilePlans(readings, scope, estateFindings);
