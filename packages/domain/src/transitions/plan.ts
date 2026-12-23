// From `entities/version.js` rather than `entities/release.js`, which re-exports
// it. The `Release` entity's schemas import `zod` at module scope, and this is a
// VALUE import — a bundle taking one transition took `zod` with it, at 324 KB
// for four lines of string handling. See `entities/version.ts`.
import { normalizeVersion } from '../entities/version.ts';
import { approvalArm, type ApprovalArm, type ArmShape } from '../rules/approval-arm.ts';
import { personCause, personCauseDetail } from '../rules/person-cause.ts';
import { licensedSpike, spikeOf, type SpikeSlice } from '../rules/spike.ts';
import { confirmRefusal } from '../rules/spike-confirm.ts';
import {
  unnamedBranchDetail,
  unnamedBranches,
  type NamedSlice,
} from '../rules/slice-name.ts';
import type { Caller } from '../workflows/decision.ts';

/**
 * A plan's state as the parser normalizes it.
 *
 * A plan has a state; the development workflow has phases. The two are
 * different concepts and {@link ../rules/phase.js#Phase} names the other one:
 * a `delivered` plan is in the `Testing` phase.
 *
 * `none` is the parser's answer for a plan whose state could not be read, and
 * is distinct from every real state: it means unmeasured, not early.
 */
export type PlanState =
  | 'draft'
  | 'design'
  | 'approved'
  | 'delivered'
  | 'released'
  | 'rejected'
  | 'superseded'
  | 'none';

/**
 * The review channel a plan declares.
 *
 * `none` is a plan that recorded no answer, which the workflow reads as `pr`.
 * An unrecognised string is representable, because refusing one is a gate.
 */
export type ReviewChannel = 'pr' | 'in-session' | 'ballot' | 'none' | (string & {});

/**
 * What a transition needs to read from a plan.
 *
 * Structurally typed, so a caller holding a richer plan record passes it
 * unchanged. The three record fields carry the transition lines as written, or
 * `''` where the plan has none.
 */
export interface TransitionPlan {
  /** The plan's slug, carried onto the decision. */
  slug: string;
  /** The state as the parser normalized it. The wire key stays `phase`. */
  phase: PlanState;
  /** The declared review channel. */
  review: ReviewChannel;
  /** The `Approved:` line as written, or `''`. */
  approvedRecord: string;
  /** The `Delivered:` line as written, or `''`. */
  deliveredRecord: string;
  /** The `Released:` line as written, or `''`. */
  releasedRecord: string;
  /**
   * The `Rejected:` line as written, or `''`.
   *
   * Optional where the three above are required, because the callers that
   * construct a `TransitionPlan` today were written before these two states had
   * a transition, and none of them can supply the field. An absent field reads
   * as `''` — the same spelling those three use for *no record written yet* —
   * so a caller that never heard of rejection is treated as one whose plan
   * carries no rejection, which is what it is.
   */
  rejectedRecord?: string;
  /** The `Superseded:` line as written, or `''`. Optional for the reason above. */
  supersededRecord?: string;
  /** The `Spike approved:` line as written, or `''`. Optional for the reason above. */
  spikeApprovedRecord?: string;
}

/**
 * A fact a transition needs but cannot measure — supplied by an adapter.
 *
 * The PR check is the motivating case: it needs a host, so the domain takes it
 * as a reading rather than performing it.
 */
export interface Precondition {
  /** What was read, named for the refusal it produces. */
  name: string;
  /** Whether the reading permits the transition. */
  met: boolean;
  /** What the source said, surfaced in the refusal. */
  detail?: string;
}

/** Why a transition refused, as a value a caller can branch on. */
export type RefusalReason =
  | 'state-terminal'
  | 'state-too-early'
  | 'state-wrong'
  | 'state-unreadable'
  | 'review-human'
  | 'reviewer-undeclared'
  | 'review-unrecognised'
  | 'arm-moved'
  | 'version-missing'
  | 'reason-missing'
  | 'successor-missing'
  | 'refs-swept'
  | 'refs-unknown'
  | 'slice-unnamed'
  | 'spike-none'
  | 'spike-not-first'
  | 'spike-approved'
  | 'spike-unmerged'
  | 'slices-unpushed'
  | 'precondition-unmet'
  | 'unattended';

/**
 * A refused transition, naming which gate fired.
 *
 * @see RefusalReason for the gates.
 */
export interface Refusal {
  readonly outcome: 'refused';
  /** Which gate fired — branched on rather than matched as prose. */
  readonly reason: RefusalReason;
  /** The plan the refusal is about. */
  readonly slug: string;
  /** Why this gate fired here, for a reader. */
  readonly detail: string;
}

/**
 * A transition that should happen: a state and the record that dates it.
 *
 * The two travel together because they came apart in practice — a state flip
 * written without its record made a delivered plan invisible to the scan. Both
 * fields are required, so a decision missing either does not typecheck.
 */
export interface Decision {
  readonly outcome: 'decided';
  /** The plan to write to. */
  readonly slug: string;
  /** The state to write. The field is named `phase` because the wire key is. */
  readonly phase: Extract<
    PlanState,
    'design' | 'approved' | 'delivered' | 'released' | 'rejected' | 'superseded'
  >;
  /** The `## Status` field the record belongs on. */
  readonly field: 'Design' | 'Approved' | 'Delivered' | 'Released' | 'Rejected' | 'Superseded';
  /** The record's value, without its `- **Field:** ` prefix. */
  readonly record: string;
  /** Whether the plan already carries this state and record, leaving nothing to write. */
  readonly alreadyRecorded: boolean;
}

/** What a transition answers: the write it decided on, or the gate that stopped it. */
export type TransitionResult = Decision | Refusal;

/**
 * Narrows a result to a decided transition.
 *
 * @param result - the result to test.
 * @returns true when the transition decided on a write.
 */
export const isDecision = (result: TransitionResult): result is Decision =>
  result.outcome === 'decided';

/**
 * Narrows a result to a refusal.
 *
 * @param result - the result to test.
 * @returns true when a gate stopped the transition.
 */
export const isRefusal = (result: TransitionResult): result is Refusal =>
  result.outcome === 'refused';

const refuse = (slug: string, reason: RefusalReason, detail: string): Refusal => ({
  outcome: 'refused',
  reason,
  slug,
  detail,
});

/**
 * The first supplied reading that refuses, as a refusal.
 *
 * @param slug - the plan the readings are about.
 * @param preconditions - the readings an adapter supplied.
 * @returns a refusal naming the first unmet reading, or null when all are met.
 */
const unmet = (slug: string, preconditions: readonly Precondition[]): Refusal | null => {
  const failing = preconditions.find((p) => !p.met);
  if (!failing) return null;
  return refuse(
    slug,
    'precondition-unmet',
    failing.detail
      ? `the reading '${failing.name}' refused: ${failing.detail}`
      : `the reading '${failing.name}' is not met`,
  );
};

/** What `approve` needs beyond the plan. */
export interface ApproveInput {
  /** The date to record, ISO-8601. */
  on: string;
  /** The name to record as approver. */
  who: string;
  /** How the approval happened, e.g. `plan-PR #42 merged`. */
  channel: string;
  /**
   * The handles the project declares, as the `People` config key spells them.
   *
   * An empty list declares no reviewer, so every `Review: in-session` `who` is
   * undeclared: absence is not permission.
   */
  people: readonly string[];
  /** Readings an adapter measured, such as the plan PR's state. */
  preconditions?: readonly Precondition[];
  /**
   * The plan's slices, as the parser reported them.
   *
   * Absent means the caller did not read them, which is NOT the same as a plan
   * whose slices are all named: a caller that cannot supply them gets the
   * behaviour it had before this reading existed. {@link approvable} relies on
   * that, since it asks whether the mechanical gates pass without reading a
   * plan file.
   */
  slices?: readonly NamedSlice[];
  /**
   * The host's `mergedAt` reading for the plan's spike branch, named by that branch.
   *
   * Read only for a `design` plan whose `slices` name one spike branch, where
   * an absent reading refuses `spike-unmerged`. Any other plan ignores it.
   */
  spikeMerged?: Precondition;
  /**
   * Whether the plan file in the approver's checkout equals the copy on
   * `origin/<default branch>`, named by the file's path.
   *
   * Read and judged like {@link spikeMerged}; an absent reading refuses
   * `slices-unpushed`.
   */
  slicesPushed?: Precondition;
  /**
   * The `Shape gates` level and, where the gates are on, the plan's two shape
   * letters. `{ gates: 'off' }` where the config reads `off`.
   */
  shape: ArmShape;
  /**
   * The arm the caller read from its own copy of the plan, as
   * {@link approvalArm} answered it there. `approve` refuses `arm-moved` where
   * the plan it is given, judged with `shape`, answers another arm.
   */
  arm: ApprovalArm;
}

/**
 * Whether a plan is in a state where Approve should be offered.
 *
 * Callable alone, because a board must know whether to offer the action before
 * anyone takes it. It is not a permission: {@link approve} re-checks, because a
 * caller that asked is indistinguishable from one that did not.
 *
 * @param plan - the plan to test.
 * @returns true when the mechanical gates would pass.
 */
export const approvable = (plan: TransitionPlan): boolean =>
  !isRefusal(approve(plan, { on: '', who: '', channel: '', people: [], shape: { gates: 'off' }, arm: approvalArm(plan, { gates: 'off' }) }));

/**
 * Decides the write that approving a plan calls for.
 *
 * Carries the mechanical refusals only — the state, the review channel and,
 * for a `design` plan whose slices name one spike branch, the two readings
 * that confirm its slices. A host-dependent check, such as whether the plan PR
 * merged, is supplied as a precondition reading rather than performed here.
 *
 * `approved` is not refused: it is the idempotent case, where a missing record
 * is still repairable.
 *
 * The `person` arm of {@link approvalArm} — `Review: in-session`, a Design
 * plan on any other channel but a ballot, and a `draft` or `design` plan whose
 * shape letters disagree under `Shape gates: disagree` or `all` — approves when `input.who` names a
 * handle `input.people` declares. An empty or whitespace `who` refuses `review-human`; a handle the
 * project never declared refuses `reviewer-undeclared`. The two are separate
 * reasons because they have separate repairs — name a reviewer, or declare the
 * one named.
 *
 * @param plan - the plan to approve.
 * @param input - the date, approver, channel and declared handles to record
 *   against, plus any readings.
 * A `draft` or `design` plan whose arm, read with `input.shape`, differs from
 * `input.arm` refuses `arm-moved`, and the detail names both arms. The check
 * runs before the review channel, so it outranks `review-human`. An `approved`
 * plan is not compared.
 *
 * @returns a decision carrying `approved` and its record, or a refusal naming
 *   the gate that fired: `state-terminal`, `state-unreadable`, `state-wrong`,
 *   `arm-moved`, `review-human`, `reviewer-undeclared`, `review-unrecognised`,
 *   `spike-unmerged`, `slices-unpushed` or `precondition-unmet`.
 *
 * A `design` plan whose `input.slices` name one spike branch refuses
 * `spike-unmerged` until `input.spikeMerged` is met, then `slices-unpushed`
 * until `input.slicesPushed` is met, whether or not it records `Spike
 * approved:`. A `draft` plan, an `approved` plan and a `design` plan with no
 * spike annotation, or with more than one, are not asked.
 */
export const approve = (plan: TransitionPlan, input: ApproveInput): TransitionResult => {
  switch (plan.phase) {
    case 'draft':
    case 'design':
    case 'approved':
      break;
    case 'delivered':
    case 'released':
      return refuse(
        plan.slug,
        'state-terminal',
        `plan '${plan.slug}' is already ${plan.phase} — nothing to approve.`,
      );
    case 'none':
      return refuse(
        plan.slug,
        'state-unreadable',
        `cannot read the state of '${plan.slug}' — refusing rather than guessing.`,
      );
    default:
      return refuse(
        plan.slug,
        'state-wrong',
        `plan '${plan.slug}' is in state '${plan.phase}' — only a Draft or Design plan can be approved.`,
      );
  }

  if (plan.phase !== 'approved') {
    const arm = approvalArm(plan, input.shape);
    if (arm !== input.arm) {
      return refuse(
        plan.slug,
        'arm-moved',
        `plan '${plan.slug}' moved under this approval: the caller's copy reads the '${input.arm}' arm, and the plan text the approval writes onto reads the '${arm}' arm. Pull the default branch and re-run.`,
      );
    }
  }

  // THE HEADING IS OWED BEFORE ANY AGENT STARTS, and it is asked here rather
  // than beside the preconditions because it is read from the plan itself: no
  // host answers it, and a `precondition-unmet` naming no branch gives the
  // operator nothing to repair.
  //
  // Asked before the review channel so an unnamed branch is reported on every
  // channel. A `Review: in-session` plan refuses `review-human` below, which
  // would otherwise hide the real defect from the operator who then approves
  // it by hand.
  const unnamed = unnamedBranches(input.slices ?? []);
  if (unnamed.length > 0) {
    return refuse(plan.slug, 'slice-unnamed', unnamedBranchDetail(plan.slug, unnamed));
  }

  switch (plan.review) {
    case 'pr':
    case 'none':
    case 'in-session': {
      // An approved plan keeps the shape it was approved with.
      const shape: ArmShape = plan.phase === 'approved' ? { gates: 'off' } : input.shape;
      if (approvalArm(plan, shape) !== 'person') break;
      const who = input.who.trim();
      if (who === '') {
        return refuse(plan.slug, 'review-human', personCauseDetail(plan.slug, personCause(plan, shape), shape));
      }
      if (!input.people.includes(who)) {
        return refuse(
          plan.slug,
          'reviewer-undeclared',
          `'${who}' is not a handle this project declares — add it to the 'People' config key, or name one it declares.`,
        );
      }
      break;
    }
    case 'ballot':
      return refuse(
        plan.slug,
        'review-human',
        `plan '${plan.slug}' declares 'Review: ballot' — the tally is the approval.`,
      );
    default:
      return refuse(
        plan.slug,
        'review-unrecognised',
        `plan '${plan.slug}' records an unrecognised 'Review:' answer ('${plan.review}'). Refusing rather than treating it as 'pr'.`,
      );
  }

  const unconfirmed = confirmRefusal({
    slug: plan.slug,
    phase: plan.phase,
    slices: input.slices ?? [],
    spikeMerged: input.spikeMerged,
    slicesPushed: input.slicesPushed,
  });
  if (unconfirmed) return refuse(plan.slug, unconfirmed.reason, unconfirmed.detail);

  const blocked = unmet(plan.slug, input.preconditions ?? []);
  if (blocked) return blocked;

  const written = plan.approvedRecord.trim();
  return {
    outcome: 'decided',
    slug: plan.slug,
    phase: 'approved',
    field: 'Approved',
    record: written === '' ? `${input.on}, ${input.who}, ${input.channel}` : written,
    alreadyRecorded: plan.phase === 'approved' && written !== '',
  };
};

/** What `needsDesign` needs beyond the plan. */
export interface NeedsDesignInput {
  /** The date to record, ISO-8601. */
  on: string;
  /** The person who moves the plan into Design. */
  who: string;
  /** The channel the move came through, `board` or `cli`. */
  channel: string;
}

/**
 * Decides the write that moving a Draft plan into Design calls for.
 *
 * Only a `draft` plan moves. Every other state refuses by name: `delivered` and
 * `released` as `state-terminal`, `none` as `state-unreadable`, and `design`,
 * `approved`, `rejected` and `superseded` as `state-wrong`. An empty `who`
 * refuses `review-human`, because a person makes this move.
 *
 * @param plan - the plan to move.
 * @param input - the date, person and channel to record.
 * @returns a decision carrying `design` and its `Design:` record, or a refusal
 *   naming the gate that fired: `state-terminal`, `state-unreadable`,
 *   `state-wrong` or `review-human`.
 */
export const needsDesign = (plan: TransitionPlan, input: NeedsDesignInput): TransitionResult => {
  switch (plan.phase) {
    case 'draft':
      break;
    case 'delivered':
    case 'released':
      return refuse(
        plan.slug,
        'state-terminal',
        `plan '${plan.slug}' is already ${plan.phase} — it cannot need design.`,
      );
    case 'none':
      return refuse(
        plan.slug,
        'state-unreadable',
        `cannot read the state of '${plan.slug}' — refusing rather than guessing.`,
      );
    default:
      return refuse(
        plan.slug,
        'state-wrong',
        `plan '${plan.slug}' is in state '${plan.phase}' — only a Draft plan can move to Design.`,
      );
  }

  const who = input.who.trim();
  if (who === '') {
    return refuse(
      plan.slug,
      'review-human',
      `a person moves '${plan.slug}' to Design — name them with --who.`,
    );
  }

  return {
    outcome: 'decided',
    slug: plan.slug,
    phase: 'design',
    field: 'Design',
    record: `${input.on}, ${who}, ${input.channel}`,
    alreadyRecorded: false,
  };
};

/** What `approveSpike` needs beyond the plan. */
export interface ApproveSpikeInput {
  /** The date to record, ISO-8601. */
  on: string;
  /** The handle to record as approver. */
  who: string;
  /** How the approval happened, e.g. `plan-PR #42 merged`. */
  channel: string;
  /** The handles the project declares, as the `People` config key spells them. */
  people: readonly string[];
  /** The plan's slices in document order, as the parser reported them. */
  slices: readonly SpikeSlice[];
  /** Readings an adapter measured, such as the plan PR's state. */
  preconditions?: readonly Precondition[];
}

/**
 * A spike approval that should be written: the record that dates it.
 *
 * The plan stays in `design`, so unlike {@link Decision} it carries no phase.
 */
export interface SpikeDecision {
  readonly outcome: 'decided';
  /** The plan to write to. */
  readonly slug: string;
  /** The `## Status` field the record belongs on. */
  readonly field: 'Spike approved';
  /** The record's value, without its `- **Field:** ` prefix. */
  readonly record: string;
  /** The spike branch the record licenses. */
  readonly branch: string;
}

/** What `approveSpike` answers: the write it decided on, or the gate that stopped it. */
export type SpikeResult = SpikeDecision | Refusal;

/**
 * Decides the write that approving a plan's spike alone calls for.
 *
 * Applies to a `design` plan with exactly one `<!-- spike -->` branch, which is
 * the only branch of the first slice, and no `Spike approved:` record. The
 * approver is a person on every review channel: `who` must name a handle
 * `people` declares, and {@link approvalArm} is not consulted.
 *
 * @param plan - the plan whose spike to approve.
 * @param input - the date, approver, channel, declared handles and slices.
 * @returns a decision carrying the record, or a refusal: `state-terminal`,
 *   `state-unreadable`, `state-wrong`, `spike-approved`, `spike-none`,
 *   `spike-not-first`, `review-unrecognised`, `review-human`,
 *   `reviewer-undeclared` or `precondition-unmet`.
 */
export const approveSpike = (plan: TransitionPlan, input: ApproveSpikeInput): SpikeResult => {
  switch (plan.phase) {
    case 'design':
      break;
    case 'none':
      return refuse(
        plan.slug,
        'state-unreadable',
        `cannot read the state of '${plan.slug}' — refusing rather than guessing.`,
      );
    default:
      return refuse(
        plan.slug,
        'state-wrong',
        `plan '${plan.slug}' is in state '${plan.phase}' — only a Design plan has a spike to approve.`,
      );
  }

  if (licensedSpike(plan.spikeApprovedRecord ?? '', input.slices).licensed) {
    return refuse(
      plan.slug,
      'spike-approved',
      `plan '${plan.slug}' already carries a 'Spike approved:' record that licenses its marked branch — nothing to approve.`,
    );
  }

  const marked = input.slices.reduce(
    (n, { branches }) => n + branches.filter((b) => b.spike === true).length,
    0,
  );
  const spike = spikeOf(input.slices);
  if (!spike) {
    return refuse(
      plan.slug,
      'spike-none',
      marked === 0
        ? `plan '${plan.slug}' marks no branch '<!-- spike -->' — there is no spike to approve.`
        : `plan '${plan.slug}' marks ${marked} branches '<!-- spike -->' — a plan names exactly one spike.`,
    );
  }
  if (spike.slice !== 0 || input.slices[0].branches.length !== 1) {
    return refuse(
      plan.slug,
      'spike-not-first',
      `the spike '${spike.branch}' must be the only branch of the first slice.`,
    );
  }

  switch (plan.review) {
    case 'pr':
    case 'none':
    case 'in-session':
    case 'ballot':
      break;
    default:
      return refuse(
        plan.slug,
        'review-unrecognised',
        `plan '${plan.slug}' records an unrecognised 'Review:' answer ('${plan.review}'). Refusing rather than treating it as 'pr'.`,
      );
  }

  const who = input.who.trim();
  if (who === '') {
    return refuse(
      plan.slug,
      'review-human',
      `a person approves the spike of '${plan.slug}' on every review channel. Name the reviewer with --who.`,
    );
  }
  if (!input.people.includes(who)) {
    return refuse(
      plan.slug,
      'reviewer-undeclared',
      `'${who}' is not a handle this project declares — add it to the 'People' config key, or name one it declares.`,
    );
  }

  const blocked = unmet(plan.slug, input.preconditions ?? []);
  if (blocked) return blocked;

  return {
    outcome: 'decided',
    slug: plan.slug,
    field: 'Spike approved',
    record: `${input.on}, ${who}, ${input.channel}, ${spike.branch}`,
    branch: spike.branch,
  };
};

/** What `deliver` needs beyond the plan. */
export interface DeliverInput {
  /** The date to record, ISO-8601. */
  on: string;
  /** Readings an adapter measured, such as whether every branch merged. */
  preconditions?: readonly Precondition[];
}

/**
 * Whether a plan is in a state where Deliver should be offered.
 *
 * Callable alone; {@link deliver} re-checks regardless.
 *
 * @param plan - the plan to test.
 * @returns true when the mechanical gates would pass.
 */
export const deliverable = (plan: TransitionPlan): boolean => !isRefusal(deliver(plan, { on: '' }));

/**
 * Decides the write that delivering a plan calls for.
 *
 * Whether the plan's branches have merged is a reading an adapter supplies:
 * merge state is resolved against a remote, which the domain cannot reach.
 *
 * `delivered` is not refused: it is the idempotent case.
 *
 * @param plan - the plan to deliver.
 * @param input - the date to record, plus any readings.
 * @returns a decision carrying `delivered` and its record, or a refusal naming
 *   the gate that fired: `state-terminal`, `state-too-early`,
 *   `state-unreadable`, `state-wrong` or `precondition-unmet`.
 */
export const deliver = (plan: TransitionPlan, input: DeliverInput): TransitionResult => {
  switch (plan.phase) {
    case 'approved':
    case 'delivered':
      break;
    case 'released':
      return refuse(
        plan.slug,
        'state-terminal',
        `plan '${plan.slug}' is already released — nothing to deliver.`,
      );
    case 'draft':
    case 'design':
      return refuse(
        plan.slug,
        'state-too-early',
        `plan '${plan.slug}' is still '${plan.phase}' — approve it first.`,
      );
    case 'none':
      return refuse(
        plan.slug,
        'state-unreadable',
        `cannot read the state of '${plan.slug}' — refusing rather than guessing.`,
      );
    default:
      return refuse(
        plan.slug,
        'state-wrong',
        `plan '${plan.slug}' is in state '${plan.phase}' — only an Approved plan can be delivered.`,
      );
  }

  const blocked = unmet(plan.slug, input.preconditions ?? []);
  if (blocked) return blocked;

  const written = plan.deliveredRecord.trim();
  return {
    outcome: 'decided',
    slug: plan.slug,
    phase: 'delivered',
    field: 'Delivered',
    record: written === '' ? input.on : written,
    alreadyRecorded: plan.phase === 'delivered' && written !== '',
  };
};

/** Whether a branch's remote ref exists, as `git ls-remote` answered. */
export type RefReading = 'present' | 'absent' | 'unknown';

/** Whether the host recorded a merge for a branch; `unknown` when it did not answer. */
export type MergeReading = 'merged' | 'not-merged' | 'unknown';

/** Whether the host lists a PR on the branch that closed unmerged. */
export type ClosedPrReading = 'yes' | 'no' | 'unknown';

/** What a caller measured about one non-deferred branch of a delivered plan. */
export interface BranchReading {
  branch: string;
  ref: RefReading;
  merged: MergeReading;
  closedUnmerged: ClosedPrReading;
}

/**
 * Whether a branch's work is lost, kept, or not known to be either.
 *
 * Only a branch whose ref is gone needs the host's answers: `merged` means the
 * work landed, and `not-merged` with no closed PR means the branch was never
 * pushed, so nothing was lost.
 *
 * @param reading - what the caller measured for the branch.
 * @returns `lost` for an absent ref, no merge and a closed unmerged PR;
 *   `unknown` where the origin or the host did not answer; otherwise `kept`.
 */
const branchFate = (reading: BranchReading): 'lost' | 'unknown' | 'kept' => {
  if (reading.ref === 'unknown') return 'unknown';
  if (reading.ref === 'present' || reading.merged === 'merged') return 'kept';
  if (reading.merged === 'unknown') return 'unknown';
  if (reading.closedUnmerged === 'unknown') return 'unknown';
  return reading.closedUnmerged === 'yes' ? 'lost' : 'kept';
};

/** What `undeliver` needs beyond the plan. */
export interface UndeliverInput {
  /** The date to record, ISO-8601. */
  on: string;
  /**
   * Why the delivery is being reversed.
   *
   * Required, and the field this verb exists for. A delivery that was recorded
   * and then withdrawn leaves two dated claims in one file, and the reason is
   * the only thing that tells a reader which one to believe.
   */
  why: string;
  /**
   * One reading per non-deferred branch of the plan. Absent or empty where the
   * plan names no branch.
   */
  branches?: readonly BranchReading[];
  /** Further readings an adapter measured. */
  preconditions?: readonly Precondition[];
}

/**
 * Whether a plan is in a state where Undeliver should be offered.
 *
 * Callable alone, because a board must know whether to offer the action before
 * anyone takes it. Tested with a placeholder reason, so it answers about the
 * state rather than the input.
 *
 * @param plan - the plan to test.
 * @returns true when the mechanical gates would pass.
 */
export const undeliverable = (plan: TransitionPlan): boolean =>
  !isRefusal(undeliver(plan, { on: '', why: 'placeholder' }));

/**
 * Decides the write that reversing a delivery calls for.
 *
 * THE ONE LIFECYCLE MOVE THAT RUNS BACKWARDS. Every other transition here
 * advances a plan or takes it out of the lifecycle; this returns a Delivered
 * plan to Approved so its remaining work can be built. It is `deliver`'s
 * inverse, and it is a separate verb rather than a flag on `deliver` for the
 * reason `notLeavable` gives about its own pair: the gates differ. `deliver`
 * refuses a Draft as too early; this refuses one as never delivered, which is a
 * different sentence about a different mistake.
 *
 * **IT IS NOT `reject`.** That verb writes the terminal `rejected` state — a
 * verdict that a plan will not be built — and refuses a delivered plan outright.
 * This one moves Delivered → Approved and keeps the plan live. The two share the
 * `Rejected:` record field because a plan file has one line for *somebody said
 * no, on this date, for this reason*, and both write it; they do not share a
 * state, and a caller reaching for the wrong one is refused by the other.
 *
 * **`released` IS TERMINAL HERE, AND THAT IS THE POINT.** A released plan's work
 * is tagged and published. Returning it to Approved would claim the release did
 * not happen, which no edit to a phase field can make true.
 *
 * **`refs-swept` MEANS LOST WORK AND NOTHING ELSE.** A ref that is gone is not
 * evidence of loss: the repository deletes a branch when its PR merges. The
 * caller supplies one {@link BranchReading} per non-deferred branch, and a
 * branch is lost only where its ref is absent, the host records no merge, and
 * the host lists a PR that closed unmerged. A merged branch, a never-pushed
 * branch and a present branch pass. Where the origin or the host did not
 * answer, the refusal is `refs-unknown`, whose text does not claim that a ref
 * was deleted.
 *
 * `approved` is not refused: it is the idempotent case, where a phase flipped
 * without its record is still repairable.
 *
 * @param plan - the plan whose delivery is being reversed.
 * @param input - the date and reason to record, plus any readings.
 * @returns a decision carrying `approved` and its `Rejected:` record, or a
 *   refusal naming the gate that fired: `state-terminal`, `state-too-early`,
 *   `state-wrong`, `state-unreadable`, `reason-missing`, `refs-swept`,
 *   `refs-unknown` or `precondition-unmet`.
 */
export const undeliver = (plan: TransitionPlan, input: UndeliverInput): TransitionResult => {
  switch (plan.phase) {
    case 'delivered':
    case 'approved':
      break;
    case 'released':
      return refuse(
        plan.slug,
        'state-terminal',
        `plan '${plan.slug}' is released — a tag is public and a published package cannot be recalled, so its delivery cannot be reversed. Write a new plan for what should change.`,
      );
    case 'draft':
    case 'design':
      return refuse(
        plan.slug,
        'state-too-early',
        `plan '${plan.slug}' is still '${plan.phase}' — it was never delivered, so there is no delivery to reverse.`,
      );
    case 'none':
      return refuse(
        plan.slug,
        'state-unreadable',
        `cannot read the state of '${plan.slug}' — refusing rather than guessing.`,
      );
    default:
      return refuse(
        plan.slug,
        'state-wrong',
        `plan '${plan.slug}' is in state '${plan.phase}' — it left the lifecycle, and only a Delivered plan has a delivery to reverse.`,
      );
  }

  const written = (plan.rejectedRecord ?? '').trim();
  const why = input.why.trim();
  // Asked only where a record would be written: a plan already carrying one is
  // being repaired, and its reason was recorded when the delivery was reversed.
  if (written === '' && why === '') {
    return refuse(
      plan.slug,
      'reason-missing',
      `plan '${plan.slug}' cannot have its delivery reversed without a reason — a plan that was delivered and then was not, with nothing saying why, is a file nobody can act on.`,
    );
  }

  const readings = input.branches ?? [];
  const lost = readings.filter((r) => branchFate(r) === 'lost').map((r) => r.branch);
  if (lost.length > 0) {
    return refuse(
      plan.slug,
      'refs-swept',
      `plan '${plan.slug}' has branches whose work is lost: ${lost.join(', ')} — no remote ref, no merged PR, and a PR that closed unmerged. Returning it to Approved would name work that no longer exists anywhere. Write a new plan for it.`,
    );
  }
  const unknown = readings.filter((r) => branchFate(r) === 'unknown').map((r) => r.branch);
  if (unknown.length > 0) {
    return refuse(
      plan.slug,
      'refs-unknown',
      `plan '${plan.slug}' has branches whose state could not be read: ${unknown.join(', ')} — the origin or the host did not answer. Retry when both answer.`,
    );
  }

  const blocked = unmet(plan.slug, input.preconditions ?? []);
  if (blocked) return blocked;

  return {
    outcome: 'decided',
    slug: plan.slug,
    phase: 'approved',
    field: 'Rejected',
    record: written === '' ? `${input.on}, ${why}` : written,
    alreadyRecorded: plan.phase === 'approved' && written !== '',
  };
};

/** What `release` needs beyond the plan. */
export interface ReleaseInput {
  /** The date to record, ISO-8601. */
  on: string;
  /** The version to record; normalized to the canonical `vN.N.N` spelling. */
  version: string;
  /** Readings an adapter measured, such as the sprint's Must items. */
  preconditions?: readonly Precondition[];
  /** Who is asking; neither an unattended caller nor fleetd itself finishes a release. */
  caller?: Caller;
}

/**
 * Whether a plan is in a state where Release should be offered.
 *
 * Callable alone; {@link release} re-checks regardless. Tested with a
 * placeholder version, so it answers about the state rather than the input.
 *
 * @param plan - the plan to test.
 * @returns true when the mechanical gates would pass.
 */
export const releasable = (plan: TransitionPlan): boolean =>
  !isRefusal(release(plan, { on: '', version: 'v0.0.0' }));

/**
 * Decides the write that releasing a plan calls for.
 *
 * The version is normalized through {@link normalizeVersion}, because both
 * spellings appear across the estate while every git tag carries the prefix.
 *
 * `released` is not refused: it is the idempotent case.
 *
 * @param plan - the plan to release.
 * @param input - the date and version to record, plus any readings.
 * @returns a decision carrying `released` and its record, or a refusal naming
 *   the gate that fired: `unattended`, `state-too-early`, `state-unreadable`,
 *   `state-wrong`, `version-missing` or `precondition-unmet`.
 */
export const release = (plan: TransitionPlan, input: ReleaseInput): TransitionResult => {
  // The caller gate. Checked before anything else, including the state switch:
  // neither an unattended process nor fleetd itself finishes a release, no
  // matter what the plan's own state would otherwise allow.
  if (input.caller === 'unattended' || input.caller === 'fleetd') {
    return refuse(
      plan.slug,
      'unattended',
      `plan '${plan.slug}' cannot be released by an unattended caller — a release needs a person, and fleetd gets no exception here.`,
    );
  }

  switch (plan.phase) {
    case 'delivered':
    case 'released':
      break;
    case 'draft':
    case 'design':
    case 'approved':
      return refuse(
        plan.slug,
        'state-too-early',
        `plan '${plan.slug}' is still '${plan.phase}' — deliver it first.`,
      );
    case 'none':
      return refuse(
        plan.slug,
        'state-unreadable',
        `cannot read the state of '${plan.slug}' — refusing rather than guessing.`,
      );
    default:
      return refuse(
        plan.slug,
        'state-wrong',
        `plan '${plan.slug}' is in state '${plan.phase}' — only a Delivered plan can be released.`,
      );
  }

  const written = plan.releasedRecord.trim();
  const version = normalizeVersion(input.version);
  // Asked only where a record would be written: a plan that already carries one
  // is being repaired, and its version was recorded when it released.
  if (written === '' && version === '') {
    return refuse(
      plan.slug,
      'version-missing',
      `plan '${plan.slug}' cannot be released without a version — a state with no version is a record nobody can resolve.`,
    );
  }

  const blocked = unmet(plan.slug, input.preconditions ?? []);
  if (blocked) return blocked;

  return {
    outcome: 'decided',
    slug: plan.slug,
    phase: 'released',
    field: 'Released',
    record: written === '' ? `${input.on}, ${version}` : written,
    alreadyRecorded: plan.phase === 'released' && written !== '',
  };
};

/**
 * The two states a plan ends in without shipping.
 *
 * They are separated from the three above because they answer a different
 * question. `approve`, `deliver` and `release` move a plan ALONG the lifecycle;
 * these two take it OUT of it, and the estate already reads them as one group:
 * `plot-reconcile-scan.sh:730` files both under the delivered index, and the
 * board drops both from its cards.
 *
 * **They are two verbs and not one with a flag.** `rejected` is a verdict —
 * somebody decided this will not be built, and the fact worth keeping is why.
 * `superseded` is a relation — another plan replaced this one, and the record
 * is worth nothing without naming which. A shared verb would have to make the
 * reason optional and the successor optional, and then neither is required.
 */

/**
 * Whether a plan is in a state that can leave the lifecycle, as a refusal.
 *
 * Shared by both verbs because both draw the line in the same place, and for
 * the same reason: work that shipped cannot be un-shipped by an edit to a
 * phase field. Where they differ is the state each treats as its own idempotent
 * case, which is why that state is the caller's parameter rather than a branch
 * here.
 *
 * @param plan - the plan to test.
 * @param idempotent - the state this verb writes, which it accepts as already
 *   written.
 * @param verb - the verb naming itself in the refusal.
 * @returns a refusal naming the gate that fired, or null when the state passes.
 */
const notLeavable = (
  plan: TransitionPlan,
  idempotent: Extract<PlanState, 'rejected' | 'superseded'>,
  verb: 'rejected' | 'superseded',
): Refusal | null => {
  switch (plan.phase) {
    case 'draft':
    case 'design':
    case 'approved':
      return null;
    case 'delivered':
    case 'released':
      return refuse(
        plan.slug,
        'state-terminal',
        `plan '${plan.slug}' is already ${plan.phase} — landed work cannot be ${verb}. Its record stands; write a new plan for what should change.`,
      );
    case 'none':
      return refuse(
        plan.slug,
        'state-unreadable',
        `cannot read the state of '${plan.slug}' — refusing rather than guessing.`,
      );
    case 'rejected':
    case 'superseded':
      return plan.phase === idempotent
        ? null
        : refuse(
            plan.slug,
            'state-wrong',
            `plan '${plan.slug}' is already ${plan.phase} — it left the lifecycle once and cannot leave it a second way.`,
          );
    default:
      return refuse(
        plan.slug,
        'state-wrong',
        `plan '${plan.slug}' is in state '${plan.phase}' — only a Draft, Design or Approved plan can be ${verb}.`,
      );
  }
};

/** What `reject` needs beyond the plan. */
export interface RejectInput {
  /** The date to record, ISO-8601. */
  on: string;
  /** The name to record as the person who decided. */
  who: string;
  /**
   * Why the plan will not be built.
   *
   * Required, and the field this verb exists for. Three of the six plans
   * carrying these states by hand record a date, a person and a channel and no
   * reason at all — which leaves a file saying somebody said no, and nothing an
   * author can act on.
   */
  why: string;
  /** Readings an adapter measured. */
  preconditions?: readonly Precondition[];
}

/**
 * Whether a plan is in a state where Reject should be offered.
 *
 * Callable alone; {@link reject} re-checks regardless. Tested with placeholder
 * values, so it answers about the state rather than the input.
 *
 * @param plan - the plan to test.
 * @returns true when the mechanical gates would pass.
 */
export const rejectable = (plan: TransitionPlan): boolean =>
  !isRefusal(reject(plan, { on: '', who: '', why: 'placeholder' }));

/**
 * Decides the write that rejecting a plan calls for.
 *
 * A rejection is a verdict: somebody decided the plan will not be built. The
 * record carries the date, the person and the reason, because a plan rejected
 * without a reason is a file nobody can act on.
 *
 * `rejected` is not refused: it is the idempotent case, where a state written
 * without its record is still repairable.
 *
 * @param plan - the plan to reject.
 * @param input - the date, decider and reason to record, plus any readings.
 * @returns a decision carrying `rejected` and its record, or a refusal naming
 *   the gate that fired: `state-terminal`, `state-unreadable`, `state-wrong`,
 *   `reason-missing` or `precondition-unmet`.
 */
export const reject = (plan: TransitionPlan, input: RejectInput): TransitionResult => {
  const blockedByState = notLeavable(plan, 'rejected', 'rejected');
  if (blockedByState) return blockedByState;

  const written = (plan.rejectedRecord ?? '').trim();
  const why = input.why.trim();
  // Asked only where a record would be written: a plan already carrying one is
  // being repaired, and its reason was recorded when it was rejected.
  if (written === '' && why === '') {
    return refuse(
      plan.slug,
      'reason-missing',
      `plan '${plan.slug}' cannot be rejected without a reason — a verdict nobody can act on is not one.`,
    );
  }

  const blocked = unmet(plan.slug, input.preconditions ?? []);
  if (blocked) return blocked;

  return {
    outcome: 'decided',
    slug: plan.slug,
    phase: 'rejected',
    field: 'Rejected',
    record: written === '' ? `${input.on}, ${input.who}, ${why}` : written,
    alreadyRecorded: plan.phase === 'rejected' && written !== '',
  };
};

/** What `supersede` needs beyond the plan. */
export interface SupersedeInput {
  /** The date to record, ISO-8601. */
  on: string;
  /**
   * The slug of the plan that replaces this one.
   *
   * Required, and the fact this verb exists for. It is what `moved:` already
   * carries at branch level, and a supersession that names no successor leaves
   * a reader with a plan that stopped and no way to find where the work went.
   */
  by: string;
  /** Whether the successor lives in another repository and was not checked: the record says `(unverified)`. */
  unverified?: boolean;
  /** Readings an adapter measured. */
  preconditions?: readonly Precondition[];
}

/**
 * Whether a plan is in a state where Supersede should be offered.
 *
 * Callable alone; {@link supersede} re-checks regardless. Tested with a
 * placeholder successor, so it answers about the state rather than the input.
 *
 * @param plan - the plan to test.
 * @returns true when the mechanical gates would pass.
 */
export const supersedable = (plan: TransitionPlan): boolean =>
  !isRefusal(supersede(plan, { on: '', by: 'placeholder' }));

/**
 * Decides the write that superseding a plan calls for.
 *
 * A supersession is a relation, not a verdict: another plan replaced this one,
 * and the record names which. The successor is not checked to exist — that is a
 * reading an adapter supplies, because resolving a slug needs a plan store the
 * domain cannot reach.
 *
 * `superseded` is not refused: it is the idempotent case.
 *
 * @param plan - the plan to supersede.
 * @param input - the date and the replacing plan's slug, plus any readings.
 * @returns a decision carrying `superseded` and its record, or a refusal naming
 *   the gate that fired: `state-terminal`, `state-unreadable`, `state-wrong`,
 *   `successor-missing` or `precondition-unmet`.
 */
export const supersede = (plan: TransitionPlan, input: SupersedeInput): TransitionResult => {
  const blockedByState = notLeavable(plan, 'superseded', 'superseded');
  if (blockedByState) return blockedByState;

  const written = (plan.supersededRecord ?? '').trim();
  const by = input.by.trim();
  // Asked only where a record would be written, as `release` asks for its
  // version: a plan already carrying one recorded its successor at the time.
  if (written === '' && by === '') {
    return refuse(
      plan.slug,
      'successor-missing',
      `plan '${plan.slug}' cannot be superseded without naming the plan that replaces it — a supersession with no successor loses the work.`,
    );
  }

  const blocked = unmet(plan.slug, input.preconditions ?? []);
  if (blocked) return blocked;

  return {
    outcome: 'decided',
    slug: plan.slug,
    phase: 'superseded',
    field: 'Superseded',
    record: written === '' ? `${input.on}, by \`${by}\`${input.unverified === true ? ' (unverified)' : ''}` : written,
    alreadyRecorded: plan.phase === 'superseded' && written !== '',
  };
};
