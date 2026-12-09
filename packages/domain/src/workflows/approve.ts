import { type Outcome, type Write, decide, refuse } from './decision.js';
import { approvalArm, shapeOwed, type ArmShape } from '../rules/approval-arm.js';
import { planLetter, shapeSliceRefusal, type ShapeSliceRefusal } from '../rules/shape-slice-refusal.js';
import { personCause, personCauseDetail, shapeLetters } from '../rules/person-cause.js';
import { HOLD_FILE } from '../rules/hold-clear.js';
import { approveSpike as approveSpikeTransition } from '../transitions/plan.js';
import { confirmRefusal, type ConfirmReading } from '../rules/spike-confirm.js';
import type { PlanPrUnnamedCause } from '../rules/plan-pr.js';
import type { SliceShape } from '../rules/plan-shape.js';
import {
  unnamedBranchDetail,
  unnamedBranches,
  type NamedSlice,
} from '../rules/slice-name.js';

/**
 * Why `approve` refused.
 *
 * Transcribed from `plot-approve.sh`, whose three refusal blocks are the
 * phase, the review channel and the PR — plus the two the script dies on
 * before reaching them.
 */
export type ApproveRefusal =
  | 'plan-not-found'
  | 'plan-unparseable'
  | 'state-terminal'
  | 'state-unreadable'
  | 'state-wrong'
  | 'review-human'
  | 'reviewer-undeclared'
  | 'review-unrecognised'
  | 'slice-unnamed'
  | 'shape-gates-unrecognised'
  | 'shape-juror-ambiguous'
  | 'shape-juror-unreadable'
  | 'shape-h'
  | 'shape-i-slices'
  | 'shape-slice-letter-on-i'
  | 'shape-slice-letter-invalid'
  | 'shape-slice-exception-not-first'
  | 'shape-o-expert-unnamed'
  | 'shape-o-examples-absent'
  | 'spike-none'
  | 'spike-not-first'
  | 'spike-approved'
  | 'spike-unmerged'
  | 'slices-unpushed'
  | 'pr-closed'
  | 'pr-merge-unnamed'
  | 'pr-absent'
  | 'slice-on-plan-branch'
  | 'pr-ambiguous'
  | 'pr-copies-differ'
  | 'pr-head-unheld'
  | 'pr-carries-no-plan'
  | 'checkout-copy-differs';

/**
 * The shape reading an approval takes: {@link ArmShape}, or the `Shape gates`
 * word that names none of the levels.
 */
export type ApproveShape = ArmShape | { readonly gates: 'unrecognised'; readonly word: string };

/** What `approve` reads about the plan it would approve. */
export interface ApproveReadings {
  /** The plan's slug. */
  slug: string;
  /**
   * The plan file's path, or `''` when no plan was found for the slug.
   *
   * The lookup is the adapter's — it globs two configured directories — and
   * its emptiness is the reading that produces `plan-not-found`.
   */
  file: string;
  /** Whether the parser could read the file at all. */
  parsed: boolean;
  /** The phase, normalized; `''` or `NONE` where the file stated none. */
  phase: string;
  /** The declared review channel; `NONE` for a plan that recorded no answer. */
  review: string;
  /** The declared implementation home, normalized. */
  impl: string;
  /** Every branch the plan names, across all of its slices. */
  branches: readonly string[];
  /**
   * The plan's slices, as the parser reported them.
   *
   * {@link branches} cannot answer which branch sits under which heading — it
   * is one flat list — so the slices are read beside it rather than derived
   * from it. Absent means the caller did not read them, which is not the same
   * as a plan whose slices are all named.
   */
  slices?: readonly NamedSlice[];
  /** The sprint slug the plan belongs to, or `''`. */
  sprint: string;
  /** The sprint file naming this plan, or `''` when none does. */
  sprintFile: string;
  /** The `Approved:` record as written, or `''`. */
  approvedRecord: string;
  /** The `Spike approved:` record as written, or `''`. Absent reads as `''`. */
  spikeApprovedRecord?: string;
  /**
   * The host's `mergedAt` reading for the spike branch, named by that branch.
   *
   * Read only for a `design` plan whose slices name one spike branch; an
   * absent reading there refuses `spike-unmerged`.
   */
  spikeMerged?: ConfirmReading;
  /**
   * Whether the plan file in the checkout equals the copy on
   * `origin/<default branch>`, named by the file's path. Read and judged like
   * {@link spikeMerged}; an absent reading refuses `slices-unpushed`.
   */
  slicesPushed?: ConfirmReading;
  /**
   * The slices the spike refusals read: the copy of the plan on the default
   * branch, which the approval books. Absent reads `slices`.
   */
  confirmSlices?: readonly NamedSlice[];
  /** What the host says about the plan PR. */
  pr: ApprovePrReading;
  /**
   * The `Shape gates` level and, where the gates are on, the plan's two shape
   * letters read from the tree the plan was read from. `{ gates: 'off' }`
   * where the config reads `off`.
   */
  shape: ApproveShape;
}

/** What the host answered about the branch carrying the plan. */
export interface ApprovePrReading {
  /** The PR's number; 0 where the host holds none. */
  number: number;
  /** The state as the host reports it. */
  state: 'MERGED' | 'OPEN' | 'CLOSED' | 'NONE';
  /** Whether it is still a draft. */
  draft: boolean;
  /** The branch the PR belongs to. */
  branch: string;
  /**
   * The other open PRs that also add or change the plan file, each with its
   * own plan file path and the git blob ID of its copy there.
   *
   * Absent or empty where the PR is the only one.
   */
  rivals?: readonly { number: number; file: string; blob: string }[];
  /**
   * The other plan files the PR adds or changes, which its merge lands on the
   * default branch unapproved. Absent or empty for a PR carrying one plan.
   */
  carried?: readonly string[];
  /** Which routing rule named this PR: `planPrOf`'s `route`. */
  route?: 'named' | 'open' | 'merged';
  /** The plan file's git blob ID at the sha the record was read at. */
  blob?: string;
  /**
   * The rule's own refusal, passed through unevaluated: `pr-head-unheld` or
   * `pr-carries-no-plan`, naming the PR `number` already carries.
   */
  refused?: 'pr-head-unheld' | 'pr-carries-no-plan';
  /**
   * The checkout's text and the PR head's text, where both were read for
   * comparison. Absent where the plan is not in the checkout, or the PR was
   * read at the default branch rather than at its own head.
   */
  copies?: { checkout: string; head: string };
  /**
   * The merge commit that added the plan file to the default branch, where
   * the host named no PR for it, and which reading found none: the answer by
   * commit, or the newest merged PRs listed, with the listing's cause. Absent
   * where no such merge was read.
   */
  unnamedMerge?: UnnamedMerge;
}

/**
 * The merge that added the plan file where the host named no PR for it: its
 * sha, and which reading found none. A listing that found none carries why.
 */
export type UnnamedMerge =
  | { sha: string; via: 'commit' }
  | { sha: string; via: 'list'; cause: PlanPrUnnamedCause };

/**
 * The detail of `pr-merge-unnamed`: the merge commit that added the plan file,
 * and the plan file it added.
 */
const unnamedMergeDetail = (sha: string, file: string): string =>
  `the merge commit ${sha} added ${file}, and the host named no PR for it.`;

/**
 * The slice branch that is also the plan PR's head branch, or `undefined`.
 *
 * Read only for a found plan PR: `MERGED` or `OPEN`, or `MERGED` alone for an
 * in-session plan, whose PR reading is the adding merge's commit answer.
 * `same-branch` is exempt, because there the plan PR is the implementation PR.
 *
 * @param readings - the plan's branches, implementation home and PR reading.
 * @param inSession - whether the plan declares `Review: in-session`.
 * @returns the branch both name; `undefined` where none does.
 */
const sliceOnPlanBranch = (readings: ApproveReadings, inSession: boolean): string | undefined => {
  const { pr } = readings;
  if (readings.impl === 'same-branch' || pr.branch === '') return undefined;
  const found = inSession ? pr.state === 'MERGED' : pr.state === 'MERGED' || pr.state === 'OPEN';
  if (!found) return undefined;
  return readings.branches.find((branch) => branch === pr.branch);
};

/** The detail of `slice-on-plan-branch`: the branch and the plan PR. */
const sliceOnPlanBranchDetail = (branch: string, pr: number): string =>
  `slice ${branch} is the plan PR's head branch (#${pr}); its merge reads as this slice landing.`;

/** What `approve` records beyond the plan. */
export interface ApproveInput {
  /** The date to record, ISO-8601. */
  on: string;
  /** The name to record as approver. */
  who: string;
  /**
   * How the approval happened, recorded verbatim under `Review: in-session`.
   *
   * An in-session plan has no plan PR, so the `plan-PR #N` text a PR review
   * records cannot be composed for one.
   */
  channel: string;
  /**
   * The handles the project declares, as the `People` config key spells them.
   *
   * An empty list declares no reviewer, so every in-session `who` is
   * undeclared: absence is not permission.
   */
  people: readonly string[];
}

/** What an approval decided, beyond its writes. */
export interface ApproveDetail {
  /** The plan approved. */
  slug: string;
  /** The PR the approval rode on. */
  pr: number;
  /**
   * Whether the plan rides the work branch.
   *
   * The merge is skipped when it does: that PR merges once, at the end,
   * carrying the implementation with it.
   */
  sameBranch: boolean;
  /** Whether the phase and record were already on the default branch. */
  alreadyRecorded: boolean;
  /**
   * The other plan files this approval's merge lands on the default branch,
   * where they stay in their own phase. Empty where the decision merges
   * nothing.
   */
  carried: readonly string[];
  /** The spike branch whose hold the approval clears; present only for a spike approval. */
  spike?: string;
}

/**
 * Decides what approving a plan would write.
 *
 * Transcribed from `plot-approve.sh`, whose seven steps are the writes below.
 * A merged PR is not a refusal and neither is an already-Approved phase: both
 * are the idempotent case the script exists to repair, since its one
 * irreversible step is the merge and every step after it is local.
 *
 * The `person` arm of {@link approvalArm} — `Review: in-session` in any phase,
 * and a Design plan on `pr`, `NONE` or an empty field — approves when
 * `input.who` names a handle `input.people` declares, and records
 * `input.channel`. A Design plan on `Review: pr` still reads its PR and merges
 * it.
 *
 * A `draft` or `design` plan whose author letter and juror letter disagree
 * under `Shape gates: disagree` or `all` takes the `person` arm too, and an
 * empty `input.who` refuses `review-human` naming both letters. The shape
 * refusals, the four slice letter refusals last, are asked after
 * `slice-unnamed` and before the review channel, and none is asked under `Shape gates: off` or for an `approved`
 * plan.
 *
 * Under `Shape gates: all` a plan whose author letter, juror letter or any
 * slice letter is O takes the `person` arm, also where the letters agree.
 * After the person is named, it refuses `shape-o-expert-unnamed` where
 * `## Status` names no domain expert, and `shape-o-examples-absent` where
 * `## Design` holds no `### Domain examples` section with a `Scenario:` line
 * or a table row; both before any PR reading and any write.
 *
 * `Review: in-session` decides its approval with no PR at all — such a plan carries none, so
 * the PR refusals, the PR writes and the `plan-PR #N` channel text are all
 * skipped and `input.channel` is recorded instead.
 *
 * A PR that carries other plans besides this one, a batch PR, merges once: the
 * decision names those plans in `carried`, and approves only this one.
 *
 * @param readings - what the adapters measured about the plan and its PR.
 * @param input - the date, approver, channel and declared handles to record
 *   against.
 * @returns a decision naming every write, or a refusal naming the rule that
 *   fired: `plan-not-found`, `plan-unparseable`, `state-terminal`,
 *   `state-unreadable`, `state-wrong`, `slice-unnamed`,
 *   `shape-gates-unrecognised`, `shape-juror-ambiguous`,
 *   `shape-juror-unreadable`, `shape-h`, `shape-i-slices`,
 *   `shape-slice-letter-on-i`, `shape-slice-letter-invalid`,
 *   `shape-slice-exception-not-first`, `review-human`, `reviewer-undeclared`,
 *   `review-unrecognised`, `shape-o-expert-unnamed`,
 *   `shape-o-examples-absent`, `spike-unmerged`,
 *   `slices-unpushed`, `pr-closed`, `pr-merge-unnamed`, `pr-absent`,
 *   `slice-on-plan-branch`, `pr-ambiguous`, `pr-copies-differ`, `pr-head-unheld`, `pr-carries-no-plan` or
 *   `checkout-copy-differs`.
 */
export const approve = (
  readings: ApproveReadings,
  input: ApproveInput,
): Outcome<ApproveDetail, ApproveRefusal> => {
  const { slug } = readings;
  const no = (reason: ApproveRefusal, detail: string) => refuse('approve', reason, detail);

  // The rule's own refusal is returned first: the record cannot be read at
  // all in that case, so there is nothing to parse or judge the phase of yet.
  if (readings.pr.refused !== undefined) {
    return no(
      readings.pr.refused,
      readings.pr.refused === 'pr-head-unheld'
        ? `git does not hold the head of the plan PR for '${slug}' (#${readings.pr.number}) — fetch 'idea/${slug}' and re-run.`
        : `the plan PR for '${slug}' (#${readings.pr.number}) does not change the plan file.`,
    );
  }
  if (readings.file === '' && readings.pr.state === 'CLOSED') {
    return no(
      'pr-closed',
      `the plan PR for '${slug}' (#${readings.pr.number}) is closed. Reopen it or create a new one.`,
    );
  }
  if (readings.file === '') {
    return no('plan-not-found', `no plan found for '${slug}'.`);
  }
  if (!readings.parsed) {
    return no(
      'plan-unparseable',
      `cannot parse '${readings.file}' — refusing rather than guessing.`,
    );
  }

  // `draft` and `design` both approve — Design is the transitional phase before
  // Approved, and approving it is its forward exit. `approved` is the
  // idempotent case: holds may still be set and the record may still be
  // missing.
  switch (readings.phase) {
    case 'draft':
    case 'design':
    case 'approved':
      break;
    case 'delivered':
    case 'released':
      return no('state-terminal', `plan '${slug}' is already ${readings.phase} — nothing to approve.`);
    case 'NONE':
    case '':
      return no(
        'state-unreadable',
        `cannot read the state of '${slug}' (${readings.file}) — refusing rather than guessing.`,
      );
    default:
      return no(
        'state-wrong',
        `plan '${slug}' is in state '${readings.phase}' — only a Draft or Design plan can be approved.`,
      );
  }

  // THE HEADING IS OWED BEFORE ANY AGENT STARTS. Asked from the plan rather
  // than from a host, and before the review channel so an unnamed branch is
  // reported on every channel rather than hidden behind `review-human`.
  const unnamed = unnamedBranches(readings.slices ?? []);
  if (unnamed.length > 0) {
    return no('slice-unnamed', unnamedBranchDetail(slug, unnamed));
  }

  // THE SHAPE IS READ BEFORE ANY PR READING AND ANY WRITE, so a refused shape
  // never merges a plan PR. An approved plan keeps the shape it was approved
  // with, so none of this is asked for one.
  const shapeRefused = readings.phase === 'approved' ? undefined : shapeRefusal(slug, readings.shape, readings.branches);
  if (shapeRefused !== undefined) return no(shapeRefused.reason, shapeRefused.detail);
  const shape: ArmShape =
    readings.phase === 'approved' || readings.shape.gates === 'unrecognised' ? { gates: 'off' } : readings.shape;

  // NONE is a pre-Plot-2 plan on an idea branch, which the skill documents as
  // `pr`. An unrecognised value is refused rather than defaulted: treating one
  // as `pr` approves a plan nobody discussed, with a commit indistinguishable
  // from a legitimate one.
  // `inSession` and `person` are two readings. `inSession` is the channel
  // alone and decides whether a plan PR exists to read and merge; `person` is
  // the arm, which reads the phase too, and decides whether a named handle is
  // owed. A Design plan on `Review: pr` is `person` and not `inSession`: its
  // PR still merges, and a person still approves.
  const inSession = readings.review === 'in-session';
  const person = approvalArm(readings, shape) === 'person';
  const demandPerson = (): Outcome<ApproveDetail, ApproveRefusal> | undefined => {
    const named = input.who.trim();
    if (named === '') {
      return no('review-human', personCauseDetail(slug, personCause(readings, shape), shape));
    }
    if (!input.people.includes(named)) {
      return no(
        'reviewer-undeclared',
        `'${named}' is not a handle this project declares — add it to the 'People' config key, or name one it declares.`,
      );
    }
    return undefined;
  };
  switch (readings.review) {
    case 'pr':
    case 'NONE':
    case '':
    case 'in-session': {
      const owed = person ? demandPerson() : undefined;
      if (owed !== undefined) return owed;
      break;
    }
    case 'ballot':
      return no('review-human', `plan '${slug}' declares 'Review: ballot' — the tally is the approval.`);
    default:
      return no(
        'review-unrecognised',
        `plan '${slug}' records an unrecognised 'Review:' answer ('${readings.review}'). Refusing rather than treating it as 'pr'.`,
      );
  }

  // AN O PLAN NAMES ITS DOMAIN EXPERT AND ITS EXAMPLES. Asked after the
  // person is named and before any PR reading, so a refused O plan never
  // merges a plan PR.
  const owedO = shapeO(slug, shape);
  if (owedO !== undefined) return no(owedO.reason, owedO.detail);

  // A Design plan with a spike leaves Design only after the spike merged and
  // the rewritten slices reached the default branch. Asked before
  // the PR is read, so the refusal names the spike rather than the plan PR.
  const unconfirmed = confirmRefusal({
    slug,
    phase: readings.phase,
    slices: readings.confirmSlices ?? readings.slices ?? [],
    spikeMerged: readings.spikeMerged,
    slicesPushed: readings.slicesPushed,
  });
  if (unconfirmed) return no(unconfirmed.reason, unconfirmed.detail);

  // An in-session plan is reviewed in the room and carries no plan PR, so the
  // PR readings say nothing about it. Asking them anyway refuses `pr-absent`
  // for the plan's intended shape.
  if (!inSession) {
    switch (readings.pr.state) {
      case 'MERGED':
      case 'OPEN':
        break;
      case 'CLOSED':
        return no(
          'pr-closed',
          `the plan PR for '${slug}' (#${readings.pr.number}) is closed. Reopen it or create a new one.`,
        );
      default:
        if (readings.pr.unnamedMerge !== undefined) {
          return no('pr-merge-unnamed', unnamedMergeDetail(readings.pr.unnamedMerge.sha, readings.file));
        }
        return no(
          'pr-absent',
          `no PR found for branch '${readings.pr.branch}'. Run /plot-idea first, or push the branch.`,
        );
    }
    // Before every write, the open route's `pr-merge` included: merging first
    // would land the PR whose branch the slice then reads as merged.
    const onPlanBranch = sliceOnPlanBranch(readings, false);
    if (onPlanBranch !== undefined) {
      return no('slice-on-plan-branch', sliceOnPlanBranchDetail(onPlanBranch, readings.pr.number));
    }
    const copies = readings.pr.copies;
    if (copies !== undefined && copies.checkout !== copies.head) {
      return no(
        'checkout-copy-differs',
        `the plan in the checkout differs from the plan PR's head (#${readings.pr.number}) — push or discard the local edits.`,
      );
    }
    // Merging is irreversible, so a rival with a differing copy is refused
    // rather than approved through whichever the host listed first. On the
    // named route an IDENTICAL rival proceeds silently: the named PR already
    // settled which copy is read.
    const rivals = readings.pr.rivals ?? [];
    const differing = readings.pr.route === 'named' ? rivals.filter((rival) => rival.blob !== readings.pr.blob) : rivals;
    if (differing.length > 0) {
      if (readings.pr.route === 'named') {
        const names = differing.map((rival) => `#${rival.number}`).join(', ');
        return no(
          'pr-copies-differ',
          `the plan file of '${slug}' differs between the plan PR (#${readings.pr.number}) and ${names} — close the PR that should not carry the plan.`,
        );
      }
      const all = [readings.pr.number, ...differing.map((rival) => rival.number)].map((n) => `#${n}`).join(', ');
      return no(
        'pr-ambiguous',
        `the plan file of '${slug}' is changed by more than one open PR (${all}) — refusing rather than choosing one to merge.`,
      );
    }
  } else {
    // An in-session plan on the default branch may still have reached it
    // through a plan PR; the caller names that PR's branch where the host did.
    const onPlanBranch = sliceOnPlanBranch(readings, true);
    if (onPlanBranch !== undefined) {
      return no('slice-on-plan-branch', sliceOnPlanBranchDetail(onPlanBranch, readings.pr.number));
    }
  }

  const sameBranch = readings.impl === 'same-branch';
  const writes: Write[] = [];
  let carried: readonly string[] = [];

  // Step 2 — the PR. Skipped entirely under `same branch`, where merging here
  // would land an unfinished implementation on the default branch.
  if (!inSession && !sameBranch && readings.pr.state !== 'MERGED') {
    // Ready BEFORE merge, because the reverse cannot exist: a draft PR is not
    // mergeable on either host.
    if (readings.pr.draft) writes.push({ kind: 'pr-ready', pr: readings.pr.number });
    writes.push({ kind: 'pr-merge', pr: readings.pr.number, deleteBranch: true });
    carried = readings.pr.carried ?? [];
  }

  // Step 3 — the phase. Already flipped is nothing to write, not a refusal.
  const phaseWritten = readings.phase === 'approved';
  if (!phaseWritten) {
    writes.push({ kind: 'plan-phase', file: readings.file, phase: 'Approved' });
  }

  // Step 4 — the record. The phase and the record travel together because they
  // came apart in practice: a flip written without its record made a plan
  // invisible to the scan.
  const recordWritten = readings.approvedRecord.trim() !== '';
  if (!recordWritten) {
    const channel = person
      ? input.channel
      : sameBranch
        ? `plan-PR #${readings.pr.number} reviewed`
        : `plan-PR #${readings.pr.number} merged`;
    writes.push({
      kind: 'plan-record',
      file: readings.file,
      field: 'Approved',
      value: `${input.on}, ${input.who}, ${channel}`,
    });
  }

  // Step 5 — the holds, one write per branch. Keyed by branch because the
  // phase gate matches the branch name, and entries this plan never named must
  // stay: approving one piece of work must not release someone else's gate.
  for (const branch of readings.branches) {
    writes.push({ kind: 'hold-clear', branch });
  }

  // Step 6 — the sprint annotation. A plan in no sprint is a no-op, and so is
  // a sprint whose file does not name it; neither is an error.
  if (readings.sprint !== '' && readings.sprintFile !== '') {
    writes.push({
      kind: 'sprint-annotation',
      file: readings.sprintFile,
      plan: slug,
      // Approval does not tick: nothing has been delivered yet.
      tick: false,
      pr: readings.pr.number,
      branch: readings.branches[0] ?? '',
    });
  }

  // Step 7 — the commit and the push. Only the plan file and the two
  // bookkeeping paths are staged: an `add -A` here would stage whatever else
  // the booking worktree held and hand the phase gate a reason to block.
  const planWrites = writes.filter((w) => w.kind !== 'pr-ready' && w.kind !== 'pr-merge');
  if (planWrites.length > 0) {
    writes.push({ kind: 'commit', message: `plot: approve ${slug}`, paths: stagedPaths(readings) });
    writes.push({ kind: 'push', branch: sameBranch ? '' : `plot/approve-${slug}`, onto: sameBranch ? '' : 'default' });
  }

  return decide('approve', writes, {
    slug,
    pr: readings.pr.number,
    sameBranch,
    alreadyRecorded: phaseWritten && recordWritten,
    carried,
  });
};

/** The shape refusals, in the order `approve` asks them. */
type ShapeRefusal =
  | 'shape-gates-unrecognised'
  | 'shape-juror-ambiguous'
  | 'shape-juror-unreadable'
  | 'shape-h'
  | ShapeSliceRefusal;

/**
 * The shape refusal a plan's shape reading calls for, or `undefined`.
 *
 * A slice is one branch of `branches`, in the parser's order, so the count
 * covers the `### <name> (Branch: <branch>)` heading format and the bullet
 * format alike. A slice's letter comes from the shape reading's bullet line for
 * that branch. `planShape` takes any backticked `x/y` bullet as a branch line,
 * so a bullet whose path the parser does not name as a branch is no slice.
 *
 * @param slug - the plan's slug.
 * @param shape - the shape reading.
 * @param branches - the plan's branches from the plan parser.
 * @returns `shape-gates-unrecognised` naming the word and the six accepted
 *   words; `shape-juror-ambiguous` naming the newest round's juror files;
 *   `shape-juror-unreadable` naming the file; `shape-h` where the author
 *   letter or the juror letter reads H, naming which letter reads H and the
 *   split into separate plans; `shape-i-slices`, `shape-slice-letter-on-i`,
 *   `shape-slice-letter-invalid` and `shape-slice-exception-not-first` from
 *   {@link shapeSliceRefusal}, naming the plan and the next step; `undefined`
 *   under `off` and for every other reading.
 */
const shapeRefusal = (
  slug: string,
  shape: ApproveShape,
  branches: readonly string[],
): { reason: ShapeRefusal; detail: string } | undefined => {
  if (shape.gates === 'unrecognised') {
    return {
      reason: 'shape-gates-unrecognised',
      detail: `the 'Shape gates' config key reads '${shape.word}', which is none of on, true, disagree, all, off, false — set it to one of the six.`,
    };
  }
  if (shape.gates === 'off') return undefined;
  const juror = shape.reading.juror;
  if (juror.juror === 'ambiguous') {
    return {
      reason: 'shape-juror-ambiguous',
      detail: `round ${juror.round} of '${slug}' holds ${juror.files.length} juror files: ${juror.files.join(', ')} — remove the extra juror file from round ${juror.round}, or run /challenge-the-plan again, which writes round ${juror.round + 1}; the gate reads only the newest round.`,
    };
  }
  if (juror.juror === 'unreadable') {
    return {
      reason: 'shape-juror-unreadable',
      detail: `the juror file ${juror.file} of round ${juror.round} of '${slug}' names no shape letter (${juror.why}) — run the shape round again, which writes round ${juror.round + 1}; plot-panel.mjs check names the defect.`,
    };
  }
  const authorH = shape.reading.author === 'H';
  const jurorH = juror.juror === 'letter' && juror.letter === 'H' ? juror : undefined;
  if (authorH || jurorH !== undefined) {
    const which = [authorH ? 'author H' : '', jurorH ? 'juror H' : ''].filter((w) => w !== '').join(', ');
    const amend =
      jurorH !== undefined
        ? ` Where the juror's H is wrong, amend the plan and run the shape round again, which writes round ${jurorH.round + 1}.`
        : '';
    return {
      reason: 'shape-h',
      detail: `plan '${slug}' reads ${which} — an H plan carries UI, domain and integration complexity at once, and no single agent holds its slice list. Replace it with separate plans, one shape each: run /plot-idea once per part.${amend}`,
    };
  }
  const slices = [...new Set(branches)].map(
    (branch): SliceShape =>
      shape.reading.slices.find((s) => s.branch === branch && s.shape !== undefined) ?? { branch },
  );
  const slice = shapeSliceRefusal(planLetter(shape.reading), slices);
  if (slice !== undefined) return { reason: slice.reason, detail: `plan '${slug}': ${slice.detail}` };
  return undefined;
};

/**
 * The refusal an O plan owes under `Shape gates: all` ({@link shapeOwed}):
 * `shape-o-expert-unnamed` where the plan names no domain expert, then
 * `shape-o-examples-absent` where it holds no domain examples. A reading with
 * no domain record names neither.
 *
 * @param slug - the plan's slug.
 * @param shape - the shape reading the arm was decided on.
 * @returns the refusal and its detail; `undefined` where none is owed.
 */
const shapeO = (
  slug: string,
  shape: ArmShape,
): { reason: 'shape-o-expert-unnamed' | 'shape-o-examples-absent'; detail: string } | undefined => {
  if (shape.gates === 'off' || !shapeOwed(shape)) return undefined;
  const domain = shape.reading.domain;
  if (domain === undefined || domain.expert === '') {
    return {
      reason: 'shape-o-expert-unnamed',
      detail: `plan '${slug}' reads ${shapeLetters(shape)} — an O plan names its domain expert. Add \`- **Domain expert:** <name>\` to \`## Status\`.`,
    };
  }
  if (!domain.examples) {
    return {
      reason: 'shape-o-examples-absent',
      detail: `plan '${slug}' reads ${shapeLetters(shape)} — an O plan carries domain examples. Add a \`### Domain examples\` section to \`## Design\` with a scenario or an example table.`,
    };
  }
  return undefined;
};

/**
 * The paths an approval stages, and no others.
 *
 * @param readings - the plan being approved.
 * @returns the plan file, the hold file where branches were cleared, and the
 *   sprint file where its annotation was rewritten.
 */
const stagedPaths = (readings: ApproveReadings): string[] => {
  const paths = [readings.file];
  if (readings.branches.length > 0) paths.push(HOLD_FILE);
  if (readings.sprint !== '' && readings.sprintFile !== '') paths.push(readings.sprintFile);
  return paths;
};

/**
 * Decides what approving a plan's spike alone would write.
 *
 * A mode of `approve`, not a second action: it reads the same {@link ApproveReadings}
 * and answers under the `approve` workflow name. The plan stays in Design. The
 * mechanical gates are {@link approveSpikeTransition}'s; this adds the file and
 * PR readings. A person approves on every review channel, so `input.who` must
 * name a handle `input.people` declares, and `Review: ballot` is read as a
 * plan-PR channel.
 *
 * `Review: in-session` carries no plan PR: the PR writes are skipped. Otherwise
 * an open PR is marked ready when draft, then merged with the branch retired,
 * unless the plan rides its work branch. The decision writes the
 * `Spike approved:` record, clears the spike branch's hold, and commits the plan
 * file and `.plot/hold`.
 *
 * @param readings - what the adapters measured about the plan and its PR.
 * @param input - the date, approver, channel and declared handles to record.
 * @returns a decision naming every write, or a refusal: `plan-not-found`,
 *   `plan-unparseable`, `state-unreadable`, `state-wrong`, `spike-approved`,
 *   `spike-none`, `spike-not-first`, `review-unrecognised`, `review-human`,
 *   `reviewer-undeclared`, `pr-closed`, `pr-merge-unnamed`, `pr-absent` or
 *   `pr-ambiguous`.
 */
export const approveSpike = (
  readings: ApproveReadings,
  input: ApproveInput,
): Outcome<ApproveDetail, ApproveRefusal> => {
  const { slug } = readings;
  const no = (reason: ApproveRefusal, detail: string) => refuse('approve', reason, detail);

  if (readings.pr.refused !== undefined) {
    return no(
      readings.pr.refused,
      readings.pr.refused === 'pr-head-unheld'
        ? `git does not hold the head of the plan PR for '${slug}' (#${readings.pr.number}) — fetch 'idea/${slug}' and re-run.`
        : `the plan PR for '${slug}' (#${readings.pr.number}) does not change the plan file.`,
    );
  }
  if (readings.file === '' && readings.pr.state === 'CLOSED') {
    return no(
      'pr-closed',
      `the plan PR for '${slug}' (#${readings.pr.number}) is closed. Reopen it or create a new one.`,
    );
  }
  if (readings.file === '') return no('plan-not-found', `no plan found for '${slug}'.`);
  if (!readings.parsed) {
    return no('plan-unparseable', `cannot parse '${readings.file}' — refusing rather than guessing.`);
  }

  const phase = readings.phase === '' || readings.phase === 'NONE' ? 'none' : readings.phase;
  const review = readings.review === 'NONE' || readings.review === '' ? 'pr' : readings.review;
  const decided = approveSpikeTransition(
    {
      slug,
      phase: phase as 'design',
      review,
      approvedRecord: readings.approvedRecord,
      deliveredRecord: '',
      releasedRecord: '',
      spikeApprovedRecord: readings.spikeApprovedRecord ?? '',
    },
    {
      on: input.on,
      who: input.who,
      channel: input.channel,
      people: input.people,
      slices: readings.slices ?? [],
    },
  );
  if (decided.outcome === 'refused') {
    return no(decided.reason as ApproveRefusal, decided.detail);
  }

  const inSession = review === 'in-session';
  if (!inSession) {
    switch (readings.pr.state) {
      case 'MERGED':
      case 'OPEN':
        break;
      case 'CLOSED':
        return no(
          'pr-closed',
          `the plan PR for '${slug}' (#${readings.pr.number}) is closed. Reopen it or create a new one.`,
        );
      default:
        if (readings.pr.unnamedMerge !== undefined) {
          return no('pr-merge-unnamed', unnamedMergeDetail(readings.pr.unnamedMerge.sha, readings.file));
        }
        return no(
          'pr-absent',
          `no PR found for branch '${readings.pr.branch}'. Run /plot-idea first, or push the branch.`,
        );
    }
    const copies = readings.pr.copies;
    if (copies !== undefined && copies.checkout !== copies.head) {
      return no(
        'checkout-copy-differs',
        `the plan in the checkout differs from the plan PR's head (#${readings.pr.number}) — push or discard the local edits.`,
      );
    }
    const rivals = readings.pr.rivals ?? [];
    const differing = readings.pr.route === 'named' ? rivals.filter((rival) => rival.blob !== readings.pr.blob) : rivals;
    if (differing.length > 0) {
      if (readings.pr.route === 'named') {
        const names = differing.map((rival) => `#${rival.number}`).join(', ');
        return no(
          'pr-copies-differ',
          `the plan file of '${slug}' differs between the plan PR (#${readings.pr.number}) and ${names} — close the PR that should not carry the plan.`,
        );
      }
      const all = [readings.pr.number, ...differing.map((rival) => rival.number)].map((n) => `#${n}`).join(', ');
      return no(
        'pr-ambiguous',
        `the plan file of '${slug}' is changed by more than one open PR (${all}) — refusing rather than choosing one to merge.`,
      );
    }
  }

  const sameBranch = readings.impl === 'same-branch';
  const writes: Write[] = [];
  let carried: readonly string[] = [];
  if (!inSession && !sameBranch && readings.pr.state !== 'MERGED') {
    if (readings.pr.draft) writes.push({ kind: 'pr-ready', pr: readings.pr.number });
    writes.push({ kind: 'pr-merge', pr: readings.pr.number, deleteBranch: true });
    carried = readings.pr.carried ?? [];
  }
  writes.push({
    kind: 'plan-record',
    file: readings.file,
    field: 'Spike approved',
    value: decided.record,
  });
  writes.push({ kind: 'hold-clear', branch: decided.branch });
  writes.push({
    kind: 'commit',
    message: `plot: approve spike of ${slug}`,
    paths: [readings.file, HOLD_FILE],
  });
  writes.push({
    kind: 'push',
    branch: sameBranch ? '' : `plot/approve-${slug}`,
    onto: sameBranch ? '' : 'default',
  });

  return decide('approve', writes, {
    slug,
    pr: readings.pr.number,
    sameBranch,
    alreadyRecorded: false,
    carried,
    spike: decided.branch,
  });
};
