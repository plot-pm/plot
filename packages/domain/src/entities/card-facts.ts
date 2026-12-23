import { z } from 'zod';

import { ChecksSchema, MergeabilitySchema } from './pr.ts';
import { SprintStateSchema } from './sprint.ts';
import { StoryStatusSchema } from './story.ts';
import { TokenCountsSchema } from './token-counts.ts';
import { PlanStatusSchema, PlanTypeSchema } from '../rules/phase.ts';
import type { HostReach } from '../rules/branch-state.ts';
import type { ShapeRefusal } from '../rules/shape-refusal.ts';
import type { ShapeLetter } from '../rules/plan-shape.ts';
import type { SpikeUnlicensed } from '../rules/spike.ts';
import type { SpikeCardState } from '../rules/spike-confirm.ts';
import type { TicketLane } from '../rules/ticket-lane.ts';
import type { Verification } from '../rules/verification-record.ts';
import type { PlanState } from '../transitions/plan.ts';
import type { StoryStanding } from '../transitions/story.ts';

export type { SpikeCardState, SpikeUnlicensed };

/** Holds only when `A` and `B` are the same type; a mismatch fails to compile. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same = <A, B>(proof: Same<A, B>): Same<A, B> => proof;

/** The kind of board item a card describes. */
// plot-state: classification — which item a card is about; an item never becomes another kind.
export const CardKindSchema = z.enum(['ticket', 'story', 'plan']);
export type CardKind = z.infer<typeof CardKindSchema>;

/** Why a fact was not read: {@link HostReach} without `ok`. */
// plot-state: reading — why one read went unanswered on one board build; the next build asks again.
export const UnknownReachSchema = z.enum(['unasked', 'throttled', 'secondary', 'failed']);
export type UnknownReach = z.infer<typeof UnknownReachSchema>;
same<UnknownReach, Exclude<HostReach, 'ok'>>(true);

/** {@link TicketLane} as a schema. */
// plot-state: reading — the lane a ticket rendered in on one board build, re-derived every build.
const TicketLaneSchema = z.enum(['open', 'in-progress', 'done', 'hidden']);
same<z.infer<typeof TicketLaneSchema>, TicketLane>(true);

/** {@link PlanState} without `none`, as a schema: the `State:` a plan file writes. */
// plot-state: reading — the State: line one board build read from a plan file; transitions/plan.ts orders it.
export const PlanStateSchema = z.enum(['draft', 'design', 'approved', 'delivered', 'released', 'rejected', 'superseded']);
same<z.infer<typeof PlanStateSchema>, Exclude<PlanState, 'none'>>(true);

/** {@link SpikeCardState} as a schema. */
// plot-state: reading — where a Design plan stands against its spike; every board build re-reads it.
export const SpikeCardStateSchema = z.enum(['spike-not-approved', 'spike-approved', 'spike-merged']);
same<z.infer<typeof SpikeCardStateSchema>, SpikeCardState>(true);

/** {@link SpikeUnlicensed} as a schema. */
// plot-state: reading — why a Design plan's spike record licenses no branch; every board build re-reads it.
export const SpikeUnlicensedSchema = z.enum([
  'spike-record-absent', 'spike-record-branchless', 'spike-record-unparseable', 'spike-none', 'spike-marker-moved', 'spike-branch-renamed',
]);
same<z.infer<typeof SpikeUnlicensedSchema>, SpikeUnlicensed>(true);

/** {@link StoryStanding} as a schema. */
// plot-state: reading — the standing a story's plans prove on one board build, re-derived every build.
const StoryStandingSchema = z.enum([...StoryStatusSchema.options, 'archived']);
same<z.infer<typeof StoryStandingSchema>, StoryStanding>(true);

/**
 * Another board item a card points at, with the phase of the kind it points at.
 */
export const RefSchema = z.discriminatedUnion('kind', [
  /** `lane: null` names a ticket by key alone, as the item that names it reads it; its `title` is then the key. */
  z.object({ kind: z.literal('ticket'), key: z.string(), title: z.string(), lane: TicketLaneSchema.nullable() }),
  /** `status: null` names a story no story file exists for; its `title` is then the slug. */
  z.object({
    kind: z.literal('story'), slug: z.string(), title: z.string(), status: StoryStatusSchema.nullable(), archived: z.boolean(),
  }),
  /** `key` is the plan's first ticket key, as its `issue:` names it; `null` where it names none. */
  z.object({ kind: z.literal('plan'), slug: z.string(), key: z.string().nullable(), title: z.string(), status: PlanStatusSchema }),
  /** `state: null` names a sprint no sprint file exists for; its `title` is then the slug. */
  /** `release` is the sprint's `Release:`, verbatim; `null` where it names none. */
  z.object({
    kind: z.literal('sprint'), slug: z.string(), title: z.string(), state: SprintStateSchema.nullable(),
    release: z.string().nullable(),
  }),
  z.object({ kind: z.literal('slice'), plan: z.string(), branch: z.string(), pr: z.number().nullable() }),
]);
export type Ref = z.infer<typeof RefSchema>;

/**
 * A fact that was read, or the reason it was not.
 *
 * @param value - the schema of the read value.
 * @returns `{ value }` or `{ unknown: <reach> }`.
 */
export const knownSchema = <T extends z.ZodType>(value: T) =>
  z.union([z.object({ value }).strict(), z.object({ unknown: UnknownReachSchema }).strict()]);
/** A fact that was read, or the reason it was not. */
export type Known<T> = { value: T } | { unknown: UnknownReach };

/** An action a card can offer. */
// plot-state: classification — the kinds of action a card offers; none is a step towards another.
export const ActionKindSchema = z.enum([
  'create-plan', 'create-story', 'add-plan',
  'needs-design', 'interrogate', 'approve', 'approve-spike', 'confirm-slices',
  'start-work', 'deliver', 'supersede',
]);
export type ActionKind = z.infer<typeof ActionKindSchema>;

/**
 * An item's own state, in its kind's vocabulary: a ticket's lane, a story's
 * status, a plan's `State:`.
 */
export const ItemStateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ticket'), lane: TicketLaneSchema }),
  z.object({ kind: z.literal('story'), status: StoryStatusSchema }),
  z.object({ kind: z.literal('plan'), state: PlanStateSchema }),
]);
export type ItemState = z.infer<typeof ItemStateSchema>;

/** A lineage relation an unread fact can name. */
// plot-state: classification — which relation a reason names; one relation never becomes another.
const LineageRelationSchema = z.enum(['plans', 'stories']);

/** What a progress count counts. */
// plot-state: classification — the unit a count is in; a count never changes unit.
const WorkUnitSchema = z.enum(['slices', 'plans']);

/** What happened at an item's `ownership.since` date. */
// plot-state: classification — which record dated the item; each kind of item has its own.
const SinceEventSchema = z.enum(['opened', 'updated', 'transitioned']);

/** The shape refusal `approve` would answer, in its order. */
// plot-state: classification — which shape refusal holds; one refusal never becomes another.
const ShapeRefusalSchema = z.enum([
  'shape-gates-unrecognised', 'shape-juror-ambiguous', 'shape-juror-unreadable', 'shape-h',
  'shape-i-slices', 'shape-slice-letter-on-i', 'shape-slice-letter-invalid', 'shape-slice-exception-not-first',
]);
same<z.infer<typeof ShapeRefusalSchema>, ShapeRefusal>(true);

/** Why a plan's shape owes a person. */
// plot-state: classification — which shape fact owes a person; one cause never becomes the other.
const ShapePersonCauseSchema = z.enum(['shape-disagree', 'shape-o']);

/** A plan's shape letter. */
// plot-state: classification — which shape a plan or its juror names; one letter never becomes another.
const ShapeLetterSchema = z.enum(['V', 'A', 'H', 'I', 'O']);
same<z.infer<typeof ShapeLetterSchema>, ShapeLetter>(true);

/** Why an action is disabled. */
export const ReasonSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('action-unavailable'), action: ActionKindSchema }),
  z.object({ kind: z.literal('awaiting-fleet-scan') }),
  z.object({ kind: z.literal('nothing-eligible'), waitsOn: z.array(RefSchema) }),
  z.object({ kind: z.literal('awaits-spike'), spike: RefSchema }),
  /** The plan's state does not allow the action; `state` is `null` where the state could not be read. */
  z.object({ kind: z.literal('plan-state'), state: PlanStateSchema.nullable() }),
  /**
   * `approve` refuses the plan's shape: the refusal, the plan's slug, and the
   * `Shape gates` word verbatim for `shape-gates-unrecognised` (`null` for every
   * other refusal).
   */
  z.object({
    kind: z.literal('shape-refused'), refusal: ShapeRefusalSchema, slug: z.string(), value: z.string().nullable(),
  }),
  /**
   * The plan's shape owes a person: the cause, the author and juror letters
   * (`null` where none was read), and the plan's slug for the approve command.
   */
  z.object({
    kind: z.literal('shape-person'), cause: ShapePersonCauseSchema,
    author: ShapeLetterSchema.nullable(), juror: ShapeLetterSchema.nullable(), slug: z.string(),
  }),
  z.object({ kind: z.literal('linked-from-many-stories'), stories: z.array(RefSchema) }),
  z.object({
    kind: z.literal('lineage-unknown'), relation: LineageRelationSchema, reach: UnknownReachSchema,
  }),
]);
export type Reason = z.infer<typeof ReasonSchema>;

/**
 * One action. `reason` is non-null exactly when `enabled` is false; the schema
 * refuses either half alone.
 */
export const ActionSchema = z
  .object({ action: ActionKindSchema, enabled: z.boolean(), reason: ReasonSchema.nullable() })
  .refine((a) => a.enabled === (a.reason === null), { message: 'reason is set exactly when enabled is false' });
export type Action = z.infer<typeof ActionSchema>;

/** Something about the item a reader should notice before anything else. */
export const AlertSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('status-behind'), proven: StoryStandingSchema }),
  z.object({ kind: z.literal('issue-link-unreadable'), value: z.string().max(120) }),
  /** `commits` is `null` where the unpushed commits were not counted. */
  z.object({ kind: z.literal('not-pushed'), commits: z.number().nullable() }),
]);
export type Alert = z.infer<typeof AlertSchema>;

/** {@link Verification} as a schema. */
// plot-state: reading — what a Delivered plan's verification record answered on one board build.
const VerificationSchema = z.enum(['unverified', 'supported', 'refuted', 'stale']);
same<z.infer<typeof VerificationSchema>, Verification>(true);

/** A Delivered plan's verification: its state and the refuted claims it holds. */
export const VerificationReadingSchema = z.object({ state: VerificationSchema, refuted: z.number() });
export type VerificationReading = z.infer<typeof VerificationReadingSchema>;

/**
 * A Delivered plan's refuted badge: `counted` draws the number of refuted
 * claims, `uncounted` draws a badge with no number, and `none` draws no badge.
 */
// plot-state: classification — how one card draws its refuted badge, re-derived from the record every build.
export const RefutedBadgeKindSchema = z.enum(['none', 'counted', 'uncounted']);
export type RefutedBadgeKind = z.infer<typeof RefutedBadgeKindSchema>;

/** A Delivered plan's verification on its card: the reading and the kind of its refuted badge. */
export const VerificationFactSchema = VerificationReadingSchema.extend({ badge: RefutedBadgeKindSchema });
export type VerificationFact = z.infer<typeof VerificationFactSchema>;

/**
 * The plan that replaces a Superseded plan, as its `Superseded:` record names
 * it: `id` is a slug, or `owner/repo:slug` for a plan in another repository,
 * and `unverified` holds where the record says no plan file was read for it.
 */
export const SuccessorFactSchema = z.object({ id: z.string(), unverified: z.boolean() });
export type SuccessorFact = z.infer<typeof SuccessorFactSchema>;

/**
 * What a plan's slices cost on this machine: the four counters summed over the
 * measured slices (`null` where none was), and how many slices were measured,
 * held nothing, or could not be read.
 */
export const CostReadingSchema = z.object({
  tokens: TokenCountsSchema.nullable(),
  measured: z.number(),
  absent: z.number(),
  unreadable: z.number(),
  fromRuns: z.number(),
  slices: z.number(),
});
export type CostReading = z.infer<typeof CostReadingSchema>;

/** Why a PR's checks were not read on this pass: `skipped` until a later pass, `broken` lookup. */
// plot-state: reading — what one pass's checks lookup did with this PR; the next pass reads it again.
export const ChecksLookupSchema = z.enum(['skipped', 'broken']);

/**
 * One pull request of an item, with its own build reading, whether it merges
 * cleanly, and what this pass's checks lookup did (`null` where it ran).
 */
export const CardPrSchema = z.object({
  number: z.number(),
  branch: z.string(),
  checks: ChecksSchema,
  mergeable: MergeabilitySchema,
  checksLookup: ChecksLookupSchema.nullable(),
});
export type CardPrFact = z.infer<typeof CardPrSchema>;

/**
 * The pull request a slice branch carries: the one the plan records for it
 * (`recorded: true`), or an open one whose head is the branch while the plan
 * records none (`recorded: false`).
 */
export const SlicePrSchema = z.object({
  branch: z.string(),
  number: z.number(),
  recorded: z.boolean(),
});
export type SlicePrFact = z.infer<typeof SlicePrSchema>;

/**
 * What is true about one board item, in five facets: `identity` (what it is),
 * `lineage` (what it is part of), `progress` (how far it is), `next` (what can
 * be done now) and `ownership` (whose, since when).
 *
 * Holds no generated words. Its string fields are identifiers, ISO dates and
 * content copied verbatim from the item (`title`, `summary`, `value`).
 */
export const CardFactsSchema = z.object({
  identity: z.object({
    kind: CardKindSchema,
    id: z.string(),
    key: z.string().nullable(),
    title: z.string(),
    summary: z.string().max(280).nullable(),
    type: PlanTypeSchema.nullable(),
    opens: RefSchema,
    alerts: z.array(AlertSchema),
  }),
  lineage: z.object({
    tickets: knownSchema(z.array(RefSchema)),
    stories: knownSchema(z.array(RefSchema)),
    plans: knownSchema(z.array(RefSchema)),
    sprints: knownSchema(z.array(RefSchema)),
  }),
  /** Always present: every item has a state. */
  progress: z
    .object({
      state: knownSchema(ItemStateSchema),
      work: z
        .object({ unit: WorkUnitSchema, done: knownSchema(z.number()), total: z.number() })
        .nullable(),
      prs: knownSchema(z.array(CardPrSchema)),
      /**
       * Each slice's pull request, from `unrecordedSlicePrs`. Absent where the
       * board read no PR rows, and on every kind but a plan: absent means the
       * board did not find out, never that no slice has a PR.
       */
      slicePrs: z.array(SlicePrSchema).optional(),
      design: z.object({
        rounds: z.number().nullable(),
        spike: SpikeCardStateSchema.nullable(),
        /** Why the spike record licenses no branch, on `spike-not-approved`; null otherwise, and null never means licensed. */
        spikeUnlicensed: SpikeUnlicensedSchema.nullable(),
      }).nullable(),
      verification: VerificationFactSchema.nullable(),
      /** The plan that replaces this one; `null` where no `Superseded:` record names one, and on every other kind. */
      successor: SuccessorFactSchema.nullable(),
      cost: knownSchema(CostReadingSchema),
    }),
  /**
   * At most one primary action, enabled or not, then the secondaries. A
   * secondary the item's own state disables is omitted; one the board's
   * configuration refuses stays, disabled with `action-unavailable`.
   */
  next: z.object({
    primary: ActionSchema.nullable(),
    secondary: z.array(ActionSchema),
  }),
  ownership: z.object({
    /** Handles resolved through `People`; `{ value: [] }` is read and unassigned. */
    assignees: knownSchema(z.array(z.string())),
    /**
     * Where the assignees come from: the item's own assignment (`assigned`),
     * the newest `Started:` record and its ISO date (`started`), or the
     * declared git author of the commit that added a plan file (`authored`),
     * which names who wrote the plan and not who took the work up; `null`
     * where nobody is assigned or the assignees could not be read.
     */
    assignedFrom: z.discriminatedUnion('source', [
      z.object({ source: z.literal('assigned') }),
      z.object({ source: z.literal('started'), at: z.string() }),
      z.object({ source: z.literal('authored') }),
    ]).nullable(),
    since: z.object({ at: z.string(), event: SinceEventSchema }).nullable(),
    source: z.union([RefSchema, z.object({ path: z.string() })]),
    /**
     * The `owner/repo` of the `Plan source` config key's repository, where the
     * plan was read from that clone; absent for a plan of this repository and
     * for every plan where no `Plan source` is declared. It names where the
     * plan lives, not the board's read provenance.
     */
    planningRepo: z.string().optional(),
  }),
});
export type CardFacts = z.infer<typeof CardFactsSchema>;
