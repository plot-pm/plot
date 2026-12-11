import { z } from 'zod';
import {
  SliceVerdictSchema,
  BranchStateSchema,
  WorkerStateSchema,
  WorkerActivitySchema,
  LivenessBasisSchema,
  PlanSchema,
  FindingSchema,
  FleetReadingSchema,
  MonitorNameSchema,
  BOARD_PHASES,
  BRIEF_WRITER_STATES,
  SprintStateSchema,
  ChecksSchema,
  MergeabilitySchema,
  DefaultBranchReadingSchema,
  ReleaseHoldViewSchema,
  CardControlsSchema,
  HeadroomSchema,
  RELEASE_BRANCH,
  type Phase,
  type SprintState,
} from '@plot-pm/domain';
import { MainRunBlockedReadingSchema } from '@plot-pm/domain/entities/main-run-blocking';
import { AgentStateSchema, AgentIdentitySchema, type AgentState, type AgentIdentity } from '@plot-pm/fleet/shared/agent-wire';
import { CardFactsSchema, knownSchema, PlanStateSchema, RefSchema } from '@plot-pm/domain/entities/card-facts';

/**
 * The contract between Plot's plan-format helper (`plot-plan-meta.sh`) and the
 * board. `plot-plan-meta.sh` is the ONE parser of plan files; the board
 * consumes its JSON-lines output and never parses a plan itself. Zod validates
 * at that boundary — everything downstream is typed.
 */

/**
 * Rewrites a `waves` key to `slices` on one object, so both wire spellings
 * parse to the same shape.
 *
 * The board renamed its `Wave` to `Slice` and its payloads followed. A running
 * client and a freshly deployed server therefore disagree for one deploy, and
 * `plot-plan-meta.sh` — a separate process on its own release cadence —
 * still emits `waves` indefinitely. Emitting `slices` while accepting `waves`
 * is what makes both survivable. Used as a `z.preprocess` step, so it runs
 * before validation and Zod still reports a malformed value under whichever
 * key carried it.
 *
 * The twin of `readEitherSpelling` in `@plot-pm/domain`
 * (`entities/fleet.ts`), which does the same for the scan's plan documents.
 * Duplicated rather than shared: that one is not exported, and the domain must
 * not gain an export whose only caller is the board's contract.
 *
 * @param value The raw object about to be validated. Anything that is not a
 *   plain object — including `null` and arrays — is returned untouched, so the
 *   schema behind it reports the type error rather than this function.
 * @returns `value` unchanged when it already has `slices` or has neither key;
 *   otherwise a copy with `waves` renamed to `slices`.
 */
const readEitherSpelling = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const object = value as Record<string, unknown>;
  if ('slices' in object || !('waves' in object)) return value;
  const { waves, ...rest } = object;
  return { ...rest, slices: waves };
};

// ─── Helper output: one JSON object per plan file ────────────────────────────

/** Raw record emitted by `plot-plan-meta.sh` (one JSON line per plan). */
export const PlanMetaSchema = z.preprocess(readEitherSpelling, z.object({
  file: z.string(),
  format: z.string(),
  /** Normalized, lowercase: draft|approved|delivered|released|rejected|… */
  phase: z.string(),
  type: z.string().default(''),
  title: z.string().default(''),
  sprint: z.string().default(''),
  story: z.string().default(''),
  assignee: z.string().default(''),
  branches: z.array(z.string()).default([]),
  /**
   * Branches grouped into slices by `### ` subheading under `## Branches`, in
   * document order. A slice is eligible once every non-deferred branch in every
   * prior slice is merged — that arithmetic lives in `plot-fleet-scan.sh`, not
   * here; the board only renders what the helper reports.
   *
   * `claimed` is a REFLECTION of a claim, not the claim itself: a worker takes
   * a branch by pushing its ref (atomic), then writes this annotation for
   * humans and the board. Where the two disagree, git wins.
   *
   * Defaults to empty so output from a pre-slice `plot-plan-meta.sh` still
   * validates. `branches` above stays the complete flat set — never derive one
   * from the other at this layer.
   */
  slices: z.array(z.object({
    name: z.string().default(''),
    branches: z.array(z.object({
      branch: z.string(),
      deferred: z.boolean().default(false),
      /**
       * WHY the branch was deferred — the sentence after the colon in
       * `<!-- deferred: ... -->`, as the plan wrote it.
       *
       * The flag said a branch would not be built and the reason stayed in the
       * plan file, so a row could show `deferred` beside `no commits` and never
       * say the first was the cause of the second.
       *
       * `''` means TWO different things and the flag separates them: not
       * deferred at all, or deferred with nothing recorded (the bare
       * `<!-- deferred -->`). Read `deferred` first.
       *
       * Defaulted, so output from a `plot-plan-meta.sh` predating the field
       * still validates.
       */
      deferred_reason: z.string().default(''),
      claimed: z.string().default(''),
      /**
       * Whether the branch line carries `<!-- spike -->`: the slice a person
       * approves and dispatches alone. Defaulted, so output from a parser
       * predating the annotation still validates; `false` here means the parser
       * reported no annotation, not that the plan was checked and has none.
       */
      spike: z.boolean().default(false),
      /**
       * The commits the slice line names as its completion: `abc1234`, or
       * `owner/repo@abc1234` for another repository. Defaulted to `[]`, so
       * output from a parser predating the annotation still validates.
       */
      commits: z.array(z.string()).default([]),
      /**
       * The branch's first claim line, verbatim from the plan's text. The
       * parser does not emit it: the board attaches it after the parse.
       * Absent where the plan text was not read.
       */
      line: z.string().optional(),
    })).default([]),
  })).default([]),
  prs: z.array(z.number()).default([]),
  /**
   * The tracker issues the plan's `Issue:` field names, as the parser emits
   * them: a number for a GitHub `#N`, a string for a Jira or Linear key.
   */
  issues: z.array(z.union([z.number(), z.string()])).default([]),
  /**
   * The plan's recorded answer to *how is approval given* — `pr`, `in-session`,
   * `ballot`, … — absent (`NONE`) on pre-Plot-2 plans.
   *
   * ITS SINGLE INTERNAL USE IS THE WHOLE OF ITS CONTRACT, and this comment is
   * that contract stated. `planStatus` reads it once, at the draft-side split:
   * `review === 'pr'` is the channel that leaves a plan PR to observe, so a
   * draft plan on it is `open` (out for approval) and one on any other channel
   * is `draft`. Nothing else reads it and nothing renders it — the *word*
   * `in-session` never reaches a row, only the `open`/`draft` decision it
   * drives. That is deliberate: the board groups by `phase`, and the channel is
   * an input to one derived status, not a fact a card surfaces on its own.
   *
   * `impl` — the plan's *where implementation happens* answer — was the twin of
   * this field and was REMOVED 2026-08-26: the parser emitted it, the schema
   * declared it, and no producer, consumer or renderer ever read it. A field
   * declared and read nowhere is the defect `setup-names-an-unread-key` (PR
   * #452) warns users about, and the rule this plan settles — *no field joins
   * the schema without a consumer* — run backwards. Zod strips the key the
   * parser still emits; nothing downstream referenced it.
   */
  review: z.string().default('NONE'),
  /**
   * The Design transition record as written — a date, who, and what was done.
   *
   * Empty on a plan that never entered Design, which is most of them: Design is
   * an optional phase between Draft and Approved. Defaulted so a plan written
   * before the phase existed still parses. It is the clock the Design column
   * sorts by — an approved plan has an `Approved:` date, but a plan *in* Design
   * has only this one, so `phaseDateOf` reads it rather than `approved_raw`.
   */
  design_raw: z.string().default(''),
  /** The `Spike approved:` record as written; `''` until a person approves the spike. */
  spike_approved_raw: z.string().default(''),
  /** Whether `## Status` says `Tracer: yes`. Defaulted so an older parser's output validates. */
  tracer: z.boolean().default(false),
  approved_raw: z.string().default(''),
  // Empty until /plot-release records it. Defaulted so a plan written
  // before the field existed still parses — the board must never fail on
  // an old plan file.
  released_raw: z.string().default(''),
  /**
   * The delivery record as written — a date, usually bare.
   *
   * NOT the same statement as `phase: 'delivered'`. A plan can carry the phase
   * with this left empty (`reconcile-scan-accuracy.md` does today), which is a
   * bookkeeping fault rather than a delivery at an unknown time. Anything
   * needing a DATE must read this and treat "" as absent — never fall back to
   * the phase, and never to now.
   */
  delivered_raw: z.string().default(''),
  /** The `Verified:` record as written; `''` where the plan has none. */
  verified_raw: z.string().default(''),
  started_raw: z.array(z.string()).default([]),
  /**
   * How many rounds of `/plot:challenge-the-plan` this plan has been through.
   *
   * OPTIONAL, and never defaulted to 0 — that is the whole design of the field.
   * `0 rounds` reads as *interrogated and found nothing*; a missing block means
   * *nobody has looked*. Those want opposite reactions from a reader, so the
   * two must not render alike. Same rule, and the same reason, as `claimed` and
   * `eligible` on `SliceSummarySchema`.
   *
   * `plot-plan-meta.sh` omits the key entirely rather than sending a sentinel,
   * so `undefined` here is the parser's own answer and not a decoding artifact.
   * A plan whose metadata block is malformed reports it the same way.
   */
  rounds: z.number().optional(),
  /**
   * A non-claim list item in a `## Slices`/`## Branches`/`## Waves` section
   * that names a branch-prefixed token no claim reads — a foreign-repository
   * branch cited in prose rather than claimed, or a backticked branch with no
   * PR yet. Defaulted, so output from a parser predating the field still
   * validates. No board code reads this field today; it exists to feed
   * `plot-reconcile-scan.sh` section 24c.
   */
  unread_branch_items: z.array(z.object({
    wave: z.string().default(''),
    branch: z.string(),
    line: z.string(),
  })).default([]),
  error: z.string().optional(),
}));
export type PlanMeta = z.infer<typeof PlanMetaSchema>;

// ─── Board output: what GET /api/board returns ───────────────────────────────

// THE PHASES ARE A DOMAIN CONCEPT, RE-EXPORTED HERE. They were declared in this
// file and in `domain/entities/workflow.ts` byte-identically, while `schema.ts`
// already re-exported `toBoardPhase` from the domain — the board imported the
// function and hand-copied the values it operates on.
//
// `PHASE_LEADERSHIP` travels with them, icon included: who leads Discovery
// against who leads Testing is a fact about how a team works, and the icon is
// how that leader is named without colour.
export { PHASE_LEADERSHIP } from '@plot-pm/domain';
export { BOARD_PHASES };
export type { Phase };
export type { PhaseLeadership } from '@plot-pm/domain';

/**
 * Sprint lifecycle phases (parsed from sprint files, not plan files).
 *
 * Derived from the domain's `SprintStateSchema` rather than declared. This line
 * held the same four by hand from 2026-07 until 2026-09-06, the last hand-copy
 * of a state list left in this file after `BOARD_PHASES` and `STORY_LIFECYCLE`
 * went the same way.
 *
 * `SprintPhase` keeps the board's name for the domain's `SprintState`: the two
 * spell one list, and the alias stays because the board's payload field is
 * `phase`.
 */
export const SPRINT_PHASES = SprintStateSchema.options;
export type SprintPhase = SprintState;
export { SprintStateSchema, StoryStatusSchema } from '@plot-pm/domain';

/**
 * Story lifecycle statuses (from story-tracking front matter).
 *
 * Re-exported from `@plot-pm/domain` rather than declared. This line held the
 * same six by hand as `STORY_STATUSES`, importing nothing, from 2026-07 until
 * 2026-09-05 — and the duplicate is the dangerous half of the drift, because
 * two lists that agree look correct right up to the edit that separates them.
 *
 * It carries the DOMAIN'S name rather than the board's old one. A renaming
 * re-export of a name nothing collides with is the residue
 * `scripts/count-domain-aliases.sh` holds at zero, and one spelling is what
 * this file exists to restore.
 */
export { STORY_LIFECYCLE } from '@plot-pm/domain';
export type { StoryStatus, StoryStanding } from '@plot-pm/domain';

/**
 * The open questions a plan carries, from `planOpenQuestions`. Absent where the plan
 * has neither an `### Open Questions` nor an `## Open Points` heading: absent is not 0.
 */
export const OpenQuestionsSchema = z.object({
  count: z.number().int().nonnegative().default(0),
  first: z.string().nullable().default(null),
});

/**
 * Slice state condensed to the numbers a board tile can show — from TWO sources,
 * deliberately, and the split is the whole point.
 *
 * `waves`, `branches` and `deferred` are plan-derived: they say how the plan is
 * shaped, they are true whether or not git can be read, and they keep rendering
 * when the fleet cache is cold.
 *
 * `claimed` and `eligible` are git-derived, read from the fleet pulse — because
 * a claim is a pushed ref, never a note in a file. They are OPTIONAL for the
 * reason this schema exists at all: `claimed: 0` and "no pulse has landed yet"
 * must not render identically. A card built without a pulse omits them, and the
 * tile shows nothing rather than a zero it cannot stand behind.
 */
export const SliceSummarySchema = z.preprocess(readEitherSpelling, z.object({
  slices: z.number(),
  /** Non-deferred branches only — deferred work is not outstanding. */
  branches: z.number(),
  /** Branches whose git state is `claimed`. Absent when there is no pulse. */
  claimed: z.number().optional(),
  /** Open branches in an eligible slice — startable now. Absent without a pulse. */
  eligible: z.number().optional(),
  deferred: z.number(),
}));
export type SliceSummary = z.infer<typeof SliceSummarySchema>;

/**
 * A pull request as a card names it: the number the plan wrote down, the link
 * the HOST gave us for it, and what the host said about its build.
 *
 * `url` is empty whenever the board does not know one — the PR data has not
 * landed yet, or the host CLI reported none. The board never fills that gap:
 * nothing under `packages/board/src` may learn that a PR number plus a repo
 * makes a github.com address, because the same arithmetic produces a confidently
 * wrong link for GitHub Enterprise or a self-hosted Bitbucket. An empty `url`
 * renders as plain text, exactly as Bitbucket's `checks:"unknown"` renders as
 * unavailable rather than green.
 */
export const CardPrSchema = z.object({
  number: z.number(),
  url: z.string().default(''),
  /**
   * The PR's checks page on the host, from the PR's own `url`; `''` where the
   * URL is unknown or the host has no checks page of its own.
   */
  checksUrl: z.string().default(''),
  /**
   * The build, summarized onto this PR — the five states of `ChecksSchema`.
   *
   * `none` AND `unknown` ARE DIFFERENT ANSWERS AND MUST NOT RENDER THE SAME.
   * `none` means this PR has no CI; `unknown` means the board could not find
   * out. On a GitHub repo the difference is academic. On a Jenkins team, where
   * `runs()` reaches `gh` alone, EVERY PR is `unknown` — and until 2026-09-07
   * this field did not exist, so the board showed what looked like a fleet with
   * no CI at all.
   *
   * The reading was already fetched and already held: `plot-host.sh pr-list
   * --rich` branches on backend and Jenkins to produce it and `fleet.ts`'s
   * `PrRecord` carries it. It was computed at four layers and dropped at this
   * one.
   *
   * What a reader SEES for each state is not decided here. `checksVerdict` in
   * the domain owns the label, the sentence and the prominence, so the pairing
   * is asserted in a unit test rather than re-derived in a component.
   *
   * Defaults to `unknown` so an older payload still validates, and because
   * unknown is the honest answer for one that predates the field — absent is
   * not clean, the rule every other reading on this contract obeys.
   */
  checks: ChecksSchema.default('unknown'),
  /**
   * Whether the branch merges cleanly — the reading that DISAMBIGUATES `checks`,
   * and which therefore travels with it rather than beside it.
   *
   * GitHub starts no workflow for a PR that does not merge, so a conflicting PR
   * reports an empty rollup: `checks: 'none'`, indistinguishable from a bot PR
   * whose run waits for a human to approve it (`fleet.ts`'s `PrRecord` records
   * the same reason). Carrying `checks` without this ships a known ambiguity.
   *
   * Defaults to `unknown` — every host that cannot answer, and every payload
   * written before the field existed. A consumer must not read it as clean.
   */
  mergeable: MergeabilitySchema.default('unknown'),
  /**
   * The author's handle as the host spells it — GitHub's login, Bitbucket's
   * `nickname` — for `ownership` in the domain to compare with the reader.
   *
   * `''` means the owner is unknown: the host did not answer, or the server
   * predates the field. The client casts rather than parses, so an older
   * server also delivers `undefined`, and a consumer reads both as unknown.
   */
  author: z.string().default(''),
  /**
   * The commit at the branch's head when the host was last asked.
   *
   * `.optional()`, NEVER `.default('')`: absent means *the server that wrote
   * this payload predates the field*, not *no commit*. A reader that treated
   * `''` as a real head would render a badge with nothing to show.
   */
  headSha: z.string().optional(),
  /**
   * The commit the checks ran against — see `ChecksReadings.checksSha` in the
   * domain for why this travels separately from `headSha`.
   *
   * `.optional()` for the same reason: absent means *no commit binding was
   * reported* (every host before v4 wrote no such field; Jenkins never will),
   * and `checksVerdict` renders that absence as its own sentence rather than
   * as `headSha` under another name.
   */
  checksSha: z.string().optional(),
  /**
   * `'skipped'` where the lookup cap left this row out — never named for a
   * sha lookup this pass. `'broken'` where the row WAS named and the lookup
   * then broke early (Jenkins unreachable mid-pass) — a different fact, kept
   * distinct rather than collapsed into `'skipped'`. Neither is where Jenkins
   * itself answered. See `PrIndexRowSchema.checksLookup` in the domain.
   *
   * `.optional()` for the same reason as `checksSha`: absent means *no such
   * signal was reported* (every host before v5 wrote no such field; GitHub
   * and Bitbucket without Jenkins never will), never *Jenkins answered*.
   */
  // plot-state: reading — what one pass's Jenkins lookup did with this row,
  //                       not an order either value passes through. Re-read
  //                       fresh every pass; a row named 'broken' this pass may
  //                       be 'skipped' or absent the next.
  checksLookup: z.enum(['skipped', 'broken']).optional(),
});
export type CardPr = z.infer<typeof CardPrSchema>;

/**
 * A plan's MEASURED status — the fact its branches make true, beside `phase`,
 * the DECISION a human writes into the file.
 *
 * `phase` and `status` answer two different questions with two different owners,
 * and conflating them is the defect this field exists to end:
 *
 * |            | measurement (`status`) | decision (`phase`)     |
 * |------------|------------------------|------------------------|
 * | written by | nobody — derived       | a human, via a command |
 * | changes    | every scan             | at a lifecycle event   |
 * | storage    | none; re-derived       | recorded in the plan   |
 * | wrong by   | a stale scan           | nobody running the cmd |
 *
 * `status` is DERIVED EVERY SCAN and STORED NOWHERE, exactly like a slice's
 * `verdict`. Storing it would create a second source of truth for something git
 * already answers, and it could go stale — the failure `phase` has and this
 * field exists to compensate for, not to reproduce. Nothing new is written to
 * disk: `plot-plan-meta.sh` is untouched and no plan file gains a field.
 *
 * The eight, and what each is measured from (`planStatus` in `board.ts`):
 *
 * | value         | means                                    | measured from            |
 * |---------------|------------------------------------------|--------------------------|
 * | `draft`       | created; discovery is going on           | phase draft, no plan PR  |
 * | `open`        | discovery done; out for approval         | phase draft, `Review: pr`|
 * | `approved`    | development possible, not started        | phase approved, no start |
 * | `in-progress` | implementation under way                 | ≥1 `Started:` or a claim |
 * | `deliverable` | all slices merged; ready for /plot-deliver| every slice complete, still approved |
 * | `delivered`   | reviewed and /plot-deliver was called    | phase delivered          |
 * | `released`    | released — terminal                      | phase released           |
 * | `withdrawn`   | nobody intends to build it — terminal    | phase rejected or superseded |
 *
 * `withdrawn` COVERS TWO PHASES because a reader acts on them identically: a
 * rejected plan and a superseded one are both work that will not happen. They
 * fell through to `draft`/`open` until 2026-09-17, so the estate counter
 * reported them as outstanding. A withdrawn plan renders NO CARD —
 * `toBoardPhase` answers null — so only the counter was wrong, which is why it
 * survived: nothing on the board looked out of place.
 *
 * `deliverable` IS THE VALUE THAT EARNS THE FIELD: the measurement has arrived
 * and the decision has not. It is a queue of decisions waiting for a person,
 * and it is what DONE holds and the plan row's `Deliver` action appears on.
 *
 * `reviewing` is DELIBERATELY ABSENT — a branch under review is implementation
 * in flight, and `in-progress` already says so. Naming it would split one answer
 * into two consumers must both handle, and would need a per-branch host call the
 * scan avoids.
 *
 * **`status: deliverable` MUST NEVER SATISFY A GATE.** The release gate reads
 * `phase` and must continue to: a release is a decision, and gating it on a
 * measurement would let work ship that nobody signed off. That `deliverable` and
 * `phase: approved` are independently observable is what keeps a measurement
 * from becoming a commitment.
 */
export const PlanStatusSchema = z.enum([
  'draft', 'open', 'approved', 'in-progress', 'deliverable', 'proven', 'delivered', 'released', 'withdrawn',
]);
export type PlanStatus = z.infer<typeof PlanStatusSchema>;

/**
 * The four token counters, as a card carries them.
 *
 * FOUR KEYS, AND THE KEY SET IS THE CONTRACT. They are kept apart rather than
 * pre-summed because cache reads measured 99.36% of a naive four-counter total,
 * so a fifth summed field would be a cache-read count wearing a cost's name.
 * `.strict()` is what makes that a gate rather than a hope.
 *
 * Declared here rather than imported from `@plot-pm/domain` for the reason this
 * file declares every wire shape it describes: the contract is bundled INTO the
 * artifacts, and a wire type that drifts from the domain's is caught by the
 * board's own tests rather than by a type alias nobody reads.
 */
export const TokenCountsSchema = z
  .object({
    inputTokens: z.number(),
    outputTokens: z.number(),
    cacheCreationTokens: z.number(),
    cacheReadTokens: z.number(),
  })
  .strict();

export const CardSchema = z.object({
  slug: z.string(),
  title: z.string(),
  type: z.string(),
  /** A phase name from the board's own column list — the declared map decides which. */
  phase: z.string(),
  sprint: z.string().optional(),
  story: z.string().optional(),
  assignee: z.string().optional(),
  /** The git author of the commit that first added the plan file. */
  author: z.string().optional(),
  /** The name from the plan's `approved_raw` record's second field. */
  approver: z.string().optional(),
  /**
   * Approved cards only: true once the plan has a `Started:` record —
   * the board's Ready (approved, idle) vs In-progress split.
   */
  started: z.boolean().optional(),
  /**
   * Rounds of `/plot:challenge-the-plan` this plan has been through, from the
   * metadata block the skill writes into the plan file.
   *
   * OPTIONAL for the reason stated on `PlanMetaSchema.rounds`: absent means no
   * interrogation is recorded, and it must not arrive as 0. A card carrying
   * `undefined` shows no badge at all.
   *
   * Carried on the CARD only. The agent row deliberately does not gain it: a row
   * is a statement about one branch, and most rows name a plan whose design
   * phase closed long ago — attaching a design-time count to all of them would
   * be the crowding this board keeps removing. Same split as `sliceSummary`,
   * which is card-only for the same reason.
   */
  rounds: z.number().optional(),
  /**
   * The verification state of a Delivered plan, decided by the domain's
   * `verificationOf`. ATTACHED ONLY TO A DELIVERED PLAN: a card in any other
   * phase has no record to read, and `unverified` is not a statement about it.
   * `refuted` is the count of refuted claim lines the reader could parse; a line
   * it cannot parse is left out of the count, never guessed. `badge` is the
   * card's badge text from the domain's `refutedBadge`, `''` for no badge.
   * A Delivered plan whose delivery commit could not be read carries none.
   */
  verification: z.object({
    state: z.enum(['unverified', 'supported', 'refuted', 'stale']),
    refuted: z.number(),
    badge: z.string().default(''),
  }).optional(),
  /**
   * The issue ids the `Claim-<n> refuted` lines of the plan's `## Verification`
   * section name, in file order, from the same `refutedClaims` reading as
   * `verification`. `[]` wherever `verification` is absent, and for a refuted
   * line that names no issue.
   */
  refutedIssues: z.array(z.string()).default([]),
  /**
   * What this plan's slices cost, summed over the ones measured on THIS
   * machine, with the unmeasured ones counted beside the sum.
   *
   * OPTIONAL, AND ABSENT IS NOT ZERO — the rule the rollup carries all the way
   * up. `planSpend` returns `tokens: null` rather than a zeroed record because
   * "`reduce(…, 0)` over nothing is correct arithmetic and a lie", and a card
   * built by a server too old to have looked is a third state again. A payload
   * without this field renders exactly as it does today.
   *
   * `absent` AND `unreadable` ARE TWO COUNTS AND NEVER ONE. A branch nobody
   * measured here and a record that could not be read are different facts, and
   * collapsing them is the failure this repo has shipped twice.
   *
   * FOUR COUNTERS AND NO FIFTH. Cache reads measured 99.36% of a naive
   * four-counter total, so a summed figure would be a cache-read count wearing
   * a cost's name. The key set IS the contract and a test asserts it here
   * rather than by reading the DOM — a fifth field sitting unrendered in the
   * payload passes every DOM test.
   *
   * Carried on the CARD only, the same split as `rounds` and `sliceSummary`: a
   * row is a statement about one branch, and a plan-level rollup on every row
   * would be the crowding this board keeps removing.
   *
   * The sum is biased LOW for a `command` slice, and that is a known property
   * rather than a defect here: its one seal line is written at
   * `seal_declaration`, so a worker killed by the `Worker bound` never reaches
   * the write site and the most expensive runs record nothing. An SDK slice
   * does not carry this bias the same way — each run appends its own line as
   * it ends, so a run killed mid-flight still has every PRIOR run's line in
   * the sum; only that one run's cost is missing, not the slice's whole
   * history.
   */
  cost: z
    .object({
      /** The four counters summed over the measured slices; null where none were. */
      tokens: TokenCountsSchema.nullable(),
      /** How many of the plan's slices carried a record here. */
      measured: z.number(),
      /** How many were read and hold nothing — another machine, or the bound path. */
      absent: z.number(),
      /** How many could not be read at all. */
      unreadable: z.number(),
      /**
       * How many measured slices carry SDK run lines, which count subagents
       * and compaction where a seal line does not. Optional: a server older
       * than the run line sends none.
       */
      fromRuns: z.number().optional(),
      /** How many slices the plan names — the denominator a reader needs. */
      slices: z.number(),
    })
    .optional(),
  /** Repo-relative path, e.g. docs/plans/2026-07-12-kanban-board-v1.md */
  path: z.string(),
  /**
   * The plan's pull requests, in the order `plot-plan-meta.sh` reports them
   * (sorted, unique). Defaults to empty — a plan that names none is the common
   * case, not a degraded one.
   */
  prs: z.array(CardPrSchema).default([]),
  /**
   * Glanceable slice state for a card: how many slices, how much outstanding
   * work, how much of it is taken, and how much could be started now.
   * Deliberately a summary rather than the nested `waves` structure — a tile
   * answers "how much is left and is anyone on it?", not "which branch sits in
   * which slice".
   *
   * Optional: pre-slice plans and older helper output produce cards without it.
   * Present for single-slice plans too — "is anyone working on this?" is the same
   * question whether a plan has one branch or nine.
   */
  sliceSummary: SliceSummarySchema.optional(),
  /** The plan's open questions; absent where it names no such heading. Carried on the card as `rounds` is. */
  openQuestions: OpenQuestionsSchema.optional(),
  /**
   * Where this plan's branches are checked out on THIS machine — one entry per
   * branch that has a local worktree, in the pulse's own order.
   *
   * Present for CLEAN worktrees too, unlike the group lift a dirty one produces.
   * That is the one place the clean/dirty distinction goes the other way, and it
   * is consistent: dirtiness is evidence of *work*, presence is evidence of
   * *location*, and this answers location — *where did I put this*.
   *
   * In the MODAL rather than on a row or a tile. A row is a triage line and is
   * already full; a filesystem path is what you want once you have stopped
   * triaging and decided to go look.
   *
   * Empty (and so absent from the card) wherever this machine has no worktree —
   * a modal opened on a teammate's laptop shows no path rather than one that
   * does not exist there. Same rule as `local_dirty`, and the reason both can be
   * added without weakening refs-as-truth.
   */
  worktrees: z.array(z.object({ branch: z.string(), path: z.string() })).optional(),
  /**
   * Whether a dispatcher log exists for this plan — `plot-dispatch-<slug>.log`
   * beside the repo, written the first time anyone clicks Start work on it.
   *
   * A PRESENCE BIT, never the contents: the log's body travels only on demand
   * through `/api/dispatch-log`, and this is one `stat` per card so the row's
   * `...` menu can offer a `Status` entry *whenever a dispatcher log exists* and
   * omit it otherwise. Same discipline as `worktrees` above — the pulse reports
   * that a thing exists and where, never what is in it.
   *
   * Optional and defaulted false: an older server that never looked, and a plan
   * nobody has dispatched, both read as *no log* — which is the honest answer,
   * and the one that leaves the entry off the menu.
   */
  hasDispatchLog: z.boolean().optional(),
  /**
   * Whether this plan is DELIVERABLE — every non-deferred branch merged, and the
   * plan not yet delivered. The affordance signal the Deliver control reads.
   *
   * **A measurement, not a decision.** *Every slice being complete is a
   * measurement; delivering is a decision* (`docs/board-domain-model.md`). This
   * bit says the measurement holds — the code has landed and git can prove it —
   * and nothing more: reaching it flips no phase and writes no `Delivered:`
   * record. Delivering stays a person's click on the control this gates.
   *
   * Set ONLY on a card the server auto-bumped from Development into Testing
   * because `allSlicesMerged` held (see `buildBoard`). An already-`delivered`
   * plan also lands in Testing, and it deliberately does NOT carry this — its
   * decision was already made, so the control it would gate must not appear.
   * That asymmetry is the whole reason this is its own bit rather than
   * `phase === 'Testing'`.
   *
   * Optional and absent-when-false, the discipline of `worktrees`/`hasDispatchLog`
   * above: a plan that is not deliverable, and an older server that never looked,
   * both read as *not deliverable* — which leaves the control off either way.
   */
  deliverable: z.boolean().optional(),
  /**
   * The plan's MEASURED status — one of the seven {@link PlanStatus} values,
   * derived every scan from this plan's slices and stored nowhere.
   *
   * The GENERALISATION of `deliverable` above, not a replacement for it. That
   * boolean names one of these seven states (`deliverable`); this names which
   * one the plan is IN, so `deliverable === (status === 'deliverable' || status === 'proven')` by
   * construction — the Deliver control can read the one word the button's rule
   * needs (*offer Deliver where `status === 'deliverable'`*) instead of a fifth
   * place re-deriving *is this plan done?*.
   *
   * A MEASUREMENT beside `phase`, the plan's DECISION. The two are independently
   * observable on purpose: a `deliverable` plan reports `phase: Testing`-adjacent
   * nothing — its `phase` is still Approved — which is the gap a person acts
   * from and the reason `status: deliverable` must never satisfy a gate.
   *
   * Optional and defaulted, the discipline every derived card field follows: an
   * older server that never computed it, and this field's absence, read the same
   * — `approved` is the honest floor for a card that reached the board at all,
   * since a plan the mapper drops (rejected/unknown) never becomes a card.
   */
  status: PlanStatusSchema.optional(),
  /**
   * The controls this card offers, decided server-side by the domain's
   * `cardControls` from the plan's state, status and `Started:` record. The wire
   * carries the answered booleans, never the raw state, so the client makes no
   * state-versus-phase judgment of its own. Each one answers whether the card
   * renders the control, not whether the command succeeds.
   */
  controls: CardControlsSchema,
  /**
   * The date belonging to THIS card's phase, as `YYYY-MM-DD` — or "" where the
   * plan records none.
   *
   * One field rather than four, and that is the point: a `Released` card is
   * recent by its **release** date and a `Testing` card by its **delivery**
   * date, so "how recent is this card" has a different answer per column. The
   * server picks the right record once (see `phaseDateOf`) and the client sorts
   * on the answer — otherwise every consumer would carry its own copy of the
   * phase→record mapping, and a column would quietly sort by the wrong clock.
   *
   * Deliberately NOT a fallback chain down to the filename's date prefix. That
   * prefix is when the plan was *written*, which for the thirteen plans in
   * `Released` today is months away from when they shipped — a plausible-looking
   * order that is simply a different question's answer. "" is the honest reply,
   * and a card carrying it sorts last rather than sorting wrong.
   *
   * A DATE, not a timestamp: `Released: 2026-08-16, v2.3.0` is the finest
   * resolution Plot records, so several cards share a day and their relative
   * order within it is undefined. Sorting must therefore be stable — see
   * `truncateColumn`.
   *
   * Defaulted so output from an older server still validates; such a board
   * truncates by the order cards arrive in, which is worse than by date and far
   * better than failing to parse.
   */
  phaseDate: z.string().default(''),
  /**
   * Whether this plan exists ONLY in the board's working tree — the ref the
   * plan estate was read from does not carry it.
   *
   * The board reads plans from `origin/<default>`, so a card is normally a
   * statement about what EVERYONE can see. This one is not: it was written on
   * this machine and not yet pushed, and the marker says exactly that rather
   * than letting a local file wear the authority of a shared one. The rule it
   * belongs to runs in ONE direction — the working tree may ADD a plan the ref
   * lacks, never override one it has — so a card carrying this flag is by
   * construction a plan the ref has never seen, and a plan in both is the ref's
   * and unmarked.
   *
   * DECLARED HERE OR IT DOES NOT EXIST. The client CASTS the payload rather
   * than parsing it, so a field this schema does not name arrives `undefined`
   * in the renderer no matter what the server sent — two defects in this repo
   * came from exactly that. The declaration is what makes the marker reachable.
   *
   * EXPECTED TO LOOK UNUSED, and that is recorded so it is not deleted as dead
   * code: the board's dedicated checkout holds zero local-only plans (measured
   * 2026-08-27) because nobody authors there. It fires in an AUTHORING
   * checkout, which is an equally real place to run `pnpm board`.
   *
   * Optional and absent-when-false, the discipline every derived card field
   * here follows: a pushed plan and an older server that never looked both read
   * as *not local*, which renders nothing either way.
   */
  notPushed: z.boolean().optional(),
  /**
   * The tracker keys the plan answers, as strings without `#` — `"1089"`,
   * `"EWZKUS-3430"`. The plan row prints them before its slug.
   */
  issues: z.array(z.string()).default([]),
  /**
   * What is true about this plan in the card grammar's five facets, from the
   * domain's `planCardFacts`. The card renders from these; the fields above stay
   * for the filters, swimlanes, modal and menus that still read them.
   */
  facts: CardFactsSchema,
});
export type Card = z.infer<typeof CardSchema>;

/**
 * WHERE THE PLAN ESTATE WAS READ FROM — the provenance of every card above.
 *
 * The board reads plans and sprints from a git ref rather than from its own
 * checkout, because a checkout is current only as often as a human remembers to
 * pull: the board's drifted 16 commits in about an hour on 2026-08-27, and two
 * operator reports that hour (a badge on the wrong phase, a Deliver button
 * refusing a finished plan) were both this and neither said so.
 *
 * `ref` and `resolved` are kept APART rather than collapsed into one nullable
 * string. A reader meeting an empty board needs to know WHICH ref could not be
 * resolved — `origin/main` in a repo with no remote is a different situation
 * from a typo'd default branch, and both are different from a ref that resolved
 * and simply holds no plans yet.
 */
export const PlanSourceSchema = z.object({
  /** The ref the plans were read from, e.g. `origin/main`. */
  ref: z.string().default(''),
  /**
   * Whether that ref could be resolved at all.
   *
   * FALSE IS NOT AN ERROR, and must not be rendered as one: a repo with no
   * remote is a legitimate deployment, and the honest answer there is that the
   * board can report no shared plan estate — never a checkout quietly promoted
   * into the ref's place, which is the defect this whole field exists to make
   * visible.
   */
  resolved: z.boolean().default(false),
  /**
   * How many plans came from the working tree because the ref lacked them —
   * the cards carrying {@link CardSchema.notPushed}.
   *
   * Zero in the board's dedicated checkout, by measurement rather than by
   * accident. It is a COUNT rather than a flag so a reader can tell one
   * unpushed plan from a checkout the ref knows nothing about.
   */
  localOnly: z.number().default(0),
  /**
   * How far the board's own CHECKOUT sits behind {@link PlanSourceSchema.ref},
   * in commits — or null where there is no upstream to measure against.
   *
   * A DIAGNOSTIC, NOT A CORRECTNESS FIELD, and the distinction is worth stating
   * because this field's own plan was written before it was true. The board
   * reads plan content from the ref, so a stale checkout can no longer produce
   * a wrong badge or a wrong Deliver refusal — the defect of 2026-08-27 is
   * fixed upstream of this number. What remains is that the drift was
   * INVISIBLE: 16 commits in about an hour, and twice that day an operator met
   * a wrong render with nothing on screen to explain it. This is the sentence
   * that would have made those diagnoses immediate rather than hour-long.
   *
   * NULL IS *CANNOT SAY*, AND IT IS NOT ZERO. The two are a single `rev-list`
   * apart and mean opposite things: a detached HEAD parked at the ref's tip
   * answers `HEAD..origin/main` with 0, which reads as *up to date* while being
   * a measurement nobody could take. Absent is not false — the rule
   * `plot-board-probe.sh` applies to `auth`, `readRef` applies to its sha, and
   * this applies to its count.
   *
   * ZERO IS A REAL ANSWER and renders as SILENCE. A current checkout is the
   * normal state; a permanent ornament reading `0 behind` is noise that teaches
   * a reader to stop looking, which is how the next 16-commit drift goes
   * unnoticed. The signal must be the exception — the same reason `localOnly`
   * above says nothing at zero.
   *
   * A LOWER BOUND, deliberately. It is measured against the already-fetched
   * mirror rather than the host: the fleet scan fetches on its own timer and
   * this code must not join the network to the request path. So the true drift
   * may be larger — and a lower bound above zero is the whole signal.
   */
  behind: z.number().nullable().default(null),
});
export type PlanSource = z.infer<typeof PlanSourceSchema>;

export const ColumnSchema = z.object({
  /** The declared phase name; the board's columns are the plan phases of the `Workflow phases` map. */
  phase: z.string(),
  /** Who leads the phase; `null` for a name outside the five defaults. */
  leadership: z.object({ icon: z.string(), who: z.string() }).nullable().default(null),
  /** The phase's own name for a default phase, `'neutral'` otherwise. */
  accent: z.string().default('neutral'),
  /** Whether the column shows the delivery checklist. */
  checklist: z.boolean().default(false),
  /** Whether the phase holds `plan:released` alone; the Planning tab hides it unless `?released=1`. */
  releasedOnly: z.boolean().default(false),
  cards: z.array(CardSchema),
});
export type Column = z.infer<typeof ColumnSchema>;

/**
 * One plan a sprint names, read from a `- [ ] [slug]` / `- [x] [slug]` line.
 *
 * `tier` is the MoSCoW section the line sits under. `deferred` is carried as a
 * tier of its own — a `### Deferred` item is in the file and is NOT a commitment,
 * so the consumer can exclude it from counts while the list stays faithful.
 *
 * `known` says whether the slug names a plan the board actually found. A sprint
 * can list a plan since renamed or deleted; that member is REPORTED (`known:
 * false`), never dropped, so the sprint's own scope stays knowable. The flag is
 * set by `collectSprints`, which sees the plan estate; `parseSprintFile` reading
 * the file alone cannot tell, so it emits `known: true`.
 */
export const SprintMemberSchema = z.object({
  /** The plan slug, or `''` for a bare item that names no plan. */
  slug: z.string(),
  /**
   * The line's own text, after the checkbox and any `[slug]`.
   *
   * **A BARE MEMBER HAS NO SLUG TO RENDER**, so without this it arrives as an
   * empty row. Carried for every member rather than only the bare ones: a field
   * present on some members and absent on others is one every reader must test
   * before using. The client CASTS this payload and never parses it, so a Zod
   * default would not reach it — the server fills it in.
   */
  text: z.string().default(''),
  tier: z.enum(['must', 'should', 'could', 'deferred']),
  /** `- [x]` vs `- [ ]`. A ticked item is still a member. */
  checked: z.boolean(),
  known: z.boolean().default(true),
});
export type SprintMember = z.infer<typeof SprintMemberSchema>;

export const SprintCardSchema = z.object({
  slug: z.string(),
  title: z.string(),
  phase: z.string(),
  /**
   * The sprint's target release — the `- **Release:** x.y.z` record from its
   * `## Status` section, or "" where the file names none.
   *
   * "" rather than a placeholder, deliberately: the Agents-tab control renders
   * the release beside the sprint's name and reads NOTHING where it is absent,
   * because *"→ —"* is noise and *absent is not false*. Defaults to "" so a
   * sprint file predating a `Release:` line — or a hand-built SprintCard — still
   * validates.
   */
  release: z.string().default(''),
  /**
   * The sprint goal — the bold statement from `## Sprint Goal`, or "" where
   * the section is absent. This is the one-liner that answers "what are we
   * trying to achieve?"
   */
  goal: z.string().default(''),
  /**
   * Sprint start date — `- **Start:** YYYY-MM-DD` from `## Status`, or "".
   */
  start: z.string().default(''),
  /**
   * Sprint end date — `- **End:** YYYY-MM-DD` from `## Status`, or "".
   */
  end: z.string().default(''),
  /** The sprint's `- **Owner:**` handle as written, or "". */
  ownerHandle: z.string().default(''),
  /**
   * Where the sprint sits against its own dates — `rules/timebox.ts`'s answer,
   * computed on the server against the day the board was generated.
   *
   * A DERIVED VIEW STATE, decided in the domain rather than in the card.
   * CLAUDE.md: *"a view state that cannot be asserted without a browser is a
   * domain property that has not been extracted yet."* The card chooses a
   * colour from this word and renders {@link SprintCardSchema.shape.timeboxLabel};
   * it compares no dates.
   *
   * `none` where the file named no usable date, which is the default so a
   * sprint file predating the fields — or a hand-built SprintCard — still
   * validates.
   */
  timebox: z.enum(['none', 'upcoming', 'running', 'late']).default('none'),
  /**
   * The timebox as the card prints it — `''` where there is nothing to print.
   *
   * Carried rather than formatted in the card for the same reason as
   * {@link SprintCardSchema.shape.timebox}: the wording of *"3 days late"* is a
   * fact about the sprint, and asserting it should not need a browser.
   */
  timeboxLabel: z.string().default(''),
  /**
   * The plans the sprint names, one per distinct slug. A slug sliced across
   * several slices lists once here (first, highest tier wins). Defaults to `[]`
   * so a sprint file with no member list — or a hand-built SprintCard — is valid.
   */
  members: z.array(SprintMemberSchema).default([]),
});
export type SprintCard = z.infer<typeof SprintCardSchema>;

// ─── Discovery tab: strategic layer above plans ─────────────────────────────────

/**
 * A plan referenced from a story card — the subset of plan metadata needed for
 * the Discovery tab's expandable plan list.
 */
export const StoryPlanRefSchema = z.object({
  slug: z.string(),
  title: z.string(),
  phase: z.string(),
  /** Empty where the plan names no sprint. */
  sprint: z.string().default(''),
});
export type StoryPlanRef = z.infer<typeof StoryPlanRefSchema>;

/**
 * A sprint referenced from a story card — which sprints contain this story's
 * plans, with a count per sprint.
 */
export const SprintRefSchema = z.object({
  slug: z.string(),
  planCount: z.number(),
});
export type SprintRef = z.infer<typeof SprintRefSchema>;

/**
 * A story card for the Discovery tab — the strategic layer above plans.
 *
 * Stories are themes that span multiple plans and answer "why are we doing all
 * this?" Each story directory under `docs/stories/` contains a `STORY-*.md`
 * file with objectives, decisions, open points and session logs.
 */
/**
 * Input type for StoryCard — the minimal fields the existing `parseStoryFile`
 * function provides. New fields added by this schema are optional with defaults,
 * so backward compatibility is preserved until the Backend slice populates them.
 */
export const StoryCardSchema = z.object({
  slug: z.string(),
  title: z.string(),
  /**
   * Story status from frontmatter: draft, active, done, or archived.
   *
   * Unlike plan phases, story statuses are manually maintained by authors.
   * Holds the standing its plans prove (`derivedStanding`); `declaredStatus`
   * holds what the file writes.
   *
   * Typed as string rather than enum so the existing `collectStories` function
   * continues to work — the Backend slice (`feature/story-file-parsing`) will
   * add validation. Renderers should treat unknown values as 'draft'.
   */
  status: z.string(),
  /** The `status:` the story file writes, verbatim; `''` where absent and `UNKNOWN` where the domain does not admit it. */
  declaredStatus: z.string().default(''),
  /**
   * The story's `issue:` value, else its legacy `jira:` value, as written; `''`
   * where it names none. The domain's `storyIssueLink` decides what it names.
   */
  issue: z.string().default(''),
  /** Whether the story file was read from `origin/<default>`; a working-tree-only story is `false`. */
  committed: z.boolean().default(false),
  /** Whether the story lives in the archived directory. */
  archived: z.boolean().default(false),
  /**
   * What is true about the story, from the domain's `storyCardFacts`. Absent
   * where the board built no facts for it; the card then says so.
   */
  facts: CardFactsSchema.optional(),
  /** Story author from frontmatter. */
  author: z.string().optional().default(''),
  /** ISO date when the story was created. */
  created: z.string().optional().default(''),
  /** ISO date when the story was last updated. */
  updated: z.string().optional().default(''),
  /**
   * First ~200 chars of the `## Objective` section, truncated with ellipsis.
   * Displayed on the story card as a preview.
   */
  objective: z.string().optional().default(''),
  /**
   * Full `## Design` section content. Collapsed by default in the modal,
   * expandable for full context.
   */
  design: z.string().optional().default(''),
  /**
   * Plans referencing this story, with phase badges for the expandable list.
   * Defaults to empty so a story with no plans still renders normally.
   */
  plans: z.array(StoryPlanRefSchema).optional().default([]),
  /**
   * Sprints containing this story's plans, with plan counts per sprint.
   * Lists all sprints, not just active ones.
   */
  sprints: z.array(SprintRefSchema).optional().default([]),
  /**
   * Repo-relative path to the story's own file, e.g.
   * docs/stories/plot-board/STORY-plot-board.md — or "" where the board found
   * no file for it.
   *
   * Carried for the same reason `Card.path` is: the consumer must not
   * reconstruct it. A story slug is a directory name AND a filename component
   * (`<slug>/STORY-<slug>.md`), so rebuilding it client-side means encoding
   * that convention twice and letting the copies drift.
   *
   * "" is the honest answer for a plan naming a story nobody has written, and
   * it renders as no link at all — the rule plan rows already follow for
   * `planFile: ''`. The card keeps its title and status, which are true
   * regardless; hiding it would lose real information to avoid a broken link.
   */
  path: z.string().optional().default(''),
  /**
   * DESIGN-*.md filenames in the story directory — design documents that
   * accompany the story. Displayed as a collapsed list in the modal:
   * "▸ 14 design documents".
   */
  designDocs: z.array(z.string()).optional().default([]),
  /** Whether the story has an `## Open Points` section. */
  hasOpenPoints: z.boolean().optional().default(false),
  /** Whether the story has a `## Session Log` section. */
  hasSessionLog: z.boolean().optional().default(false),
});
export type StoryCard = z.infer<typeof StoryCardSchema>;
/** Input shape for StoryCard — allows omitting fields that have defaults. */
export type StoryCardInput = z.input<typeof StoryCardSchema>;

/**
 * Tag cloud entry for the Discovery tab — story slugs with plan counts for
 * topic navigation.
 */
export const TagCountSchema = z.object({
  /** Story slug — the tag name in the cloud. */
  slug: z.string(),
  /** Number of plans referencing this story. */
  count: z.number(),
  /**
   * Story status for coloring the tag — matches the story's own status.
   * Tags for draft stories render differently from active ones.
   */
  status: z.string(),
});
export type TagCount = z.infer<typeof TagCountSchema>;

/**
 * Semantic topic extracted from story and plan titles using TF-IDF.
 *
 * Unlike TagCount (which uses story slugs), this extracts meaningful keywords
 * that describe what the work is about — domain terms, not implementation terms.
 */
export const TopicSchema = z.object({
  /** The topic keyword (lowercase, stemmed) */
  topic: z.string(),
  /** TF-IDF score — higher means more distinctive across the corpus */
  score: z.number(),
  /** Number of matching stories plus matching tickets containing this topic */
  count: z.number(),
  /** Story slugs that contain this topic (for filtering) */
  storySlugs: z.array(z.string()),
  /** Ticket numbers (the tracker's own key) that contain this topic (for filtering) */
  ticketKeys: z.array(z.string()).default([]),
});
export type Topic = z.infer<typeof TopicSchema>;

/**
 * Response shape for GET /api/stories — the Discovery tab's data contract.
 *
 * Stories grouped by status (columns) with a tag cloud for topic navigation.
 * Uses a 30-second server-side cache matching the Planning tab cadence.
 */
export const StoriesResponseSchema = z.object({
  stories: z.array(StoryCardSchema),
  tags: z.array(TagCountSchema),
});
export type StoriesResponse = z.infer<typeof StoriesResponseSchema>;

/**
 * Whether the server will act on a Start work click, and why not.
 *
 * A statement about the SERVER, not about any plan — which is why it rides on
 * the board document rather than on a card. The route refuses a non-localhost
 * binding with 403; without this the button could only learn that by being
 * clicked, and a control that looks live and then refuses is a worse answer
 * than one that says up front what it cannot do.
 *
 * Defaults to unavailable so an older server (which sends no such field) makes
 * a newer client hide the button rather than offer one that 404s.
 */
export const DispatchInfoSchema = z.object({
  available: z.boolean(),
  /** Empty when available; a human sentence otherwise. */
  reason: z.string().default(''),
});
export type DispatchInfo = z.infer<typeof DispatchInfoSchema>;

/**
 * How to start this board again, in this project's own words.
 *
 * Sent so the unreachable overlay can name a way out rather than only a
 * problem. The board is left running for hours and reloaded rarely, and
 * whoever finds it frozen at midday may not remember how it was started.
 *
 * From the SERVER, never a constant in the client, and that is Principle 5
 * rather than tidiness: `pnpm board` is *this* repo's convention. An adopting
 * project that starts its board some other way would otherwise be handed
 * advice that does not work, by a message whose entire purpose is to work.
 *
 * `port` is the port this server actually BOUND — `boundPort`, not the
 * requested one, which reads 0 under `PORT=0`. The overlay names it so a
 * reader whose server came back on a different port can see why the page still
 * says nothing is there: a page can only ask its own origin, and a board on
 * another port is genuinely unreachable from here. The client never probes for
 * one — a page that guessed could attach itself to a different project's board.
 *
 * Defaulted so an older server (which sends no such field) yields an overlay
 * that states the silence without inventing a command it was never told.
 */
export const ServerInfoSchema = z.object({
  /**
   * The CI system this repository declared, named as a reader calls it — or
   * `''` where none is declared or the key could not be read.
   *
   * IT NAMES WHICH CI ANSWERED NOTHING. An empty check column is ambiguous
   * between *this stack has no CI* and *this CI reported nothing*, and those
   * need opposite actions. `checksUnaskableNote` turns this into the sentence;
   * an empty value falls back to the unnamed one rather than guessing.
   *
   * THE READER'S WORD, not the config key — `server-info.ts` maps them, where
   * the vendor names are allowed to live. The domain never learns a vendor
   * exists, which CI's *domain names no vendor* gate enforces; a system with no
   * mapping is passed through as its key, which is honest rather than hidden.
   */
  ci: z.string().default(''),
  /** e.g. `pnpm board`. Empty where the server does not know its own. */
  restartCommand: z.string().default(''),
  /** The bound port, or 0 where it is not known. */
  port: z.number().default(0),
  /**
   * The branch this server is serving the artifact from — the worktree it was
   * started in. With 22+ worktrees on this repo a reader who sees a layout they
   * changed and concludes the fix failed may simply be looking at another
   * branch's artifact; this names which one so the two are told apart.
   *
   * Empty means DETACHED HEAD or unreadable — `git branch --show-current`
   * prints nothing for a detached worktree, several of which exist here. The
   * header renders NO element for the empty value rather than a chip saying
   * `unknown` or a fabricated short SHA: a SHA answers a question nobody asked
   * and reads as a branch name to anyone skimming. Absent (an older server that
   * never sent the field) collapses to the same empty, and to the same silence.
   */
  branch: z.string().default(''),
  /**
   * The git host user this machine is signed in as, e.g. `jwloka` — read from
   * the host CLI's config through `plot-host.sh account`.
   *
   * `''` where the host names nobody for free: an unreadable `hosts.yml`, and
   * every Bitbucket repository, whose one free reading is the workspace. Never
   * the literal `unknown`, which would read as a login that matches nothing.
   */
  hostUser: z.string().default(''),
  /**
   * The `user.email` git commits under in this server's checkout. It travels
   * beside {@link hostUser} because the two spell one person two ways, and
   * each matches a different kind of row. `''` where git has none configured.
   */
  gitEmail: z.string().default(''),
  /**
   * The declared spellings of each person, from the `People` key of
   * `## Plot Config` — spelling (lowercased) to handle, as
   * `parsePersonDirectory` reads it. The ownership rule resolves a plan's
   * `Assignee:` line and a PR's author through it. `{}` where none is declared.
   */
  people: z.record(z.string(), z.string()).default({}),
  /**
   * The repository this server is serving — the root it resolves plans, scripts
   * and worktrees against.
   *
   * WHY REPO AND NOT BRANCH. A branch chip lived in this header and was removed
   * for a good reason (see App.tsx): it answered *which worktree is the server
   * in* while looking like it answered *where am I*, and two branch names in
   * one header is worse than either alone. Repo carries no such ambiguity —
   * there is exactly one repository a board serves, and a reader comparing two
   * tabs is asking precisely which.
   *
   * Measured 2026-08-28: a board left running by a test served a scratch estate
   * on :7777, the usual port, with a plausible branch. It was read as the real
   * board for two hours, and the conclusions drawn were "the sprint is empty",
   * "the board shows nothing" and finally "we cannot ship the release" — none
   * true. The footer did carry the tell (*1 branches across 1 plans* against 71
   * across 38) but nobody reads a footer for identity.
   *
   * Defaulted so an older server yields no element rather than a broken header,
   * and empty where the root cannot be read — the same rule `branch` follows,
   * for the same reason: no fabricated name.
   */
  repo: z.string().default(''),
});
export type ServerInfo = z.infer<typeof ServerInfoSchema>;

/**
 * How a ticket's assignees are written — the wire shape of the domain's
 * `TicketSource`, carried so the client can resolve `ticketsForReader`
 * without a second host call.
 */
export const TicketSourceSchema = z.union([
  z.object({ service: z.string(), match: z.literal('host-login') }),
  z.object({ service: z.string(), match: z.literal('tracker-account'), prefix: z.string() }),
]);
export type TicketSourceShape = z.infer<typeof TicketSourceSchema>;

/** One ticket as the Discovery tab's lane groups carry it — raw dates, not a derived age. */
export const TicketLaneRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  createdAt: z.string().nullable(),
  body: z.null(),
  status: z.string(),
  statusCategory: z.string(),
  closedAt: z.string().nullable(),
  type: z.string().nullable().default(null),
  owner: z.string().nullable().default(null),
  /** Every assignee, as the tracker spells them — what "Only my work" reads, not `owner`. */
  assignees: z.array(z.string()).default([]),
  /** How the source writes `assignees`; `null` where it could not be determined. */
  source: TicketSourceSchema.nullable().default(null),
  /**
   * What is true about the ticket, from the domain's `ticketCardFacts`. Absent
   * where the board built no facts for it; the card then says so.
   */
  facts: CardFactsSchema.optional(),
});
export type TicketLaneRow = z.infer<typeof TicketLaneRowSchema>;

/**
 * Whether the tracker could be asked at all — THREE answers, kept apart.
 *
 * - `answered` — the host replied; `issues` is what it said, and an empty array
 *   honestly means there are none unplanned.
 * - `unsupported` — this host has no issue listing (Bitbucket; `bb` exposes
 *   none). Nothing is missing and nothing is broken, so the board renders no
 *   section rather than an empty one implying an empty tracker.
 * - `failed` — the question was asked and did not come back.
 *
 * COLLAPSING ANY TWO REBUILDS `an-outage-is-not-an-answer`. An empty list is a
 * claim about the tracker; a failed lookup is the absence of one, and a board
 * that renders the second as the first tells a reader their inbox is clear
 * using data it never received.
 */
export const IssueAnswerSchema = z.enum(['answered', 'unsupported', 'failed']);
export type IssueAnswer = z.infer<typeof IssueAnswerSchema>;

/**
 * Why no issue list can be asked, beside an `unsupported` answer.
 *
 * - `no-tracker` — the repository declared `Tracker: plot`, no external
 *   tracker, on a git host that keeps no issue list. Nothing exists to read and
 *   nothing failed, so the board says "no tracker" and draws no warning.
 * - `not-listed` — every other absence: a declared tracker no connector lists
 *   here, or a repository that declared none. A list may exist that the board
 *   cannot read.
 *
 * A separate field and not a fourth `IssueAnswer`: the answer still says the
 * board could not ask, which every create-from-issue control reads.
 */
export const IssueAbsenceKindSchema = z.enum(['no-tracker', 'not-listed']);
export type IssueAbsenceKind = z.infer<typeof IssueAbsenceKindSchema>;

/** The Discovery tab's tickets, grouped into D7's three visible lanes. */
export const TicketLaneGroupsSchema = z.object({
  open: z.array(TicketLaneRowSchema),
  'in-progress': z.array(TicketLaneRowSchema),
  done: z.array(TicketLaneRowSchema),
  /** How many further Done rows exist beyond the ones returned, per `doneTickets`. */
  moreCount: z.number(),
});
export type TicketLaneGroups = z.infer<typeof TicketLaneGroupsSchema>;

/** One of D7's four story lanes, and the stories placed in it. */
export const StoryLaneGroupSchema = z.object({
  lane: z.enum(['Draft', 'Active', 'Done', 'Archived']),
  stories: z.array(StoryCardSchema),
});
export type StoryLaneGroup = z.infer<typeof StoryLaneGroupSchema>;

export const BoardSchema = z.object({
  generatedAt: z.string(),
  columns: z.array(ColumnSchema),
  /** See DispatchInfoSchema — a server capability, not plan data. */
  dispatch: DispatchInfoSchema.default({ available: false, reason: '' }),
  /** See ServerInfoSchema — how to start this server again, and where it is. */
  server: ServerInfoSchema.default({
    restartCommand: '',
    port: 0,
    branch: '',
    hostUser: '',
    gitEmail: '',
    people: {},
    repo: '',
    ci: '',
  }),
  /**
   * Whether the server will act on an Approve click, and why not.
   *
   * Its own field rather than a reading of `dispatch`, though the two now give
   * the same answer: both `plot-dispatch.sh` and `plot-approve.sh` ship with
   * Plot, so both ask only whether this is a local, same-origin request. It
   * asked a second question once — whether the project declared an
   * `Approve command` — and that is exactly how two controls on one surface came
   * to disagree about whether the board could act. A separate field keeps the
   * capabilities separable; a client reading one flag about two of them is the
   * shape that hid the divergence.
   *
   * Same shape and same default as `dispatch`: an older server sends nothing,
   * and a newer client then hides the button rather than offering one that 403s.
   */
  approve: DispatchInfoSchema.default({ available: false, reason: '' }),
  /**
   * Whether "Continue with an answer" will act — the same binding question
   * `dispatch` and `approve` ask, kept separate for the same reason they are.
   *
   * A CONTINUATION, NOT A REPLY, and the field name follows the control rather
   * than the wish: `claude -p` has no stdin after launch, so the agent that
   * asked is gone and what starts is a new run in its worktree. A field called
   * `reply` would name a channel that does not exist.
   *
   * Same default as the two above: an older server sends nothing and a newer
   * client hides the control rather than offering one that 403s.
   */
  continue: DispatchInfoSchema.default({ available: false, reason: '' }),
  /** Whether `POST /api/restart` will act; apart from `continue` for the reason `approve` records. */
  restart: DispatchInfoSchema.default({ available: false, reason: '' }),
  /**
   * Whether "Create plan" will act — the fourth capability, kept apart from the
   * other three for the reason `approve` records at length.
   *
   * **It answers only half the question the control needs**, and that split is
   * deliberate. This field says whether THIS BOARD can act: it is bound to
   * localhost, and creating a plan spawns an agent that writes to the repo.
   * Whether the TRACKER can be asked at all is `Fleet.issueAnswer`, and a host
   * with no issue listing (`unsupported`) or a lookup that broke (`failed`)
   * must offer no action however this flag reads. Neither field implies the
   * other, and a control that consulted one alone would offer a button that
   * cannot work — see `IssueRowView`.
   *
   * Same default as the three above: an older server sends nothing, and a newer
   * client hides the control rather than offering one that 403s.
   */
  idea: DispatchInfoSchema.default({ available: false, reason: '' }),
  /**
   * Whether "Interrogate" will act: it spawns a plot agent (`/plot-panel`) on a
   * Draft plan. Unlike its siblings this flag answers the config key as well as
   * the localhost binding — an absent or `none` `Interrogate command` reads
   * unavailable, with a reason naming the key. Whether a panel is already
   * running for a given plan is read per plan from `/api/interrogate/<slug>`.
   *
   * Same default as its siblings: an older server sends nothing and a newer
   * client hides the control.
   */
  interrogate: DispatchInfoSchema.default({ available: false, reason: '' }),
  /**
   * Whether "Slice this plan" will act — the fifth capability, twin of `idea`:
   * it spawns a plot agent (`/plot-reslice`) that rewrites a plan's
   * `## Branches` on this disk, so it answers the same localhost binding it
   * does. It stays its own field for the reason `approve` records — one flag
   * for two capabilities is how they diverge when a later change makes only one
   * of them local. Same default as the five above: an older server sends
   * nothing and a newer client hides the control rather than offering one that
   * 403s.
   */
  reslice: DispatchInfoSchema.default({ available: false, reason: '' }),
  /**
   * Whether "Deliver" will act — the sixth capability, twin of `idea` and
   * `reslice`: it spawns a plot agent (`/plot-deliver`) that flips a plan's
   * phase on this disk, so it answers the same localhost binding they do. It
   * stays its own field for the reason `approve`/`reslice` record — one flag
   * for two capabilities is how they diverge when a later change makes only one
   * of them local.
   *
   * **It answers only half the question the control needs.** This field says
   * whether THIS BOARD can act; whether a given plan is *deliverable* — every
   * non-deferred branch merged — is `Card.deliverable`, computed per plan from
   * the pulse. A control that consulted this flag alone would offer Deliver on a
   * plan with an open branch, which `/plot-deliver` (and this route) refuses.
   *
   * Same default as the five above: an older server sends nothing and a newer
   * client hides the control rather than offering one that 403s.
   */
  deliver: DispatchInfoSchema.default({ available: false, reason: '' }),
  /**
   * Whether "Implement" will act — the seventh capability, twin of `idea`,
   * `reslice` and `deliver`: it spawns a plot agent (`/plot-implement`) that
   * prepares an approved plan on this disk, so it answers the same localhost
   * binding they do. It stays its own field for the reason `approve`/`reslice`
   * record — one flag for two capabilities is how they diverge when a later
   * change makes only one of them local.
   *
   * **It answers only half the question the control needs.** This field says
   * whether THIS BOARD can act; whether a given plan has work to start — approved
   * and `sliceSummary.eligible > 0` — is `hasEligibleWork`, computed per plan.
   * The control gates on the card first, and reads this flag for its refusal.
   *
   * Same default as the six above: an older server sends nothing and a newer
   * client hides the control rather than offering one that 403s.
   */
  implement: DispatchInfoSchema.default({ available: false, reason: '' }),
  /**
   * Whether "Drop this agent" will act — the eighth capability, and the simplest
   * of the write routes: it removes a registry manifest from this disk, nothing
   * more. It answers the same localhost binding the seven above do — dropping is
   * a write, and the same boundary applies. It stays its own field for the reason
   * every flag above it records: one flag for two capabilities is how they diverge
   * when a later change makes only one of them local.
   *
   * **It answers only half the question the control needs.** This field says
   * whether THIS BOARD can act; whether a given agent is LIVE — `running` or
   * `waiting` — is checked by the endpoint itself. A row renders no Drop action
   * for a live worker, but the server refuses anyway if the client somehow asks.
   *
   * Same default as the seven above: an older server sends nothing and a newer
   * client hides the control rather than offering one that 403s.
   */
  drop: DispatchInfoSchema.default({ available: false, reason: '' }),
  /**
   * Whether "Create story" will act — the NINTH capability, and the twin of
   * `idea`: it spawns a plot agent (`/story-tracking`) that writes a story to
   * this disk, so it answers the same localhost binding. It stays its own field
   * for the reason every flag above it records: one flag for two capabilities is
   * how they diverge when a later change makes only one of them local.
   *
   * **This field replaces a CATEGORICAL refusal, which is the whole defect it
   * closes.** Until 2026-08-27 the control carried a constant reason — *"a story
   * is a decision you make … so it is created with /story-tracking at a
   * terminal, not from a board click"* — and a constant is what a flag is not:
   * it asserted that no route could ever exist. The skill it described names its
   * own escape (one home → skip the home question) and its own override (an
   * explicit request beats triage), and it is run unattended several times a day
   * from the prompt. A capability that is repo-dependent needs a field, exactly
   * as `idea` does.
   *
   * **It answers only half the question the control needs.** This says whether
   * THIS BOARD can act; whether the repo configured `Story command`, and whether
   * it declares one story home or several, is checked by the endpoint itself and
   * comes back as a refusal that names the key or the question.
   *
   * Same default as the nine above: an older server sends nothing and a newer
   * client hides the control rather than offering one that 403s.
   */
  story: DispatchInfoSchema.default({ available: false, reason: '' }),
  /**
   * Newest release checklist, for the Testing column: what is left before
   * signoff. null when no checklist exists or none could be parsed — the board
   * shows no badge rather than a guessed count.
   */
  checklist: z.object({ done: z.number(), total: z.number() }).nullable(),
  /**
   * See {@link PlanSourceSchema} — which ref the cards were read from, and
   * whether it resolved. Defaulted so an older server's payload still parses;
   * such a board reports an unresolved, unnamed source, which renders as the
   * board declining to claim a provenance it does not have.
   */
  planSource: PlanSourceSchema.default({ ref: '', resolved: false, localOnly: 0, behind: null }),
  /**
   * Why the `Plan source` config key's clone was not read, as the domain's
   * `planningCloneSentence` words it; the board then lists no plan. Absent
   * where no key is declared or the clone read. Not {@link PlanSourceSchema},
   * which reports the board's own read provenance.
   */
  planningRepoRefusal: z.string().optional(),
  /**
   * How far the state branch's records are ahead of the default branch, with
   * the wording the domain's `lagLine` produced. Null where no `State branch`
   * is declared, or where the commit count could not be read.
   */
  recordLag: z.object({ ahead: z.number(), syncPr: z.number().nullable(), text: z.string() }).nullable().default(null),
  /**
   * Set while a `plot/state` branch is ahead of the default branch and no
   * `State branch` key is declared: the finding and its fix in order, both
   * from the domain's `removedKeyFinding`.
   */
  recordKeyRemoved: z
    .object({ branch: z.string(), ahead: z.number(), fix: z.array(z.string()), text: z.string() })
    .nullable()
    .default(null),
  /**
   * Seconds since the plan ref named by {@link planSource} was last read
   * successfully, or null while no read has ever succeeded. A client ticks
   * this forward on its own clock between payloads rather than re-reading
   * `Date.now()` against a server timestamp. Optional so an older server's
   * payload still parses.
   */
  planRefAgeSeconds: z.number().nullable().optional(),
  /**
   * Why the `Workflow phases` value was refused, or `null` when it parsed or was absent. A refused
   * value draws the default map, and the board shows this text above the columns.
   */
  phaseMapRefusal: z.string().nullable().default(null),
  /**
   * The declared phases in declared order: the parsed `Workflow phases` map, or the default map where the key is absent or refused.
   * The Delivery tab's You header names its phase strip from it. `[]` for an older server, which the client reads as the default map.
   */
  phaseMap: z.array(z.object({
    name: z.string(),
    plan: z.array(z.string()),
    story: z.array(z.string()),
  })).default([]),
  /**
   * The highest version a plan's `Released:` record names, and that record's date. The Delivery tab's
   * Release group names it where no release is targeted. `null` where no record parses, and for an older server.
   */
  lastRelease: z.object({ tag: z.string(), date: z.string() }).nullable().default(null),
  sprints: z.array(SprintCardSchema),
  stories: z.array(StoryCardSchema),
  /**
   * Stories that live under `<Story directory>/archived/`. A location, not a status; never part of
   * `stories` or the Planning tab's filter. `[]` where no archived directory exists.
   */
  archivedStories: z.array(StoryCardSchema).default([]),
  /**
   * Semantic topics extracted from story and plan titles using TF-IDF.
   * Each topic includes the story slugs it appears in, enabling filtering
   * that shows a story even when the topic was found in one of its plans.
   */
  topics: z.array(TopicSchema).default([]),
  /**
   * The default branch's CI reading, from fleetd's own file.
   *
   * `.optional()`, never `.default()`: absent means *no reading has been taken
   * yet, or the store could not be read* — not "the branch is green." A reader
   * that defaulted this would report a healthy branch it never checked.
   */
  defaultBranch: DefaultBranchReadingSchema.optional(),
  /**
   * The person hold of a release, from the person hold file and the PR index.
   * `.optional()`: absent means a read failed or no index exists, never "no hold".
   */
  releaseHold: ReleaseHoldViewSchema.optional(),
  /**
   * The run of another commit main's head waits behind, as `mainRunBlocked`
   * derives it from `.plot/state/main-run-blocking.json` on each build.
   * `.optional()`: absent means no file, an unread file, or no run named.
   */
  mainRunBlocked: MainRunBlockedReadingSchema.optional(),
  /**
   * The person holds of the open PRs, read per request from
   * `.plot/state/pr-hold/<pr>.json` for each OPEN row of the PR index. One
   * entry per PR that holds: a person's hold, or a hold file that does not
   * read. `.optional()`, and an absent entry is no reading, never "not held".
   */
  prHolds: z.array(z.discriminatedUnion('word', [
    z.object({ holds: z.literal(true), word: z.literal('person-hold'), pr: z.number(), since: z.string(), by: z.string(), reason: z.string() }),
    z.object({ holds: z.literal(true), word: z.literal('pr-hold-unreadable'), pr: z.number(), since: z.null(), by: z.null(), reason: z.literal('pr-hold-unreadable') }),
  ])).optional(),
  /**
   * The edit holds of this machine's desks, read per request from
   * `.plot/state/edit-hold/` for each branch the pulse holds a desk for. One
   * entry per branch that holds: a person's hold, an amendment record, or a
   * hold file that does not read. `.optional()`: absent means the state home
   * or the pulse was unread, never "no holds"; an absent entry is no reading.
   */
  editHolds: z.array(z.discriminatedUnion('word', [
    z.object({ holds: z.literal(true), word: z.literal('person-hold'), branch: z.string(), since: z.string(), by: z.string(), reason: z.string() }),
    z.object({ holds: z.literal(true), word: z.literal('amending'), branch: z.string(), since: z.string(), by: z.string(), pr: z.number() }),
    z.object({ holds: z.literal(true), word: z.literal('edit-hold-unreadable'), branch: z.string() }),
  ])).optional(),
  /**
   * Whether this board runs under `PLOT_UNATTENDED=1`, where every person
   * control refuses. `.optional()` for an older server; absent reads as a
   * person's board, and the route still refuses an unattended caller.
   */
  unattended: z.boolean().optional(),
  /**
   * Whether the board's OWN checkout — the one every read above walked — is
   * clean (`git status --porcelain` empty). `null` where it could not be
   * read; `.optional()` for an older server that predates this field. Neither
   * absence means clean: see `checkoutHealthStatus` in `@plot-pm/domain`.
   */
  checkoutClean: z.boolean().nullable().optional(),
  /**
   * The Discovery tab's ticket lanes (Open/In progress/Done), or null before
   * the first issue read, or where the issue source is `nobody`. `.optional()`
   * rather than `.default(null)`: absent means an older server that predates
   * this field, drawn the same as a cold read — no tickets lane rendered.
   */
  tickets: TicketLaneGroupsSchema.nullable().optional(),
  /**
   * Whether the ticket lanes above are the LAST GOOD ones rather than freshly
   * computed — true when the plans directory could not be read this pass. The
   * group as a whole declines to answer rather than misclassifying a
   * plan-named ticket as unnamed; see `ticketLane`'s own doc comment.
   */
  plansUnreadable: z.boolean().default(false),
  /**
   * The prefix for this repository's branch pages on its host, read from
   * `origin` by the fleet scan (`https://github.com/org/repo/tree/`); `''`
   * where the host's branch-page shape is unknown or no scan has run.
   */
  branchUrlBase: z.string().default(''),
  /**
   * The prefix for this repository's issue pages on its host
   * (`https://github.com/org/repo/issues/`), where the git host answers the
   * repository's issues; `''` where a declared tracker names another service
   * or the host's page shape is unknown.
   */
  issueUrlBase: z.string().default(''),
  /**
   * Whether the tracker can be asked at all, read from the SAME cache entry
   * `Fleet.issueAnswer` reads — so Discovery's Create plan/Create story
   * controls work without a Delivery-tab fleet poll. `null` before the first
   * read. `.optional()` rather than `.default(null)`: absent means an older
   * server that predates this field, read the same as a cold one — the
   * button stays quietly `pending`, never a wrongly-stated refusal.
   */
  issueAnswer: IssueAnswerSchema.nullable().optional(),
  /**
   * The standing sentence for a `nobody`-source tracker absence, read from
   * the same cache entry as `issueAnswer` above. `.optional()` for an older
   * server; absent is drawn the same as a cold read.
   */
  issueAbsence: z.string().nullable().optional(),
  /**
   * The failure text where `issueAnswer` is `failed`, read from the same cache
   * entry as `issueAnswer` above; `null` where none is known. `.optional()` for
   * an older server; absent reads as no failure text.
   */
  issueError: z.string().nullable().optional(),
  /** The Discovery tab's story lanes (Draft/Active/Done/Archived). `.default([])` for an older server. */
  storyLanes: z.array(StoryLaneGroupSchema).default([]),
  /**
   * Which committed stories answer each ticket, by issue key: the stories whose
   * `issue:` names it and the stories a plan answering it names in `Story:`
   * (the domain's `ticketStoryIndex`). `unknown` where the default branch's
   * stories could not be read, and from a server that sends none — never an
   * empty index.
   */
  ticketStories: knownSchema(z.record(z.string(), z.array(RefSchema))).default({ unknown: 'unasked' }),
  /**
   * The board's own spawn contract against the gate's, read at start —
   * `spawnerStatus` in `@plot-pm/domain` turns this into `current`/`stale`/
   * `unknown`, and a separate bundle-hash comparison turns it into the
   * bundle-drift evidence line. `.optional()` for an older server that
   * predates this field; absent means *not read*, never *current*.
   */
  spawnContract: z
    .object({
      /** The board's own compiled spawn contract number. */
      spawnContract: z.number().int().positive(),
      /** The absolute path of the board's own running bundle; a build with no process start reports the repository-relative checkout path. */
      bundlePath: z.string().min(1),
      /** That bundle's content hash, held once at this process's start. `null` where it could not be hashed. */
      bundleHash: z.string().nullable(),
      /** The same bundle's content hash, read fresh on this request — the "now" {@link bundleHash}'s drift is measured against. `null` where it could not be hashed. */
      runningBundleHash: z.string().nullable(),
      /** The gate's own `--spawn-contract` answer. `null` where the gate did not answer. */
      gateNumber: z.number().int().positive().nullable(),
      /** The gate path this was compared against — named so an operator can judge a lookup this reader cannot verify. */
      gatePath: z.string().min(1),
    })
    .nullable()
    .optional(),
});
export type Board = z.infer<typeof BoardSchema>;



// --- Fleet: what agents are doing, and what they wait for -------------------
//
// A different time axis from the board above: minutes rather than days,
// processes rather than artifacts.
//
// The ENTITIES of that axis — branch, slice, plan, pulse — now live in
// `@plot-pm/domain` and are re-exported further down this file. What remains
// here is what the board says ABOUT them: the row vocabulary, the notes the
// server composes, and the view schemas. Views reference domain objects and do
// not copy them.

/**
 * WHAT KIND OF THING A ROW IS — the seven, and the second slot of the tuple.
 *
 * Every row on this board is one of these, and each answers the same six
 * questions: icon, kind, name, artifact links, status, age. The list is the
 * SHAPE rather than an inventory of what exists today — four of the seven have
 * no row yet (see the table below), and they are named here anyway, because a
 * shape that admits only today's kinds has to be reopened for each new one.
 * That is precisely how this board arrived at three row components and two
 * competing grids.
 *
 * | kind | has a row today | data on the row |
 * |---|---|---|
 * | `ticket` | yes (`IssueRowView`) | yes |
 * | `plan` | yes (the plan row) | yes |
 * | `branch` | yes (`Row`) | yes |
 * | `pr` | a CELL inside a branch row, not a row | yes — 67 of 80 live rows |
 * | `release` | an unmarked branch row | yes, undistinguished |
 * | `build` | none | derivable from the row's checks |
 * | `agent` | none | NO — the registry is not merged |
 *
 * A kind with no data renders NO ROW; it does not render an empty one.
 *
 * ## Why this is a field and not a derivation
 *
 * The alternative — deciding a row's kind in the renderer from `pr`, `issue` or
 * `planFile` — is DECLINED, and the reason is the defect this contract exists
 * to fix. A derivation is a guess with a rule attached, and the rule breaks
 * first where two kinds share fields: **a release is a PR** whose branch is
 * named `changeset-release/main`, so any renderer-side rule must either
 * hardcode that name or misclassify the one row nobody should merge by reflex.
 *
 * The board has already paid for this once. The phase column read a slice name,
 * a plan phase, nothing, or a plan phase on a ticket — four meanings in one
 * column — and it was a derivation, from the plan's slice count. `kind` is set
 * where the row is CREATED, because the server is the only place that knows why
 * the row exists.
 *
 * ## `kind` is what the row is ABOUT, not which object it came from
 *
 * Measured 2026-08-20: of 80 live rows, **67 carry both a branch and a PR** and
 * only 13 a branch alone. So the both-case is the normal case, and `branch` and
 * `pr` are not two kinds of row — they are two ROLES one row can be in. The
 * rule that picks between them:
 *
 *   - a **merge conflict** makes it `branch`, because no PR resolves a conflict
 *     and the reader has to go to the branch;
 *   - anything else with an open PR makes it `pr`, because the fix updates the
 *     PR.
 *
 * This costs the design a simplification, and the loss is worth stating: `kind`
 * is not a property of a thing, it is a JUDGEMENT about a row. The server makes
 * it once, where it holds both facts — which is exactly why it must not be
 * remade in the renderer, where only some of them arrive.
 */
/**
 * `wave` is the eighth, and since 2026-08-21 it is the kind a branch row REACHES
 * FOR FIRST once anything at all is true of it.
 *
 * It began as a client-side grouping — assembled from the branches under a plan,
 * the way `plan` is assembled by `groupByPlan` — and it was ranked last in
 * `rowKind` on the argument that a slice is *"the weakest claim"*, saying only
 * which slice of a plan a branch fell into. That was a mis-classification of the
 * model rather than a mis-ordering within it.
 *
 * **A slice is the process construct that carries a plan forward**, and the
 * published method says so in the words this kind should have been built on.
 * *Ein Team, ein Plan, viele Agenten* (Quatico factsheet, 2026) states the defect
 * directly: *"Pull Request und Branch stehen in dieser Liste an der falschen
 * Stelle: **Sie sind nicht der Gegenstand, sie sind das Vehikel.** … Wer die
 * Zeile mit dem Branchnamen führt, zeigt allen dreien dasselbe Gesicht — und der
 * Mensch muss jedes Mal erst herausfinden, was von ihm verlangt wird."*
 *
 * Its table of what a person waits on names five subjects — ticket, plan, slice,
 * branch-in-flight, release — and for the slice it names the vehicle separately:
 * a slice *"fährt auf einem Branch mit Pull Request und eigenem Worktree auf"*.
 * Subject and vehicle are different columns of that table, and `rowKind` had them
 * in one.
 *
 * Plot's model is `plan → wave → branch`: the slice is what a plan is cut into,
 * what `plot-dispatch` claims by ref push, what a worktree is created for, and
 * what has to complete before the next slice becomes eligible — *"Eine Welle
 * öffnet erst, wenn jeder Branch aller früheren Wellen gemerged ist."* Work
 * advances one slice at a time. A PR, a CI run, a review and an agent are EVENTS
 * at a branch while its slice is being carried out: each can appear and vanish
 * without the slice changing, and the slice cannot change without the plan's
 * progress changing with it. So the row is about the carrier, and the events are
 * its status, its links and its notes.
 *
 * **The one exception is deliberate and the factsheet argues for it too.** The
 * conflict arm still outranks the slice, because there the vehicle IS the subject:
 * *"Branch in Flug — fährt auf sich selbst — das Vehikel ist das Problem"*, the
 * only row in that table needing no decision about content and still costing a
 * person their attention.
 *
 * That is why `build` and `agent` below no longer have arms in `rowKind`. Both
 * existed to make a row's kind track what a machine or an agent was doing, and a
 * slice row states the same fact without a second kind: *CI is running* and
 * *worked on by X* are things happening to a slice. `build` never rendered outside
 * `mock-fleet.ts`, and `agent` named a branch and printed the branch's state,
 * which its own comment admits *"says nothing about an agent"*.
 *
 * The enum keeps every kind regardless of whether an arm returns it, and the
 * reason is the two `Record<RowKind, …>` tables the tuple keeps: `KIND_LABEL`
 * and `KIND_ICON_PATH`. A kind absent from the enum gets its word and its icon
 * from nowhere and has to invent both at its construction site, which is how a
 * kind ends up rendering a branch's glyph. Being in the enum makes both tables a
 * compile error until they answer for it — a gate rather than a rule.
 */
export const RowKindSchema = z.enum([
  'ticket', 'plan', 'pr', 'build', 'agent', 'branch', 'release', 'wave',
]);
export type RowKind = z.infer<typeof RowKindSchema>;

/**
 * What the server writes where a plan divides its work into no named slices.
 *
 * IN THE CONTRACT because three modules need it and it was defined **twice** —
 * `AgentList.tsx` and `tuple-row.ts` each held a copy, and the server was about
 * to need a third. Three copies of one string is how the kind icons came to
 * disagree; the server writes this value (`fleet.ts`, `wave.name || …`) and both
 * clients test for it, so it belongs where both already import from.
 */
export const UNNAMED_SLICE = '(unnamed)';

/**
 * The slice names that mean a SPIKE — a slice whose product may be a changed plan.
 *
 * ## Why a tracer is a different kind of slice
 *
 * `tracer-bullets` Step 4 states the two outcomes: *"if validating a design,
 * **refine the plan**. If implementing, merge the tracer and build on it."* So a
 * tracer is **pre-planning**: a spike that informs how the plan is sliced, and a
 * failure sends the reader back to the plan rather than to a rebase.
 *
 * An implementation slice carries out work a tracer has already de-risked. The
 * two differ in the KIND of outcome, not merely in their order — and the board
 * showed them identically until 2026-08-21: measured, `Tracer` read `green` and
 * `Implementation` read `5 stalled`, with nothing saying which failure means
 * *rethink the plan*.
 *
 * ## Why a name list rather than a contract field
 *
 * `### Tracer` is a documented convention `plot-approve` Step 2b recommends by
 * name — *"Add a `### Tracer` subsection"* — and `plot-plan-meta.sh` already
 * carries the heading through as the slice's name. The signal is free; three plans
 * in this estate use it today.
 *
 * `Spike` is the same idea under the name most teams use. Matching is
 * case-insensitive on the WHOLE name, so `Tracer bullet` and `spike` read as one
 * and `Tracer-adjacent refactor` does not.
 */
export const SPIKE_SLICES = ['tracer', 'spike'] as const;

/** Is this slice a spike — one whose outcome may be a refined plan? */
export function isSpikeSlice(wave: string): boolean {
  const w = wave.trim().toLowerCase();
  return SPIKE_SLICES.some((s) => w === s || w === `${s} bullet` || w === `${s} bullets`);
}

/**
 * Is this slice the SOLE slice of its plan — so the plan row carries its status?
 *
 * A plan with exactly one slice renders that slice's status on the plan row
 * rather than nesting a slice row beneath it: the slice adds no information
 * beyond what the plan itself says. The test is `planSliceCount === 1`,
 * evaluated on DECLARED slices (the plan's `### ` headings), not on how many
 * remain unfinished.
 *
 * Measured on this estate: 35 of 54 plans have exactly one slice. Every plan
 * that shipped before the multi-slice convention (2026-03-15) is one-slice by
 * construction, and 19 of the 35 are that vintage. The other 16 are genuinely
 * small plans whose scope never needed slicing.
 *
 * A Slice whose `planSliceCount` defaults (because the server predates this
 * field) answers `false` — show the slice row, the safe reading of unknown.
 */
export function isOneSlicePlan(wave: { planSliceCount?: number }): boolean {
  return wave.planSliceCount === 1;
}

/**
 * WHAT A ROW SAYS ABOUT WHETHER IT CAN BE STARTED — the four verdicts.
 *
 * Introduced by `the-row-says-whether-you-can-start-it`: measured on the live
 * board, 26 rows said `eligible` and 5 could be started. `eligible` answers
 * *has every prior slice landed*, a true answer to a question nobody asked. This
 * answers *can I start this*, with four honest values:
 *
 *   `start-work`           the branch can be started now
 *   `needs-brief`          `/plot-implement` must write a brief first
 *   `waiting-on-approval`  the plan is Draft; approve it or leave it
 *   `someone-is-on-it`     `wip` or `claimed` — not yours to start
 *
 * A MERGED branch carries no startability verdict — finished work is not
 * someone working. `null` rather than a fifth value, since the question does
 * not apply.
 *
 * Derived in `classify`, where the plan phase is in scope. `isStartable` reads
 * the field rather than re-deriving it, so the row and the menu cannot disagree.
 *
 * THE SCAN'S `eligible` NOW MEANS STARTABILITY TOO, which this note previously
 * recorded as deliberately NOT the case. `an-eligible-wave-can-be-started`
 * changed it: the scan withholds `eligible` from a slice whose plan is not
 * approved and says `unapproved` instead, because `--next` and
 * `plot-dispatch.sh` read that verdict and a word cannot mean two things.
 *
 * THIS ENUM SURVIVES THAT CHANGE AND IS NOT REDUNDANT. It answers a different
 * question at a different grain: `unapproved` is one SLICE-level fact, while
 * these four are the ROW-level answer for a BRANCH — `needs-brief` and
 * `someone-is-on-it` are branch facts no slice verdict carries. The two agree
 * where they overlap (`waiting-on-approval` and `unapproved` come from one
 * phase) and neither is derived from the other.
 */
export const StartabilityVerdictSchema = z.enum([
  'start-work', 'needs-brief', 'waiting-on-approval', 'someone-is-on-it', 'no-known-worker',
]);
export type StartabilityVerdict = z.infer<typeof StartabilityVerdictSchema>;

/**
 * The note the server composes for a branch no earlier slice blocks — the one
 * kind of `not-started` row a person can actually pick up.
 *
 * In the CONTRACT rather than in `fleet.ts`, because both sides read it: the
 * server writes it from the slice verdict, and two copies of it would let a
 * reword turn every startable row into a blocked-looking one. (It cannot live
 * in `fleet.ts`: that module imports `node:child_process`, and the client
 * bundle must not reach it.)
 *
 * THIS SENTENCE IS NO LONGER THE VERDICT'S ONLY CARRIER, and the note above
 * said so as a proposal until `AgentRowSchema.verdict` was built. The row now
 * carries the verdict as data, so the split is a value rather than a phrase —
 * and the Start button already reads `waitingOn` rather than this string.
 *
 * The sentence stays, because it is what a READER hears: *eligible* is a word
 * for a person, and the field is a value for a consumer. What must not come
 * back is a consumer matching this text — `verdict` is what it should read, and
 * anything built on the prose fails by going quiet when the wording drifts.
 */
export const ELIGIBLE_NOTE = 'eligible — nobody has taken it';

/**
 * The note for a branch whose PLAN has not been approved yet.
 *
 * A third thing `not-started` holds, beside "nobody has taken it" and "blocked
 * by an earlier slice" — and the one the row had no word for. Seen live twice:
 * a plan drafted minutes earlier, its plan PR still in CI, and its branches
 * immediately reading *eligible — nobody has taken it*, indistinguishable from
 * work that had been waiting since February.
 *
 * NOT STARTED means *discovered, planned, ready for an agent to pick up* — the
 * hand-off point. A plan still under review has not reached it, and
 * `plot-dispatch` would refuse those branches, so the row was offering an
 * action the tool declines. That is the same mismatch the Start button already
 * avoids by appearing only on eligible rows, which is why this note lives
 * beside `ELIGIBLE_NOTE` and is matched the same way: `isStartable` keys on the
 * eligible sentence, so a row carrying this one loses its button by
 * construction rather than by a second rule that could drift.
 *
 * It names the PHASE rather than merely saying *blocked*, because the reader's
 * next question is *blocked by what*, and the answer here is not another branch
 * — it is a review that has not finished. Naming it also tells them what would
 * unblock it, which "blocked" alone does not.
 */
export const DRAFT_PLAN_NOTE = 'plan not approved yet — still in review';

/**
 * The note for a branch whose PLAN has already shipped or been delivered.
 *
 * The counterpart to `DRAFT_PLAN_NOTE` at the other end of the lifecycle, and
 * it exists for the same reason: a finished plan's branch is `open` in git —
 * bit-identical to a branch nobody has started — whenever the work landed
 * somewhere else. `plot-sprint-support` shipped in v1.0.0-beta.3 and its single
 * branch was never created, because the change went straight onto main.
 *
 * Measured 2026-08-18, after a hygiene sweep set 39 delivered plans to
 * `Released`: **ten Released plans in NOT STARTED at once**, each offering a
 * merged branch as available work. The sweep did not cause that — it multiplied
 * a defect that had been hiding behind a single row.
 *
 * Rows carrying this note belong in `done`, never in `not-started`, so unlike
 * `DRAFT_PLAN_NOTE` this sentence is what a DONE row says about a branch git
 * cannot account for. It names the phase because *why is there no branch* is
 * the reader's next question, and "the work landed elsewhere" is the answer.
 *
 * ONE SENTENCE FOR BOTH ROUTES INTO THE SECTION, and deliberately so. A
 * finished plan's branch reaches NOT STARTED as `open` when git has no ref for
 * it, and as `deferred` when the plan itself shelved it — `plot-sprint-support`
 * is annotated `deferred` and was measured under both readings on the same
 * board. The REASON is identical either way and the sentence already says it:
 * the work landed elsewhere, so no branch was needed. A second constant for the
 * shelved case would split one fact in two and re-open the gap that let
 * `deferred` rows skip the phase check for a slice.
 */
export const FINISHED_PLAN_NOTE = 'plan finished — no branch was needed';

/**
 * The note for a plan whose phase this board has never been taught.
 *
 * The allowlist's fallback, and it says the one honest thing available: the
 * phase is NAMED and the placement is admitted as a guess. A row reading
 * *plan phase `abandoned` — the board cannot place this* sends a reader to the
 * plan; a row silently filed as startable sends an agent to a branch nobody
 * decided on.
 *
 * Names the value verbatim rather than paraphrasing it, so the fix — teaching
 * the board the phase, or fixing a typo in the plan file — is visible from the
 * row itself.
 */
export function unknownPhaseNote(phase: string): string {
  return `plan phase \`${phase}\` — the board cannot place this`;
}

/**
 * WHAT A NOT-STARTED ROW IS WAITING FOR — as a value, never as a sentence.
 *
 * Three answers, and the split is by *what would move this*, which is the
 * question a reader scanning the section is actually asking:
 *
 *   `you`   a person must act — the plan is still Draft, or the branch was
 *           shelved. No clock is running; nothing in git can change it.
 *   `click` eligible and unclaimed. Available, and taking it is optional.
 *   `time`  blocked by an earlier slice. Nothing to do, ever — it resolves
 *           itself when its predecessor lands.
 *
 * THREE, NOT FOUR: deferred joins Draft. Both wait on a person, and they differ
 * only in *which* action — approve versus un-shelve — which the note already
 * says. The field answers the coarse question; the prose answers the fine one.
 *
 * A FIELD RATHER THAN A STRING MATCH, and this is load-bearing. `isStartable`
 * USED TO derive startability by comparing `note === ELIGIBLE_NOTE` — the
 * "parser for a format nobody declared" shape #175 removed from the PR cell,
 * which drops its answer silently the moment the wording drifts. It reads this
 * field now, and the prediction that made the case for the field came true in
 * the same change that added it: *blocked by an earlier slice* gained the slice's
 * name, so a rule matching that sentence would have gone quiet rather than
 * failed. Deriving a COLOUR that way would have been worse still.
 *
 * Follows `pr.state` (#165) and `stuck` (#183), both of which replaced exactly
 * this shape for exactly this reason.
 *
 * Null wherever the question does not arise — every row outside `not-started`.
 * A row that is being worked on is not waiting for anything.
 */
export const WaitingOnSchema = z.enum(['you', 'click', 'time']);
export type WaitingOn = z.infer<typeof WaitingOnSchema>;

/**
 * WHETHER A BRANCH HAS THE ONE FILE A WORKER IS TOLD TO READ FIRST.
 *
 *   `present` the brief is there. Nothing stands between this branch and a
 *             worker.
 *   `missing` it is not. `/plot-implement` writes it, and until it does a
 *             dispatch starts an agent that reads a file which is not there.
 *   `unknown` the question could not be answered — `.plot/briefs` itself would
 *             not be read, or nobody looked.
 *
 * THREE, AND THE THIRD IS THE POINT. `ClaimableSchema.briefExists` — the same
 * fact, answered for `/api/attention` since #236 — is a BOOLEAN that returns
 * `false` on any error, so *absent* and *could not tell* arrive as one value.
 * That is defensible there: a caller asking *what should I do next* over a
 * filtered set is being handed a path either way, and looking is its next move.
 *
 * It is not defensible on a ROW. A row is read by a person deciding whether to
 * start work, and *no brief — write one first* is a claim about a repository.
 * Made on the strength of an `EACCES`, it sends that person to write a file
 * that already exists. This is the board's own standing rule — stated at
 * `plot-board-probe.sh` for auth (`ok`/`failed`/`unknown`), at `conflicts_known`
 * for an unexamined branch, and at `verdict` for a phase the board cannot place:
 * **an unrecognised answer reads as *cannot verify*, never as the negative.**
 *
 * A FIELD RATHER THAN A SENTENCE, which is this file's other standing rule —
 * see `ELIGIBLE_NOTE` and `waitingOn`. The note says what a reader hears; the
 * field is what a consumer reads.
 */
export const BriefStateSchema = z.enum(['present', 'missing', 'unknown']);
export type BriefState = z.infer<typeof BriefStateSchema>;

/**
 * What a branch's brief writer is doing — see `briefWriter` and
 * `briefWriterState` in `@plot-pm/domain`.
 */
export const BriefWriterStateSchema = z.enum(BRIEF_WRITER_STATES);
export type BriefWriterStateValue = z.infer<typeof BriefWriterStateSchema>;

/**
 * The note for a branch an earlier slice is holding back — without the name.
 *
 * The unnamed form is the FALLBACK, not the default: a plan with no `###`
 * sub-headings has an unnamed slice and this is all that can honestly be said.
 * Where the name exists, `blockedNote` appends it, because *blocked by which
 * one?* is the reader's unavoidable next question and it costs one string.
 *
 * A constant plus a defined append, never a sentence assembled at three call
 * sites. Nothing new may be built on matching this prose — `verdict` on the row
 * is what a consumer reads, and `blockedBy` carries the name — but the prose
 * must still be one thing rather than many, or the next reader cannot tell
 * which spellings exist.
 *
 * THE COUNT RIDES WITH THE NAME, never without it. *blocked by Fold* answers
 * *which slice*; *— 2 outstanding* answers *how many branches are left in that
 * slice* — and "that slice" is only referable once it is named. So the count
 * decorates the named form and the unnamed fallback stays bare: a dangling
 * *— 2 outstanding* on *blocked by an earlier slice* would attach a number to a
 * slice the reader was never given. The number is the blocker slice's
 * non-deferred, unmerged branch count, matching `plot-fleet-scan.sh`'s own
 * arithmetic; the caller derives it, this only spells it.
 */
export const BLOCKED_NOTE = 'blocked by an earlier slice';

/**
 * `blocked by `Truth` — 2 outstanding` where the slice has a name and a count,
 * `blocked by `Truth`` where the count is absent, the bare sentence where the
 * slice itself is unnamed.
 */
export function blockedNote(wave: string | null, outstanding?: number): string {
  if (!wave) return BLOCKED_NOTE;
  return outstanding === undefined
    ? `blocked by ${wave}`
    : `blocked by ${wave} — ${outstanding} outstanding`;
}

/**
 * The note for a branch whose PR state could not be read from the origin.
 *
 * `unknown` is a GAP, not a state. An origin that could not be asked — a
 * spent GitHub quota, an unreachable Bitbucket, a Jenkins with no credentials
 * — propagates as *the question was not answered*, never as a value a verdict
 * can be computed from. This is the same rule `plot-host.sh` states for its
 * three-outcome issue ops and `plot-board-probe.sh` states for `auth`: being
 * wrong in the reassuring direction is the worst way to be wrong.
 *
 * A row carrying this note belongs in `waiting-on-you`, not `not-started`.
 * The slice verdict is WITHHELD, not negated: git answered and the branch
 * might well be eligible, but the board cannot say so without the host.
 *
 * Unlike `ELIGIBLE_NOTE`, this note does NOT make a row startable. The
 * distinction is a single boolean: a reader seeing this knows the
 * board is degraded, and `/plot-dispatch` would refuse the branch for the
 * same reason the row withholds the verdict.
 *
 * Host-agnostic deliberately — stated for *an origin*, not for the GitHub PR
 * map, so a backend added later inherits it instead of re-deciding.
 */
export const PR_UNKNOWN_NOTE = 'cannot read the PR — the host could not be asked';

/**
 * The entity graph is `@plot-pm/domain`'s, and is re-exported here unchanged.
 *
 * `Branch`, `PlanSlice`, `Plan` and `FleetReading` — with the enums
 * they are built from — moved out of this file into the domain package. They
 * were never the board's: they are what a branch, a slice and a plan ARE, and
 * they lived here only because the board was the first thing to need a name for
 * them. The view schemas below still reference them, and so do 53 importers.
 *
 * RE-EXPORTED RATHER THAN RE-IMPORTED AT EACH SITE, deliberately. Every import
 * path in the board stays exactly as it was, so the diff of the move is the
 * move and nothing else. Collapsing these re-exports would touch 53 files for
 * no behaviour change; it is a later, separable decision.
 */
export {
  BranchStateSchema,
  WorkerStateSchema,
  WorkerActivitySchema,
  PlanSchema,
  FleetReadingSchema,
};
export {
  BranchSchema,
} from "@plot-pm/domain";
export type {
  BranchState,
  WorkerState,
  WorkerActivity,
  Branch,
  FleetReading,
} from "@plot-pm/domain";

/**
 * THE MONITORS' VOCABULARY — what the three monitors publish, re-exported here
 * for the same reason the pulse schemas are: a consumer reading a row's
 * `findings` needs the shape, and every board import path stays as it was.
 */
export { FindingSchema, MonitorNameSchema };
export { FindingNameSchema, currentFindings, findingReading, isErrand, monitorSubject } from "@plot-pm/domain";
export type { FindingReading, FindingVerdict } from "@plot-pm/domain";
export type {
  Finding,
  FindingName,
  MonitorName,
} from "@plot-pm/domain";

/**
 * THE SLICE ENTITY — a Slice belongs to one plan, a Wave is the fleet's cohort
 * and is persisted nowhere (`DESIGN-slice.md`).
 *
 * The board once re-exported these under the name `Wave`, so the domain's
 * rename and the board's call-site churn could be reviewed as distinct claims.
 * Both have landed; the aliases are gone and the board says `Slice`.
 *
 * `SliceSchema` below is the board's own derived per-`(plan, name)` render
 * state. It was called `WaveSchema` until every one of its 58 instances on this
 * estate was measured holding exactly one branch — which is a Slice, not the
 * fleet cohort. The domain's `Wave` (`entities/wave.js`) is the cohort and is
 * untouched; nothing in the board means it.
 */
export {
  PlanSliceSchema,
  SliceVerdictSchema,
} from "@plot-pm/domain";
export type {
  SliceVerdict,
  PlanSlice,
} from "@plot-pm/domain";

/**
 * One line of `plot-fleet-scan.sh --stream`.
 *
 * The scan takes 18 s on 84 branches and a board that renders nothing for that
 * long looks broken, so the same derivation is emitted as it resolves: one
 * `plan` line per plan the moment that plan is fully derived, then one
 * `reading` line carrying the identical document `--json` prints whole.
 *
 * The terminal `reading` line is what says the scan FINISHED. A consumer that
 * has seen plan lines and no reading line holds a partial answer and must say
 * so — and it cannot infer completion from the pipe closing, because a killed
 * scan closes it too.
 *
 * A discriminated union rather than two optional fields: `kind` is what a
 * reader switches on, and an object carrying neither (or both) should fail to
 * parse rather than be interpreted.
 */
export const FleetScanLineSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('plan'), plan: PlanSchema }),
  z.object({ kind: z.literal('reading'), reading: FleetReadingSchema }),
]);
export type FleetScanLine = z.infer<typeof FleetScanLineSchema>;

/**
 * Groups are ordered by what they ask OF YOU, not by plan: review it, nothing,
 * nothing, go check whether it died, decide whether to start it. Sorted this
 * way the list is workable top to bottom.
 *
 * "ONLY `working` IS POPULATED, SO WALK AWAY" USED TO BE THE RULE HERE, AND IT
 * NO LONGER HOLDS. A `waiting` agent belongs in `working` — it is an agent, not
 * a result, and the section answers *who is working?* — but what unblocks it is
 * an answer from a person. So a populated `working` section may still hold one
 * row that wants you, and its note is what says so.
 *
 * That is a smaller loss than it reads as, and it is the honest trade. The
 * alternative kept the walk-away rule by filing waiting agents under
 * `waiting-on-you`, where they arrived carrying nothing that section is built
 * to show — no PR, no checks, nothing to inspect on the host — and where every
 * operator counting agents in `working` undercounted the ones that had stopped
 * to ask. A rule that is checkable at a glance is worth less than a section
 * whose membership is true.
 */
export const WaitingGroupSchema = z.enum([
  'waiting-on-you',
  'working',
  'waiting-on-machine',
  'quiet',
  'not-started',
  'done',
]);
export type WaitingGroup = z.infer<typeof WaitingGroupSchema>;

/**
 * A SLICE the contract carries — the entity `plan → wave → branch` names in the
 * middle, given a place to live for the first time.
 *
 * Until now a slice existed only as ROWS THAT SHARE A STRING: every `AgentRow`
 * carries `wave` (its name) and `verdict`, and anything a slice *has* — its
 * section, its completeness, the branches under it — was re-derived at every
 * call site that asked, from a predicate the asker chose. Measured: 33 call
 * sites reached for `.wave`, and five defects were those derivations
 * disagreeing (`the-wave-is-a-thing-the-board-can-hold`). This is the same move
 * the board already made one level down, when `TupleRow` replaced two row
 * components with one thing that has a `kind`: **the abstraction goes where the
 * repetition is, not into the renderer.**
 *
 * DERIVED ONCE, SERVER-SIDE — `deriveSlices` in `fleet.ts`, where the scan's
 * verdicts already are. The renderer must not recompute any part of it. The
 * same rule `kind` settled: *a derivation is a guess with a rule attached, and
 * the server is the only place that knows why the row exists.*
 *
 * A SLICE HAS A `verdict` AND INHERITS A `phase`; IT NEVER HAS A PHASE OF ITS
 * OWN. Every slice of a plan shares that plan's phase — measured across the
 * estate, zero plans have slices reporting different phases — so a phase on the
 * Slice would be a field that only ever repeats the plan's. It is deliberately
 * absent; read the plan's phase where a slice's phase is wanted.
 */
export const SliceSchema = z.object({
  /**
   * WHICH PLAN this slice belongs to — the plan's basename, exactly as a row
   * carries it in `plan`. Half of a slice's identity: names repeat across plans
   * (`Tracer`, `Implementation`), so `plan` alone does not name a slice and
   * `name` alone does not either. The pair is the id `openSlices` already keys
   * on and `sliceKeyOf` already spells; this field is its first half.
   */
  plan: z.string(),
  /**
   * THE SLICE'S NAME — its `### ` heading in the plan file, or `(unnamed)` where
   * the plan divided its work into no named slices. `UNNAMED_SLICE` is the value
   * the server already substitutes on a row (`fleet.ts`, `wave.name || …`), and
   * the same value is carried here so a consumer joining a Slice to its rows
   * reads one spelling from both. A slice with no name is NOT hidden and does not
   * fail — six such slices exist, all in plans predating the naming convention.
   */
  name: z.string(),
  /**
   * THE BRANCHES this slice HOLDS, by name — its contents, whatever each
   * branch's individual state. The containment link, pointing DOWN: a slice has
   * branches, a branch does not have a slice. Zero-or-more, and this is the kind
   * that uses the upper end of that: a five-branch slice lists five.
   *
   * Names rather than whole rows, because the rows already travel in `rows` and
   * a consumer that wants a branch's full state joins on the name. Carrying the
   * row twice would be two copies of one fact, the drift this entity exists to
   * end.
   */
  branches: z.array(z.string()),
  /**
   * THE SCAN'S VERDICT for the slice — `complete | eligible | blocked`,
   * forwarded UNCHANGED from `plot-fleet-scan.sh`. Never re-derived here: the
   * scan aggregated every branch and answered, and this is that answer
   * travelling outward.
   *
   * NULL WHERE THE SCAN REPORTED NONE — a pulse from a scan whose verdict this
   * board does not recognise, the same honest absence `AgentRow.verdict`
   * keeps. Absent is not a guess; a slice with null here has no verdict a
   * consumer may assert.
   */
  verdict: SliceVerdictSchema.nullable(),
  /**
   * THE ONE SECTION this slice belongs in — derived once, here, so no consumer
   * has to pick a predicate and disagree with the next one.
   *
   * A slice whose every non-deferred branch is merged is `done`; otherwise the
   * slice is where its UNFINISHED work is, which for a slice is `not-started` —
   * `the-wave-is-a-thing-the-board-can-hold` settles that a slice never reaches
   * `working` (an agent works, a slice does not) or `waiting-on-machine` (a slice
   * is not a build). This is the slice-level answer; a branch's own `group` is
   * finer and stays on the row.
   *
   * Derived from `complete` below rather than from `verdict`, and the two agree
   * on a healthy fleet — but completeness reads the branch states directly, so
   * a slice with a merged branch and an open one cannot report `done` however
   * its verdict reads. The mixed `Inverted` slice is the case this closes: one
   * merged branch, one open, and the scan still calling the slice unfinished.
   */
  section: WaitingGroupSchema,
  /**
   * WHETHER EVERY NON-DEFERRED BRANCH IS MERGED — the slice's completeness,
   * asked once and answered the same everywhere it is read.
   *
   * A deferred branch is exempt: `plot-deliver` skips deferred branches in its
   * own completeness gate, so `{merged, deferred}` is a complete slice and
   * `{merged, open}` is not. A slice with only deferred branches (nothing to
   * merge) is complete — there is no unfinished work in it.
   *
   * SEPARATE FROM `verdict`, deliberately. `verdict` is the scan's aggregate;
   * this reads the branch states this payload carries. They agree today, and
   * keeping both lets a consumer that has one check it against the other rather
   * than choosing which to trust.
   */
  complete: z.boolean(),
  /**
   * HOW MANY SLICES THE PLAN DECLARES — the count a plan row needs to decide
   * whether to show a separate slice row.
   *
   * A plan with exactly one slice renders that slice's status on the PLAN row
   * rather than nesting a slice row beneath it: the slice adds no information
   * beyond what the plan itself says, and a second row costs vertical space
   * without earning it. The test is `planSliceCount === 1`, evaluated on the
   * DECLARED slice count (the plan's `### ` headings), not on how many remain
   * unfinished.
   *
   * Defaulted so a pulse from a server predating this field still validates:
   * absent means *show every slice row*, and 2 is the minimal count at which
   * every slice row appears. Null would be the honest shape for *unknown*, but
   * a client ternary that read `planSliceCount === 1` would treat `null` as
   * *multi-slice* anyway, and a default of 2 is that same rule spelled once.
   */
  planSliceCount: z.number().default(2),
  /**
   * The pulse's merge answer for the slice: `merged`, `open`, or `none` for a slice holding only deferred branches, which no count includes. Absent from a server predating the field.
   */
  merge: z.enum(['merged', 'open', 'none']).optional(),
  /**
   * The PR that merged the slice and when, from a MERGED row of a complete PR index. Absent where the index is missing, partial or holds no such row.
   */
  mergedFact: z.object({ pr: z.number().optional(), mergedAt: z.string().optional(), commit: z.string().optional() }).optional(),
});
export type Slice = z.infer<typeof SliceSchema>;

/**
 * The four ways a branch can be unable to MOVE — as distinct from what it IS.
 *
 * `classify` answers *what is this branch*: claimed, eligible, blocked, working.
 * None of its answers can say *this cannot advance without someone doing
 * something*, and on 2026-08-17 five branches got stuck in one afternoon while
 * every one of them read as normal. The sharp case is `unpushed`: from outside,
 * a rebase that stayed local is indistinguishable from an agent that stopped.
 *
 * FOUR VALUES, NOT ONE LABEL. *Stuck* as a single word is the
 * one-label-many-states defect this board keeps removing, and here the four
 * differ in the only way that matters — what happens next:
 *
 * | value              | what it means                                        |
 * |--------------------|------------------------------------------------------|
 * | `artifact-conflict`| the conflict set is EXACTLY the build artifact       |
 * | `conflict`         | a conflict needing judgement                          |
 * | `unpushed`         | commits exist that only this machine can see          |
 * | `ci-failing`       | the host reports a failed check — evidence, no verdict |
 *
 * `artifact-conflict` and `conflict` are not degrees of one thing. The first
 * has a resolution whose correctness a rebuild and a CI no-diff gate can prove
 * without anyone reading a diff; the second does not, and the difference is
 * decided by the conflict SET rather than by which files appear in it.
 */
export const StuckStateSchema = z.enum([
  'artifact-conflict', 'conflict', 'unpushed', 'ci-failing',
  // TWO PLANS CLAIM THIS BRANCH — a fifth reason a branch cannot move, and it
  // belongs here for the reason the other four do: nobody can act on it until a
  // person decides. `plot-dispatch` would hand an agent one of two briefs and
  // there is no way to know which, so the branch is stuck in the strict sense.
  //
  // The same shape as `conflict` one level up: that one is *two branches
  // disagree about a file*, this is *two plans disagree about a branch*.
  //
  // Found because the board FLASHED. Two rows for one branch shared a
  // `rowKey` (`repo/branch`, no plan), so each pulse one overwrote the other's
  // remembered `wave`, saw a difference, and lit the change mark — for hours,
  // on a branch nobody had touched. Reported as *"why do always the same two
  // waves flash if no one is changing them"*.
  'double-claimed',
  // A SLICE HOLDING SEVERAL BRANCHES — invalid, and the sixth reason a branch
  // cannot move cleanly.
  //
  // The model, settled with the operator 2026-08-21: a tracer or spike produces a
  // REFINED PLAN; that plan is cut into slices; and **each slice is carried out
  // in exactly one branch and one worktree**. So `plan → * wave → 1 branch`, and a
  // slice with five branches means the plan was never re-sliced after its spike.
  //
  // Measured on this estate: **49 slices hold one branch, 8 hold more** — and 7 of
  // those 8 are already `complete`, so they shipped before the model was stated.
  // The one unfinished case is `opus5-longhorizon-hardening :: Implementation`:
  // five branches, `blocked`, 26 days, behind a tracer whose PR is green and
  // unmerged. Exactly the failure the tracer exists to prevent.
  //
  // REPORTED, never repaired here. Re-slicing needs NAMES for the new slices, and
  // naming is judgement — which disqualifies it from the deterministic,
  // judgement-free kind of fix a script could ever be licensed to perform
  // automatically. It is its own plan.
  'unsliced-wave',
]);
export type StuckState = z.infer<typeof StuckStateSchema>;

/**
 * The build artifacts whose conflicts resolve mechanically — the paths for
 * which `artifact-conflict` may be reported.
 *
 * Named in the contract rather than in the detector because both sides of this
 * plan read it, and a second copy would let the two drift into disagreeing about
 * which files are special.
 *
 * Their resolution is provable rather than conventional, which is what earns
 * them a name at all: `.gitattributes` marks each `-merge`, so git keeps one
 * side whole and writes no conflict markers; `build.mjs` embeds no timestamp and
 * no randomness, so a rebuild's output does not depend on which side was kept;
 * and CI's no-diff gate fails the build if a committed artifact does not match a
 * fresh rebuild.
 *
 * A SET SINCE 2026-09-06, and the widening cost a repair to find. PR #727
 * conflicted in `plot-registryd.mjs` — a `-merge` bundle with a deterministic
 * rebuild, exactly the licensed case — and the resolver refused
 * `not-artifact-only` against a list naming only `board-server.mjs`. Hours later
 * the same branch conflicted in `board-server.mjs` and was repaired
 * automatically: same class of conflict, opposite outcome, one filename apart.
 *
 * **DERIVED SINCE 2026-09-07, AND THIS IS NO LONGER A LIST.** It is re-exported
 * from `bundles.generated.ts`, which `build.mjs` writes from its own
 * `shippedX = path.join(…)` declarations. Adding a bundle to the build and
 * rebuilding is now the whole change; this file needs no edit.
 *
 * That is the defect it removes. Typed out here, the list drifted three times in
 * one evening — 9, then 10, then 11 entries against a build emitting one more
 * each time — and every drift surfaced as an UNRELATED branch's CI failing on a
 * bundle it never touched. A bundle added in one PR must not be able to fail
 * another branch's CI.
 *
 * **THE THIRD READER, NOT A FOURTH DEFINITION.**
 * `scripts/check-bundle-attributes.sh` derives from those same declarations;
 * the generator uses its regex. The shell and the TypeScript still cannot
 * import each other, so `test/reconcile/bundle-attribute-gate.test.mjs`
 * asserts SET EQUALITY between them — "asserted by a test rather than
 * trusted."
 *
 * **THE RE-EXPORT IS DELIBERATE.** Four TypeScript modules import this name
 * from the contract, and how the value is obtained is not their business.
 * Repointing them at the generated path would spread a generated filename
 * across four files — a list again, wearing a hat — and would break the one
 * property the contract exists for: `isBoardArtifact` below and its callers
 * read ONE name from ONE place.
 *
 */
export { BOARD_ARTIFACT_PATHS } from './bundles.generated.js';
import { BOARD_ARTIFACT_PATHS } from './bundles.generated.js';

/**
 * Is this path one of the generated build artifacts?
 *
 * A HELPER RATHER THAN A BARE `.includes` AT EACH SITE, so every caller asks
 * the question the same way.
 *
 * **It answers about ONE path and decides nothing.** Whether a conflict SET is
 * artifact-only is `isArtifactOnly`'s question, and the difference matters:
 * asking *is a bundle among the conflicts* would classify a conflict that also
 * touches source as one the merge-base restore fixes.
 *
 * @param path A repo-relative path, as `git diff --name-only` spells it.
 * @returns Whether the path is in {@link BOARD_ARTIFACT_PATHS}.
 */
export const isBoardArtifact = (path: string): boolean =>
  BOARD_ARTIFACT_PATHS.includes(path);

/**
 * What is stuck about a branch, and the evidence that produced it.
 *
 * EVIDENCE TRAVELS WITH THE STATE, always. A row that says *stuck* and makes the
 * reader go find out why has moved the ten minutes of log-reading rather than
 * removed it — which is the cost this whole detection exists to pay off.
 */
export const StuckSchema = z.object({
  state: StuckStateSchema,
  /**
   * The plans that each claim this branch — two or more on `double-claimed`,
   * empty on every other state.
   *
   * NAMED rather than counted, for the reason `shrinkNote` states about the
   * pulse: *"3 plans became 2 makes the reader open a terminal to find out
   * which"*. Resolving this means editing one of the two plan files, so the row
   * has to say which two.
   */
  claimedBy: z.array(z.string()).default([]),
  /**
   * The sibling branches sharing this branch's slice — two or more on
   * `unsliced-wave`, empty on every other state.
   *
   * NAMED rather than counted, for the reason `claimedBy` states: repairing this
   * means slicing the slice into one per branch, so the row has to say which
   * branches are entangled.
   */
  sliceSiblings: z.array(z.string()).default([]),
  /**
   * The conflicting paths, for the two conflict states — [] for the other two.
   *
   * Carried verbatim so a reader can check the classification rather than
   * take it: *exactly the artifact* is a claim about a set, and the set is
   * right here to be counted.
   */
  conflicts: z.array(z.string()).default([]),
  /**
   * Commits this machine has that the remote does not — `unpushed` only, 0
   * elsewhere.
   *
   * True ONLY on the machine doing the looking, which is exactly why this is
   * reported and never fixed: pushing someone else's uncommitted judgement is
   * not a mechanical act, and the branch reads 0 everywhere else.
   */
  localAhead: z.number().default(0),
  /**
   * What the branch changes — `ci-failing` only, and EVIDENCE rather than a
   * verdict.
   *
   * The row states the failing check, these paths, and the branch's own recent
   * history; a human concludes. Nothing maps a failing step to a changed path:
   * that table is unmaintained by construction and goes silently wrong the first
   * time a workflow is restructured.
   */
  changedPaths: z.array(z.string()).default([]),
  /**
   * WHICH checks failed, by name — `ci-failing` only, [] elsewhere.
   *
   * The FIRST LINE the row prints for a failing check, and the one that was
   * already in the payload and thrown away. *CI failed* sends a reader
   * to the Actions tab; *CI failed — step: Install Playwright browser* often
   * ends the investigation there.
   *
   * [] means *no names available* — an older adapter, or a host that carries no
   * rollup — never *nothing failed*. `state` is what says a check failed.
   */
  failingChecks: z.array(z.string()).default([]),
  /**
   * The branch's OWN recent CI runs, newest first — `ci-failing` only.
   *
   * The SECOND LINE the row prints (the third of the three facts, and the last
   * of the two the row still shows — see `changedPaths`), and the one that
   * decided the 2026-08-17 case: the `403` was transient, and what proved it was that the same branch
   * had been green two minutes earlier. A real failure presents identically in
   * every other respect, which is exactly why this is reported and not
   * concluded from.
   *
   * NOTHING COMPARES THESE RUNS. The row states them; a human reads the evidence
   * and concludes in seconds what took ten minutes of log-reading. Deciding
   * instead would mean a heuristic mapping failing steps to changed paths — a
   * table nobody maintains, which goes silently wrong the first time a workflow
   * is restructured.
   *
   * [] where the host cannot answer (Bitbucket has no run listing) — which
   * renders as *unavailable*, never as *this branch has never failed before*.
   */
  runHistory: z.array(z.object({
    workflow: z.string().default(''),
    /** success · failure · cancelled · in_progress … verbatim from the host. */
    conclusion: z.string().default(''),
    /** ISO 8601, as the host reported it — never reformatted here. */
    startedAt: z.string().default(''),
    url: z.string().default(''),
  })).default([]),
});
export type Stuck = z.infer<typeof StuckSchema>;
export type StuckRun = Stuck['runHistory'][number];

/**
 * Where a running process lives: on the git HOST, or on THIS machine.
 *
 * TWO VALUES, because the reader's next move differs and nothing else about the
 * entry does. A `host` process is inspected on the git host — the run page, the
 * check name, someone else's machine doing the work. A `local` process is
 * inspected HERE: its pid is on this box and `ps` will answer for it. One label
 * over both would send a reader to the wrong place, which is the
 * one-label-many-states shape this contract keeps splitting apart.
 *
 * It is also the honesty boundary. A `local` process is observable only on the
 * machine doing the looking — the same rule `localDirty`, `localLocked` and
 * `localAhead` each carry — so a board on another host reports none of them.
 * Naming the origin is what keeps an empty list from reading as *nothing is
 * running anywhere*.
 *
 * `local` HAS NO PRODUCER SINCE 2026-08-20 and is kept anyway. The one writer
 * was `machineProcesses`, pushing an entry for every running worker, and that
 * put agents in WAITING ON A MACHINE — an agent IS the machine, so it is never
 * the thing you wait on. The variant stays because this is a WIRE contract: the
 * board's page is a built artifact a reader may have open across a restart, so
 * an older server can still hand this client a payload carrying one, and a
 * narrowed enum would fail to parse it — trading a stale entry for a blank
 * page. Nothing renders from it: membership is `group` alone (`inMachineSection`).
 */
export const MachineProcessOriginSchema = z.enum(['host', 'local']);
export type MachineProcessOrigin = z.infer<typeof MachineProcessOriginSchema>;

/**
 * One process this board can see running for a branch.
 *
 * A PROCESS IS NOT A HOLDER, and that distinction is the whole reason this
 * exists as its own entity rather than as another field on the row. The board
 * has two sections asking two different questions:
 *
 * | Section              | Lists     | An entry is                |
 * |----------------------|-----------|----------------------------|
 * | WORKING              | agents    | *this agent is on `bug/x`* |
 * | WAITING ON A MACHINE | processes | *CI is running for `bug/x`* |
 *
 * One row per branch cannot express both, and two measured cases prove it. An
 * agent that exited cleanly while its checks still ran belonged to NEITHER
 * section under a holder-keyed rule — no agent held it, and its checks had not
 * landed. An agent watching its own CI belongs to BOTH, and a single `group`
 * must pick one and be wrong about the other. The same branch appearing twice
 * is not duplication: the entities differ, and each entry names its branch so
 * two rows never read as one repeated.
 *
 * EVIDENCE, NEVER A FORECAST. `evidence` says what was OBSERVED — *a test run
 * is in progress here* — and no field carries a remaining time, because nothing
 * measures when a local run ends. A countdown nobody can honour is the shape
 * this repo removes rather than adds, and Principle 3 puts the conclusion with
 * the human: the scan collects, the reader decides whether to wait.
 */
export const MachineProcessSchema = z.object({
  origin: MachineProcessOriginSchema,
  /**
   * What was observed, as a sentence — the row's own words for this process.
   *
   * A SENTENCE BESIDE A VALUE, not instead of one. `origin` is what a consumer
   * branches on; this is what a person reads, and it exists because *a machine
   * is working* is useless without saying WHICH machine and on what. Composed
   * where the facts are, never parsed by anyone — the standing rule at
   * `ELIGIBLE_NOTE`: nothing new may be built on matching prose.
   */
  evidence: z.string().default(''),
  /**
   * The pid, for a `local` process — "" for a host one, which has none here.
   *
   * Carried so a reader can go LOOK rather than take the row's word for it, the
   * same standing `worker_pid` has. Never re-derived on the far side: `kill -0
   * 0` signals the whole process group and succeeds, so liveness is decided once
   * in the shared classifier and this value only ever renders.
   */
  pid: z.string().default(''),
});
export type MachineProcess = z.infer<typeof MachineProcessSchema>;

export { RELEASE_BRANCH };

export const AgentRowSchema = z.object({
  /** Constant today. Present so the second repo is an addition, not a rebuild. */
  repo: z.string(),
  /**
   * WHAT THIS ROW IS — see {@link RowKindSchema} for the seven and for why this
   * is a field rather than something the renderer works out.
   *
   * Set by the server at every site that creates a row, and read by the tuple
   * row as slot 2. It ends two defects in one move: the phase column that read
   * four different sorts of word depending on the plan's slice count, and the
   * hover-only tooltip that was the only place a row said what kind of thing it
   * was. A label the reader can see, stated once.
   *
   * Defaults to `branch` so a pulse from an older server still validates — and
   * `branch` rather than a nullable, because every row this board has ever
   * emitted from a pulse IS a branch row: the default is the truth about the
   * payloads that predate the field, not a placeholder standing in for one.
   */
  kind: RowKindSchema.default('branch'),
  branch: z.string(),
  /** Display name: the plan file without its date prefix or `.md`. */
  plan: z.string(),
  /**
   * The plan's FILENAME (basename, with date prefix and extension) — what
   * `/plan/<file>` needs. Kept beside `plan` rather than reconstructed from it,
   * because stripping the date is lossy and no consumer should have to guess
   * it back. Defaults to "" so an older pulse still validates; a row with none
   * renders its plan as plain text.
   */
  planFile: z.string().default(''),
  /**
   * The ACTIVE SPRINT whose member list names this row's plan — its slug — or ""
   * where no active sprint lists it. `""` covers three cases at once: a row with
   * no plan (`planFile: ''` — a release row, an unplanned PR), a plan no active
   * sprint commits to, and every pulse that predates this field.
   *
   * MEMBERSHIP IS THE SPRINT FILE'S, not the plan's `Sprint:` field. A sprint
   * lists its plans as `- [ ] [slug]` lines (see {@link SprintMemberSchema}), and
   * that list is complete by construction — a person edits it when they commit.
   * The plan's own `Sprint:` field names the one sprint `sprintOfPlan` answers,
   * and `plot-sprint-member.mjs` writes it with the member line. Plans listed
   * before that writer existed may still lack it: 19 were listed and 5 carried
   * the field, so this join stays on the member list.
   *
   * SET WHERE THE ROW IS CREATED, in the server, by joining the row's plan slug
   * to that member list — never derived in the renderer from `planFile`. `kind`
   * learned this lesson in this same file: a derivation is a guess with a rule
   * attached, and it goes wrong first on the rows that have no plan. The client
   * reads the value; it does not compute it.
   *
   * ONE SLUG, not a list: where two sprints are Active and both list a plan, the
   * FIRST active sprint wins — deterministic, matching the first-wins dedup the
   * member list itself uses. The filter that renders one control per active
   * sprint is a later slice's concern; this field only records which sprint claims
   * the row.
   *
   * A VIEW, never a fetch: this field exists so the client can HIDE out-of-sprint
   * rows. It does not narrow what the pulse collects — the server fetches every
   * plan once and the cache is shared across consumers.
   */
  sprint: z.string().default(''),
  /**
   * The version a RELEASE row is about — `2.7.0` — or "" on every other row.
   *
   * **Read from `package.json` on the release branch, never derived.** That
   * distinction is the whole licence for this field. `releaseVersion` used to
   * refuse the question, and its reason was exact: *"deriving 2.7.0 from a
   * changeset file would mean reading and summing pending bumps, which is what
   * would this ship — the question the plan explicitly refuses to answer on a
   * board."*
   *
   * On a `changeset-release/*` branch that sum is **already computed**:
   * changesets has consumed the `.changeset/*.md` files and written the new
   * version into `package.json` on that branch. Verified 2026-08-20 —
   * `origin/changeset-release/main:package.json` reads `2.7.0` where `main`
   * reads `2.6.0`. Reading a file the release tool wrote is reading a FACT; the
   * refusal stands against the board computing what a release would contain.
   *
   * "" where the file cannot be read — an unreadable ref, a repo whose root
   * package carries no version — and the row then names its PR number, which is
   * the honest fallback rather than an invented tag.
   */
  version: z.string().default(''),
  /**
   * Where a RELEASE row's release is — a `ReleaseStage` word, or "" on every
   * other row and on a release row whose stage was not read. The tuple row
   * shows it in the status slot; the domain's `releaseStageView` says whether
   * the approval is enabled.
   */
  releaseStage: z.string().default(''),
  wave: z.string(),
  state: BranchStateSchema,
  /**
   * WHY this branch was deferred, where the plan recorded a reason.
   *
   * `state: 'deferred'` says the branch will not be built; this says what
   * decided that. The two arrived separately: the plan file has carried the
   * sentence since April (`never created — the work landed directly on main`)
   * while `plot-plan-meta.sh` tested only for the annotation's PRESENCE, so the
   * board could put `deferred` beside `no commits` and never say the first was
   * the reason for the second. A reader with no access to the plan file saw a
   * branch nobody had started and no statement that nobody should.
   *
   * "" on every row that is not deferred, and "" on a deferred row whose plan
   * recorded no reason — read `state` to tell those apart. Defaulted so an
   * older pulse still validates.
   */
  deferredReason: z.string().default(''),
  /**
   * When the stored answer this branch's merge was read from was read,
   * ISO-8601 in UTC, where the host could not refresh it — the pulse's
   * `reading_age`. Absent on a fresh answer and on an older pulse.
   */
  readingAge: z.string().optional(),
  /**
   * Which board phase this ROW is in — derived from the PAIR (the plan's phase
   * and this branch's git state), never from the plan file alone.
   *
   * Derived from the PAIR because the two sources still disagree in the cases
   * that remain — a `deferred` branch reads from the plan phase, not its
   * commits, and a late commit under a `delivered` plan does not pull the row
   * back. (The `opus5-longhorizon-hardening` shape that first motivated this —
   * `Phase: Approved`, zero `Started:` records, real commits — no longer
   * diverges: approved is Development on both surfaces now that Design is its
   * own phase.)
   *
   * See `rowPhase` for the mapping and for the places the two sources disagree
   * deliberately. null where no phase can honestly be named — a plan whose
   * phase is rejected, superseded or simply unknown — and the cell then renders
   * empty rather than guessing a column.
   */
  phase: z.string().nullable().default(null),
  /**
   * The lifecycle state of the plan this row belongs to, as the domain's
   * `planStateOf` reads the plan's `State:` word — `draft` for an `idea/`
   * branch. `phase` above names a column and depends on the `Workflow phases`
   * map and the tracer rule; this field does not, and the Delivery tab places
   * a row by it. null where no state can be read: a planless branch, an
   * unrecognised word, or a row from a server that predates the field.
   */
  planState: PlanStateSchema.nullable().default(null),
  /**
   * The section this row renders under — or `null` for UNPLACED, a row the
   * board is currently unable to place.
   *
   * `null` ONLY ON A FAILED SCAN, and only for a row the last successful scan
   * never saw. Every other pass sends one of the six groups exactly as before.
   * See {@link sectionUnderFailure}: on a failed scan a row keeps the section
   * the last good scan gave it, and a row that scan never held has no
   * remembered answer to keep.
   *
   * SHOWN, NEVER SORTED. The row still reaches the client — hiding work the
   * board cannot classify would be its own lie — but it belongs to no section,
   * and least of all DONE. That is the whole point: five approved, unstarted
   * plans rendered under DONE as `merged` (#995) because a stale pulse was
   * re-classified rather than left alone.
   *
   * NULLABLE RATHER THAN A SEVENTH GROUP. `unplaced` as a `WaitingGroup` would
   * reach `GROUP_ORDER`, the collapse state persisted in localStorage, and every
   * consumer that switches on the six — teaching all of them about a state that
   * means *no section*. The absence is not a section and is not spelled as one.
   */
  group: WaitingGroupSchema.nullable(),
  /** Minutes since the branch tip, or null when there is no branch yet. */
  ageMinutes: z.number().nullable(),
  note: z.string(),
  /**
   * The PR for this branch, if the host reported one — IN ANY STATE. `url` may
   * be "" even when `number` is set — an older host CLI reports no address — and
   * the row then shows the number without a link rather than inventing one.
   *
   * **MERGED AND CLOSED PRs ARE CARRIED HERE, and that is deliberate.** This
   * read *the open PR* until 2026-08-20, and the narrowing was not a decision
   * about the contract so much as a leak from the server's cache: `prs` is
   * OPEN-only so that a merged PR never reaches `classify` and reopens a
   * question the merge closed, and the same map was also deciding the row's
   * link. Measured on this repo — #252, #253 and #254 were `MERGED` with real
   * URLs and deleted refs, and all three reached the row as `null` while the
   * plan name beside them was a link and the branch name was inert text.
   *
   * **A PR OUTLIVES ITS BRANCH.** That is the whole reason the field cannot be
   * open-only: the row a reader most wants to follow is the finished one whose
   * ref is gone, because the PR page is the only remaining record of it. See
   * `prOutranks` in `fleet.ts` for which PR a head with several of them yields.
   *
   * `state` is therefore `unknown` on a merged row — GitHub stops computing
   * mergeability once a branch lands — and consumers must not read that as an
   * outage. `hostCannotReportCi` excludes merged rows for exactly this reason:
   * a finished PR has no live condition to report, which is not the same claim
   * as a host that cannot report one.
   *
   * `state` and `draft` exist so the PR's condition travels as DATA rather than
   * as a sentence. Before them the row carried only `{ number, url }`, and every
   * other fact about the PR — green, draft, no checks — existed solely inside
   * `note`, assembled by different branches of the server's classifier. That is
   * why one row read `PR #57 green` and the next `PR #116, no checks`: nothing
   * downstream could make them agree, and nothing could render a badge from a
   * sentence without parsing it back apart.
   */
  pr: z.object({
    number: z.number(),
    url: z.string().default(''),
    /**
     * Offered for review, or still the author's — a DIFFERENT question from
     * `state`, and deliberately its own boolean.
     *
     * The two are independent: a draft has CI like anything else, and the
     * server's `draftNote` already says so ("draft, CI running"). Folding it
     * into `state` as a seventh value would destroy an answer the code already
     * produces, and it would rebuild a known defect — the classifier used to
     * short-circuit every draft before the checks were consulted, which is the
     * first of three reasons WAITING ON A MACHINE was never once populated.
     * A single-value state moves that short-circuit out of the classifier and
     * into the contract, where it is harder to see and shared by every consumer.
     */
    draft: z.boolean().default(false),
    /**
     * What the PR is waiting for, as a value.
     *
     * - `green` — every check concluded successfully
     * - `pending` — genuinely queued or running; a machine is the blocker
     * - `failing` — a check failed, or one waits on a human click
     *   (`ACTION_REQUIRED`); see `plot-host.sh` for why those are one value
     * - `none` — the rollup is empty. No workflow ran, and the reason is that a
     *   person has not approved the run
     * - `conflicts` — the branch does not merge cleanly
     * - `unknown` — the host cannot report it (Bitbucket carries no rollup)
     *
     * **`conflicts` outranks `none` where both hold**, because it is the cause
     * and the other its consequence: GitHub starts no workflow for a PR that
     * does not merge, so a conflicting PR ALWAYS also reports an empty rollup.
     * A row saying `no checks` there tells the truth about the symptom and
     * withholds the reason — measured on PR #149 and PR #160, both of which read
     * `no checks` while GitHub said *this branch has conflicts*.
     *
     * **THIS FIELD IS THE WINNER OF `states`, AND STAYS.** It answers the
     * question most of its consumers actually ask — *the one thing this row
     * waits for* — and every one of them was audited before `states` was added
     * beside it rather than in place of it. What changed is that the losing
     * facts are no longer destroyed to produce it: see `states`.
     *
     * Defaults to `unknown` so an older pulse still validates, and because
     * unknown is the honest answer for a payload that predates the field —
     * absent is not clean.
     */
    // `closed` is the seventh, and it is not a check result — it is the PR's own
    // standing, which outranks every check. A closed PR is ABANDONED work, and
    // reporting `green` about it says *ready* where the truth is *given up*.
    //
    // Measured 2026-08-21: PRs #51-#55, closed as drafts 26 days earlier, all
    // rendered `green` + `draft`, so the board read *five reviews are waiting on
    // you* about a slice somebody deliberately dropped. They reach a row because
    // `prsByHead` keeps finished PRs on purpose — right about the LINK, and it
    // was silently deciding the STATUS too.
    state: z.enum(['green', 'pending', 'failing', 'none', 'conflicts', 'unknown', 'closed'])
      .default('unknown'),
    /**
     * EVERYTHING the PR is waiting for — a SET, because a PR can be waiting for
     * two things at once and `state` can only name one.
     *
     * The measured loss: a PR that both conflicts and has a failed check reads
     * `conflicts` and NOTHING SAYS THE BUILD FAILED. `state`'s own comment
     * documents the precedence as deliberate, and it is — for a single value.
     * The precedence was never the defect; producing it by *discarding* the
     * loser was. This field keeps both facts and lets each consumer decide
     * which it needs, which is the one-observable-two-causes shape this estate
     * keeps finding and removing.
     *
     * ORDERED BY PRECEDENCE, most-blocking first, so `states[0] === state` on
     * every row. That is asserted by a test rather than left as a convention:
     * two fields deriving one answer separately is exactly how a row's word and
     * its sentence come to disagree, and the contract already records that
     * failure twice (`classify` mirrors `prState`, and both say so).
     *
     * A row's SUBJECT is read from this, not from `state` — a conflict is
     * branch work and a failing check is PR work, so a PR carrying both leads
     * with the branch and names the build failure separately. That rule needs
     * both facts present to be expressible at all.
     *
     * `unknown` and `green` are ALWAYS ALONE. Neither composes with anything:
     * `unknown` means the host could not answer, so a second entry beside it
     * would claim knowledge the row does not have, and `green` means nothing is
     * outstanding, which is the absence of the other values rather than a peer
     * of them. Only the errands compose.
     *
     * Defaults to `[]` so an older pulse still validates. Empty is NOT a
     * seventh meaning — it is a payload that predates the field, and a consumer
     * that finds it empty must fall back to `state`, whose default (`unknown`)
     * is the honest answer there.
     */
    states: z.array(z.enum(['green', 'pending', 'failing', 'none', 'conflicts', 'unknown', 'closed']))
      .default([]),
    /**
     * The PR author's handle, as on {@link CardPrSchema}'s `author`. `''` —
     * or `undefined` from an older server — means the owner is unknown.
     */
    author: z.string().default(''),
    /**
     * The release row's approval reading — the head and the `plot/review` and CI
     * answers bound to it, for `releaseApprovable` in the domain.
     *
     * Every field is `.optional()`, NEVER `.default(...)`: absent means *the server
     * that wrote this payload predates the field or the index never held it*, not
     * *no review* and not *CI red*. The domain reads absence as not ready and the
     * server stays the only place that refuses by name.
     */
    open: z.boolean().optional(),
    headSha: z.string().optional(),
    checksSha: z.string().optional(),
    ciChecks: z.enum(['green', 'pending', 'failing', 'none', 'unknown']).optional(),
    plotReview: z.enum(['success', 'failure', 'pending', 'error', 'absent']).optional(),
    plotReviewSha: z.string().optional(),
    plotReviewJudged: z.enum(['success', 'failure', 'pending', 'absent', 'error']).optional(),
    plotReviewCheckedSha: z.string().optional(),
    /**
     * The row's last-update time and fleetd's held person-comment answer, for
     * `personCommentHolds`. `.optional()` for the reason `ciChecks` is: absent
     * means the index never held the answer, not *no comment*.
     */
    updatedAt: z.string().optional(),
    personComment: z.object({ head: z.string(), at: z.string() }).optional(),
  }).nullable().default(null),
  /**
   * Where this branch lives on the git host, or "" — the address the row's own
   * branch name points at.
   *
   * Composed by the server from `git remote get-url origin`, NOT derived from
   * the PR URL: that derivation works only for rows that have a PR, and
   * `not-started`, `quiet` and fresh claims — the rows where "go look at the
   * branch" is most useful — have none.
   *
   * "" in the two cases where no honest address exists: an origin whose host
   * shape the board does not recognise, and a MERGED branch, whose remote page
   * is gone. Both render as plain text, by the same rule `CardPrSchema` states
   * for PR links. Defaults to "" so an older pulse still validates.
   */
  branchUrl: z.string().default(''),
  /**
   * Days since the plan was approved, for a branch nobody has started — or null.
   *
   * A DIFFERENT CLOCK from `ageMinutes`, and deliberately its own field.
   * Everywhere else `ageMinutes` means "since the branch tip moved", measured in
   * minutes; this means "since the plan was approved", measured in days or
   * months. Overloading one field with two meanings is precisely the ambiguity
   * that makes `22d` (no commits for three weeks) unreadable beside `22d` (never
   * begun) — so the row labels it rather than merging it.
   *
   * Only unbegun branches carry it (see `unbegun`): a branch that exists has a
   * real tip age, and that is the better answer for it.
   *
   * null wherever the date is unavailable — a plan approved before Plot recorded
   * `Approved:` at all, or one whose record does not parse. Not zero, not "just
   * now": the same rule the PR countdown follows, for the same reason.
   */
  waitingDays: z.number().nullable().default(null),
  /**
   * Whether this branch carries no work: no commits, no claim, no PR.
   *
   * The server sets it through `hasNoWork`: true for `open`, and for `waiting`
   * or `blocked` where the scan's `own_state` under it is `open`. False for every
   * other state, `unknown` included, and for a `waiting` or `blocked` branch over
   * `unknown`. `waitingOnFor`, `waitingDays` and the client's `isUnbegun` read it.
   *
   * Absent on a pulse from a server that predates the field. The client then
   * reads `state === 'open'`, the only unbegun state such a server sent.
   */
  unbegun: z.boolean().optional(),
  /**
   * A local worktree for this branch has uncommitted changes — *someone is
   * editing*.
   *
   * The same fact `BranchSchema.local_dirty` carries, forwarded onto the
   * row unchanged. **Not new data**: the scan has produced it since #167 and
   * `rowsFromPulse` already reads it, but only to hand to `classify()` — after
   * which it was dropped, so no component could see it. A predicate about
   * activity has to run where the row is rendered, and the row is what arrives
   * there.
   *
   * Forwarded rather than re-derived, and that is the point: one scan, one
   * answer. A second reading on this side could disagree with the group the
   * first one produced.
   *
   * **LOCAL, and the marker that reads it must say so.** `fleet.ts` is explicit
   * that this is *"true only on the machine doing the looking, and false is what
   * every branch elsewhere reports"* — an agent on another machine produces no
   * dirty signal here, ever. So false means *not observable from this checkout*,
   * never *nobody is working*.
   *
   * Defaults to false so a pulse from an older server still validates. Absent
   * and "no worktree here" are the same statement — and by `ABSENT IS NOT
   * FALSE`, both leave the row UNMARKED rather than marked clean.
   */
  localDirty: z.boolean().default(false),
  /** Seconds since the newest write in this row's worktree — see
      `changed_ago_seconds`. Null where no write was observed.
      FOR DISPLAY ONLY: it is recomputed against `now` every scan, so it moves
      once a second whether or not anything happened. A change DETECTOR must
      watch {@link AgentRow.changedAt} instead. */
  changedAgo: z.number().nullable().default(null),
  /** The epoch second of that same newest write — stable between pulses, moving
      only when a commit lands, a file is written, or the worker's log grows.
      This is the field a change detector watches; see `changedAgo` for why the
      age cannot be. Null wherever the age is null. */
  changedAt: z.number().nullable().default(null),
  /**
   * A local worktree for this branch is holding `.git/index.lock` — a write is
   * in progress THIS INSTANT.
   *
   * `BranchSchema.local_locked`, forwarded the same way and for the same
   * reason. It is the sharpest signal the board has, it was fought for in
   * `board-survives-its-agents` on the argument that a locked worktree must
   * become its own signal rather than silence — and it landed in the contract
   * and stopped there. Producing a signal and never rendering it is a quieter
   * version of the defect that plan fixed.
   *
   * **It is also the one signal that can go stale before the next poll**, which
   * is why the row's marker echoes a seen lock for a few seconds rather than
   * reading this field alone: `.git/index.lock` lives from a fraction of a
   * second to a few seconds and `FLEET_POLL_MS` is 4 s, so most locks are born
   * and die BETWEEN two pulses. See `ActivityEcho`.
   *
   * Shares `localDirty`'s local-only limit, and defaults to false for the same
   * reason.
   */
  localLocked: z.boolean().default(false),
  /**
   * Commits this checkout holds that its remote does not — FINISHED WORK NOBODY
   * ELSE CAN SEE.
   *
   * Deliberately NOT part of the activity predicate, and the distinction is the
   * whole reason this field is its own: `localDirty` and `localLocked` mean
   * *someone is writing*, and this means the opposite — someone wrote, stopped,
   * and the result never left the machine. A branch nobody has touched for
   * hours can be ahead, and OR-ing this into activity would render that
   * stillness as motion.
   *
   * It is not nothing, either, and this repo has the receipt: on 2026-08-17 a
   * rebase that stayed local read from outside exactly like an agent that had
   * stopped, and cost PR #177 half an hour of dead CI. That is why it earns a
   * mark of its own rather than silence.
   *
   * A COUNT rather than a boolean: `2 commits ahead` and `40 commits ahead` are
   * different situations, and the number is free — the scan already has it.
   *
   * Shares the local-only limit of the two fields above (`fleet.ts:702` — *"true
   * only on the machine doing the looking"*), and defaults to 0 for the same
   * reason the others default to false: absent is not zero, it is unobserved,
   * and an unobserved row is marked nothing rather than marked clean.
   */
  localAhead: z.number().default(0),
  /**
   * What this row is waiting for — see `WaitingOnSchema`.
   *
   * Null outside `not-started`, and null is the honest answer there rather than
   * a fourth value: a row being worked on, or waiting on CI, is not waiting for
   * one of these three things. A consumer that finds null renders no colour.
   *
   * Defaults to null so a pulse from an older server still validates — and such
   * a pulse then renders exactly as the board does today: in words, no colour.
   */
  waitingOn: WaitingOnSchema.nullable().default(null),
  /**
   * WHETHER THIS BRANCH HAS ITS BRIEF — see `BriefStateSchema`.
   *
   * The fact the row was missing, and the one that decides whether *eligible*
   * can be acted on. `waitingOn: 'click'` above says the SLICE ordering is
   * satisfied; this says whether the branch has the specification a worker is
   * told to read first. Both are true of a startable branch and only the first
   * was ever reported, so nine rows read *eligible — nobody has taken it* on
   * 2026-08-19 and not one of them could be started.
   *
   * ALREADY MEASURED ELSEWHERE, AND THAT IS THE DEFECT RATHER THAN THE FIX.
   * `ClaimableSchema.briefExists` has answered this for `/api/attention` since
   * #236 — so an agent asking the API was told and a person reading the row was
   * not, because the two answers are built by different code from one repo.
   * This closes that, and closes it as a THIRD reader of the convention rather
   * than by importing `attention.ts`: see `briefState` in `fleet.ts` for why,
   * and `continue.ts`'s `briefPathFor`, which made the same choice first.
   *
   * `unknown` IS THE DEFAULT, and the choice is the opposite of `localDirty`'s.
   * There, absent and false are one statement — a machine with no worktree
   * honestly reports nothing. Here they are not: a server that never looked has
   * said nothing about the repository, while `missing` is a claim that would
   * send a reader to write a file. A pulse from a server predating this field
   * therefore renders as it always did — the note, with nothing added.
   *
   * ON EVERY ROW, not only the startable ones. The question *does this branch
   * have its brief* has an answer whatever the branch is doing, and scoping the
   * field to `not-started` would make a row's own history unreadable the moment
   * it moved. The RENDERER decides where saying so helps; see `AgentList.tsx`.
   */
  brief: BriefStateSchema.default('unknown'),
  /**
   * WHEN THIS BRANCH'S BRIEF WAS ASKED FOR, in epoch milliseconds — or null.
   *
   * The second state `brief: 'missing'` could not tell apart, and the reason
   * this field exists. Measured 2026-09-12 on the operator's own board:
   * `a-marker-names-its-writer` read *approved — nobody has taken it* while a
   * brief was being written for it, and the operator asked the question the
   * board could not answer — *"shall we indicate that the slice is claimed and
   * the brief is currently written?"*
   *
   *   nobody has asked for a brief   `approved — nobody has taken it`
   *   a brief is being written now   `approved — nobody has taken it`
   *
   * THE WRONG WORD SENDS THE OPERATOR TO THE WRONG COMMAND. `row-identity.ts`
   * draws that distinction for the adjacent case: *an operator told `nobody has
   * taken it` runs `/plot-dispatch`; an operator told this runs the thing that
   * helps.* A slice already having its brief written needs neither — it needs
   * waiting.
   *
   * **A TIMESTAMP RATHER THAN A VERDICT, and the age is all the renderer says.**
   * No liveness check and no staleness bound. Whether a writer is still running
   * is a question this deliberately does not answer: a process check tempted
   * this plan's own author to call an absent process a dead one, when a brief
   * writer that has not yet written is the normal case. Nothing measures how
   * long a brief takes — 60–75 seconds was typical on 2026-09-12 and one took
   * several minutes — so a threshold would be invented, and a wrong one reports
   * a healthy long brief as stalled. *Asked 40s ago* invites waiting; *the
   * writer died* invites a person to interrupt work that is proceeding normally.
   *
   * **NULL IS THE DEFAULT AND MAKES NO CLAIM**, the rule `brief` states above
   * and `waitingOn` before it: a pulse from a server predating this field
   * validates to null and renders exactly as the board does today, word for
   * word. A repository that never asks for briefs sees no change at all.
   *
   * It is also PER-MACHINE. A brief asked for elsewhere leaves no log here, so
   * the row falls back to *nobody has asked* — which is what this machine can
   * truthfully say. See `briefAskedAt`.
   */
  briefAskedAt: z.number().nullable().default(null),
  /**
   * The implement log's path, where the brief writer for this row's plan
   * recorded a non-zero exit and no other asker's log is newer — or null.
   *
   * **READ FROM THE RECORDED EXIT CODE, never from a process.** The same rule
   * `briefAskedAt` states above: a dead-looking log is not evidence of a dead
   * writer, since `#905`'s own author checked one twice, saw 0 bytes and no
   * process, and the writer had not died. A failure here is a recorded exit
   * code `implementStatePath` holds — a fact, not a liveness guess.
   *
   * **NULL WHILE RUNNING, FOR SUCCESS, AND FOR NO RUN AT ALL.** A running
   * writer keeps saying the age of the ask (`briefAskedAt` alone); a succeeded
   * one wrote the brief, so `brief` reads `present` and this field stays out of
   * the way. Null is also what a failure reads once another asker's log is newer
   * than it — see `briefFailed` in `brief-ask-log.ts`.
   *
   * **NULL IS THE DEFAULT AND MAKES NO CLAIM**, the same rule `briefAskedAt`
   * follows: a pulse from a server predating this field validates to null and
   * renders exactly as the board did before this field existed. The client
   * casts the fleet and never parses it, so a missing field would otherwise be
   * `undefined` in the renderer rather than this default.
   */
  briefFailed: z.string().nullable().default(null),
  /**
   * What this row's brief writer is doing — `writing`, `failed`, `asked`, or
   * `none`. See `briefWriterState` in `@plot-pm/domain`.
   *
   * **AN AGE CANNOT SAY A WRITER IS STILL AT IT, OR THAT IT IS DONE** — the gap
   * `briefAskedAt` leaves open, and `#1417` reports: the fleet carried only an
   * age while a writer worked, and an age never ends. `writing` is read from
   * the writer's own process for THIS branch (`readRunState`, pid-checked),
   * reversing #905's refusal for this one reading alone — `briefAskedAt` and
   * `briefFailed` keep their exact existing meaning.
   *
   * **`writing` HOLDS ONLY WHILE THE BRIEF IS STILL ABSENT.** A brief that
   * landed ends the question even for a pid still alive this instant — the
   * row's `startability` leaving `needs-brief` forces `none`, never `writing`,
   * whatever the process says.
   *
   * **A BRANCHLESS RUN NEVER READS `writing`.** A run given no branch marks
   * every brief-less sibling under the existing `asked` reading, as it did
   * before this field existed — widening `writing` to match would put the
   * indicator back on every sibling.
   *
   * **`'none'` IS THE DEFAULT AND MAKES NO CLAIM**, the same rule `briefAskedAt`
   * and `briefFailed` follow: a pulse from a server predating this field
   * validates to `'none'` and renders exactly as the board did before this
   * field existed.
   */
  briefWriter: BriefWriterStateSchema.default('none'),
  /**
   * fleetd's spent record for this branch: how many brief runs ended without a
   * brief, and the repository-relative log of the last one. Present while
   * fleetd asks no more for the branch; `null` where no record exists, and on a
   * pulse from a server predating this field.
   */
  briefSpent: z.object({ ends: z.number(), log: z.string() }).nullable().default(null),
  /**
   * The name of the earlier slice blocking this row — `waitingOn: 'time'` only,
   * null everywhere else.
   *
   * *Blocked by which one?* is the reader's unavoidable next question, and the
   * server is the only place that can answer it: `verdict` lives on the SLICE
   * (`PlanSliceSchema`) while the row carries only `wave`, its own name. So a
   * row cannot see that it is blocked, let alone by what — the fact must travel.
   *
   * Null rather than "" for absence, because a slice can legitimately be unnamed
   * (a plan with no `###` sub-headings). The note then reads *blocked by an
   * earlier slice* with no name — the old sentence, and still true.
   */
  blockedBy: z.string().nullable().default(null),
  /**
   * The verdict of the SLICE this row sits in — `complete`, `eligible`,
   * `blocked` or `unapproved`, forwarded from `PlanSliceSchema.verdict`.
   *
   * THE SAME VALUES AS THE SCAN'S, and reusing `SliceVerdictSchema` is the
   * decision rather than the default. A row does not classify itself here: it
   * repeats what the scan already decided about its slice, so a value this enum
   * carries is one the scan can say. That was written as "the same THREE
   * values, and a fourth would have to mean something the scan cannot say" —
   * and the fourth arrived by the only route that clause allowed: the SCAN
   * learned to say it. `unapproved` is emitted by `plot-fleet-scan.sh`, not
   * invented here. The row's OWN questions stay answered by fields that already
   * exist — `state` for its git shape, `group` for its section, `waitingOn` for
   * what would move it — and a second enum meaning almost the same thing is
   * still the drift this field exists to prevent.
   *
   * A FIELD RATHER THAN A STRING MATCH — the shape `ELIGIBLE_NOTE` proposed
   * above and declined to build, and the same argument `worker`, `waitingOn`
   * and `pr.state` each settled before it. Until this field existed the slice's
   * verdict survived onto the row only as PROSE: `ELIGIBLE_NOTE` for eligible,
   * `blockedNote()` for blocked, and NOTHING for complete — a `complete` slice's
   * merged branch says *merged*, which is true of the branch and silent about
   * the slice. So a consumer wanting the verdict had two sentences to match and
   * one case it could not reach at all.
   *
   * FORWARDED, NEVER RE-DERIVED, like its neighbours. `classify` returns it
   * beside the note it composed from the same input, so the field and the
   * sentence cannot disagree — which is the entire point of having both, and
   * what the tests assert as a pair.
   *
   * NULL WHERE THERE IS NO SLICE, which is two cases and both are honest
   * absences rather than defaults:
   *
   *   - a planless row (built from the PR map) belongs to no plan, so no slice
   *     has a verdict about it;
   *   - a pulse from a scan whose verdict this board does not recognise. ""
   *     and an unknown word are not the three values, and guessing one would
   *     put a confident claim where nothing was reported. Same rule as
   *     `planPhase` in `classify`: absent is not a guess.
   *
   * Defaults to null so a client talking to an older server still validates,
   * and null renders as nothing — exactly as the board reads today.
   */
  verdict: SliceVerdictSchema.nullable().default(null),
  /**
   * WHETHER THIS ROW CAN BE STARTED — see `StartabilityVerdictSchema`.
   *
   * Computed in `classify`, where the plan phase is in scope. Four verdicts:
   *
   *   `start-work`           the branch can be started now
   *   `needs-brief`          `/plot-implement` must write a brief first
   *   `waiting-on-approval`  the plan is Draft; approve it or leave it
   *   `someone-is-on-it`     `wip` or `claimed` — not yours to start
   *
   * NULL where the question does not apply: a MERGED branch has no startability
   * verdict — finished work is not someone working — and a row outside
   * `not-started` is already past the question. Also null where an older server
   * never computed it, so the client defaults gracefully.
   *
   * THE ROW RENDERS THIS, NOT `eligible`. `eligible` answers *has every prior
   * slice landed*, which is true on 26 rows and actionable on 5. This answers
   * *can I start this*, and every value is either actionable or explicitly
   * closes the question.
   *
   * `isStartable` READS THIS FIELD rather than re-deriving it, so the row and
   * the menu cannot disagree — the promise/refusal mismatch this field exists
   * to end.
   *
   * Defaults to null so a client talking to an older server still validates,
   * and null renders NO startability word at all — not a fallback to `eligible`,
   * which is the word this plan exists to remove.
   */
  startability: StartabilityVerdictSchema.nullable().default(null),
  /**
   * Why this branch cannot be started here, where the pulse reads it in
   * another repository (`foreign_repo`), as the domain's `branchForeignReason`
   * words it: `not startable here: it lives in <owner/repo>`. Absent for a
   * native branch and from an older server.
   */
  foreignReason: z.string().optional(),
  /**
   * Why this branch cannot move, or null — a fact ADDED to the row, never a
   * replacement for one.
   *
   * `group`, `state` and `note` all answer *what is this branch*; this answers
   * *can it advance*, and they are independent questions. A stuck branch keeps
   * the group it belongs to and gains this beside it — folding stuckness into
   * the group would put a conflicting PR and an unpushed rebase under one
   * heading, which is the one-label-many-states shape this row keeps splitting
   * apart.
   *
   * NULL IS THE COMMON CASE, and deliberately: a branch that is not stuck
   * produces nothing at all. A watcher that flags everything flags nothing, and
   * the whole value of this field is that a populated one is rare enough to
   * look at.
   *
   * Defaults to null so a pulse from an older scan still validates — and null
   * is the honest answer for a payload that predates the detection, which is
   * *nothing was looked for* rather than *nothing was found*.
   */
  stuck: StuckSchema.nullable().default(null),
  /**
   * What the scan found out about a worker on this branch —
   * `BranchSchema.worker`, forwarded onto the row unchanged.
   *
   * **Not new data**, and that is the whole justification. The scan has
   * produced these eight states since `plot-worker-state.sh` grew them, and
   * `rowsFromPulse` already reads them — but only to hand to `classify()`,
   * after which the value was dropped and survived onto the row solely as
   * PROSE inside `note`. The exact shape `localDirty` and `localLocked` were
   * in before they were forwarded, and it is forwarded here for their reason:
   * a consumer that needs the fact should read the fact.
   *
   * FORWARDED, NEVER RE-DERIVED. One scan, one answer. The pid-of-0 trap
   * (`kill -0 0` signals the whole process group and succeeds) was sprung once
   * by re-deriving liveness, and a structural test now asserts the check exists
   * exactly once, in the shared classifier. This field is a copy of that
   * classifier's verdict travelling outward — not a second opinion about it.
   *
   * A FIELD RATHER THAN A STRING MATCH, which is what `/api/attention` needed
   * and could not honestly have. `note` distinguishes *waiting on an answer*
   * from *stopped with work unfinished* in words only, and this file's standing
   * rule — stated at `ELIGIBLE_NOTE` and again at `waitingOn` — is that nothing
   * new may be built on matching prose: a reworded note does not break such a
   * consumer, it makes it quietly stop classifying. Two of these states
   * (`waiting`, `stalled`) name OPPOSITE moves — answer it versus resume it —
   * so a consumer silently losing the distinction is the precise defect the
   * split was made to end.
   *
   * Defaults to `elsewhere` so a pulse from an older scan still validates, and
   * because `elsewhere` is the honest reading of a payload that predates the
   * field: nobody could look, which licenses no claim about a worker either way.
   */
  worker: WorkerStateSchema.default('elsewhere'),
  /**
   * A fleetd fixer runs on this row's open PR now: `.plot/state/fixer-attempts/<pr>.json`
   * carries an `inFlight` mark. Read on the render clock for a planless open PR only —
   * the one row the loose-end rule asks — and absent everywhere else. Absent is not
   * false: a row whose record nobody read says nothing about a fixer.
   */
  fixerInFlight: z.boolean().optional(),
  /**
   * The `nobody` line of `.plot/state/run-log.tsv` that holds on this row's open PR head, as `nobodyHolds` answers:
   * fleetd found that no fleet actor will move the PR. `cause` is the hold reason or the fixer start refusal, `head`
   * the PR head the line names, `at` when fleetd wrote it. Absent where the log was not read or no line holds; absent
   * never says an actor will move the PR.
   */
  nobody: z.object({ cause: z.string(), head: z.string(), at: z.string() }).optional(),
  /**
   * The ticket and budget facts of a row held as `route-next-sprint`, from `.plot/state/tickets/<pr>.json` and
   * `.plot/state/fixer-attempts/<pr>.json` as `routeDecideRowFacts` reads them. Set only where `nobody.cause` is
   * `route-next-sprint`; a fact whose record was not read is absent, and the control it feeds reads `unread`.
   */
  routeDecide: z.object({ ticketCovers: z.boolean().optional(), budgetSpent: z.boolean().optional() }).optional(),
  /**
   * The facts of a row held as `ticket-plan-missing`, as `withTicketPlanRetry` reads them: `key` from
   * `.plot/state/tickets/<pr>.json`, and `answer`, what the `ticket-plan-retry` controller would answer a person over
   * the start record, the process table and the plan search. Set only where `nobody.cause` is `ticket-plan-missing`;
   * a fact that was not read is absent, and the Retry control reads `unread`.
   */
  ticketPlanRetry: z
    .object({
      key: z.string().optional(),
      answer: z.enum(['retry', 'unaskable', 'no-record', 'run-in-flight', 'plan-exists']).optional(),
    })
    .optional(),
  /**
   * A worktree on this machine holds this row's branch. Read from the worktree
   * listing for a planless row only — the rows the loose-end rule asks — and absent
   * everywhere else and where the listing failed. Absent is not false.
   */
  desk: z.boolean().optional(),
  /**
   * The worktree path of the desk whose worker reading this row carries —
   * `BranchSchema.local_worktree`, forwarded unchanged. The Delivery tab joins a
   * row whose `branch` is `''` to the registry agent whose `worktree` equals it.
   * Absent where no worktree on this machine holds the row's branch.
   */
  workerDesk: z.string().optional(),
  /**
   * Whether a `running` worker's child is doing work — `BranchSchema.
   * worker_activity`, forwarded onto the row unchanged.
   *
   * The secondary cue beside `worker`. `workerStatus` reads it to say WHICH kind
   * of running a `running` worker is in — a child mid-work reads differently
   * from one whose clock is frozen — without a ninth `worker` state and without
   * adding `idle` to `AgentStateSchema`. Empty on every state
   * but `running`, where it answers nothing: the same absent-value shape the
   * other worker fields use. Forwarded, never re-derived — the scan measured it
   * once, and this carries that verdict outward.
   */
  worker_activity: WorkerActivitySchema.default(''),
  /**
   * What the worker reading's liveness rests on — `BranchSchema.worker_basis`,
   * forwarded onto the row unchanged. `start-time` is a desk with no liveness
   * token, and the row's status names it. Defaults to "".
   */
  worker_basis: LivenessBasisSchema.default(''),
  /**
   * What this desk's `PLOT-BLOCKED*` marker asks and when it was written:
   * `firstLine` is the marker's first line, "" when the content did not read,
   * and `askedAt` is the file's modification time as an ISO-8601 string. `null`
   * where no marker exists. Set for any branch with a local worktree, whatever
   * its `worker` state. Defaults to `null`.
   */
  question: z.object({
    firstLine: z.string(),
    askedAt: z.string(),
  }).nullable().default(null),
  /**
   * The processes this board can see running for this branch — [] when it can
   * see none.
   *
   * A SECOND ENTITY ON THE ROW, and the row is the only place to put it: the
   * pulse is keyed by branch, so a process is discovered while a branch is being
   * read and has no carrier of its own. What travels here is the PROCESS entity
   * the WAITING ON A MACHINE section lists, alongside the AGENT entity `group`
   * and `worker` describe — the two the board had folded into one placement.
   *
   * IT DOES NOT DECIDE THE SECTION, and that is deliberate. `group` still says
   * where the branch's own row goes, unchanged; this says which processes the
   * machine section additionally lists. A row can therefore be in WORKING and
   * have a process in WAITING ON A MACHINE at once — the agent-watching-its-own-CI
   * case — without either field contradicting the other, because they answer
   * different questions. Folding process liveness into `group` is what made that
   * case a coin toss.
   *
   * DERIVED, NEVER COLLECTED ANEW. Every entry is composed from facts the pulse
   * already carries — `worker`/`worker_pid` for a local run, `pr.checks` for a
   * host one — so this field adds no scan cost and cannot disagree with the
   * fields it reads. The same rule `worker` itself follows: forwarded, not
   * re-derived.
   *
   * EMPTY MEANS *NONE OBSERVED*, which for `local` entries is only ever a claim
   * about THIS machine. A branch whose worker runs on another host reports none
   * here, exactly as `localDirty` reports false — absent is not false, and the
   * `origin` field is what lets a reader tell the two apart.
   *
   * Defaults to [] so a client talking to an older server still validates, and
   * because [] is the honest reading of a payload that predates the field:
   * nothing was looked for.
   */
  processes: z.array(MachineProcessSchema).default([]),
  /**
   * What the three monitors currently find about this branch — [] when they
   * find nothing, and when no monitor has ever run.
   *
   * FORWARDED ONTO THE ROW UNCHANGED, the rule `worker` and `worker_activity`
   * already follow. A monitor measured it; this carries that reading outward
   * and forms no second opinion about it. The `evidence` string a monitor
   * publishes travels with the finding, so a verdict derived from it stays
   * auditable in the same way `AttentionItem.evidence` is.
   *
   * THE ROW IS WHERE THEY HAVE TO ARRIVE, and that is what makes this a field
   * rather than a protocol. `/api/attention` derives from `AgentRow` —
   * `readingFor(row)` takes a row — so a finding that reached the board and not
   * the row would be a finding nothing could act on.
   *
   * CURRENT STATE, NOT HISTORY. At most one finding per monitor per branch: a
   * second reading REPLACES the first, and a `clear` removes it entirely rather
   * than adding an entry saying nothing is wrong. `currentFindings` in the
   * domain is the one place that reduction happens.
   *
   * EMPTY MEANS *NOTHING FOUND*, which includes *nothing looked*. A branch with
   * no dispatched worktree has no monitor and reports [] exactly as a healthy
   * watched branch does — the same absent-is-not-false shape `processes` has,
   * and the reason a finding carries its own `measuredAt`.
   *
   * Defaults to [] so a client talking to an older server still validates, and
   * because [] is the honest reading of a payload that predates the monitors:
   * nothing was looked for.
   */
  findings: z.array(FindingSchema).default([]),
  /**
   * Which kind of quiet this branch is in, where nobody is on it — see
   * `quietKind` in `@plot-pm/domain`.
   *
   * `closed-pr` · `orphaned-claim` · `abandoned` · `quiet`, and null on every
   * row the question is not asked of: a branch with a live agent, a merged one,
   * a PR under review.
   *
   * IT EXISTS SO THE STATUS WORD IS NOT DERIVED IN THE VIEW. `stateStatus` maps
   * `state` to a word, and `wip` maps to *in progress* — which is what the
   * board said about six branches whose last commit was four months old, on an
   * estate running zero workers. The honest word is a property of the branch,
   * `quietKind` answers it, and the Layering Rule puts that answer here rather
   * than in a `.tsx`: *"a view state that cannot be asserted without a browser
   * is a domain property that has not been extracted yet."*
   *
   * FORWARDED, NEVER RE-DERIVED — the rule `worker` and `findings` follow. The
   * server asked the rule once, and this carries that answer outward; a second
   * derivation on the client is how the word and the row's note come to
   * describe different branches.
   *
   * Defaults to null so a client talking to an older server still validates,
   * and because null is the honest reading of a payload that predates the
   * field: the question was never put. The row then renders its git state
   * exactly as it did before.
   */
  quietKind: z.enum(['merged', 'closed-pr', 'orphaned-claim', 'abandoned', 'quiet']).nullable().default(null),
  /**
   * Why the supervisor's last tick gave this desk no live worker, or null where
   * it judged no such desk.
   *
   * THREE CAUSES, ONE APPEARANCE — the defect. A desk deferred on `no-headroom`,
   * one the fleet is restarting after `no-progress`, and one that has spent its
   * correction budget all look identical on the board: a desk, a claim, no live
   * pid. Measured 2026-09-27, `/api/fleet` was 31,240 bytes over 22 rows and
   * carried no cause at all, while the supervisor computed one for every desk
   * each tick and discarded it after printing. On that day an operator
   * intervened on two such desks; the fleet had already restarted one and
   * correctly deferred the other.
   *
   * FORWARDED, NEVER RE-DERIVED — `quietKind`'s rule, and here it is a cost as
   * well as a principle. The cause comes from `plot-registryd`'s per-tick report,
   * and the board must not call `supervise()` on its own refresh: that would
   * double the per-agent host call the tick already makes, 180 an hour at three
   * agents, to answer a question already answered.
   *
   * NULL IS *THE TICK DID NOT JUDGE THIS DESK*, AND IT IS NOT A CAUSE. A missing
   * report, an unparseable one, a desk the report does not name, a desk on
   * another machine, and a report too old to count all read null. None of them
   * means `worker-alive` and none means *fine* — defaulting to either would
   * report a healthy desk nothing measured.
   *
   * IT MOVES NO ROW. Placement reads `AgentState` through `isBrokenState`, and
   * this field is deliberately not an input to it: the plan gates any placement
   * change on a payload reading showing a row misplaced, and the measured
   * distribution found none. See `owesAPerson` for which causes ask for a person
   * — a question a reader answers, not a section.
   *
   * Defaults to null so a client talking to an older server still validates, and
   * because null is the honest reading of a payload that predates the field: the
   * question was never put.
   */
  supervisionCause: z
    .enum([
      'worker-alive',
      'gates-passed',
      'gates-failed',
      'declaration-absent',
      'declaration-unreadable',
      'agent-blocked',
      'budget-spent',
      'no-progress',
      'no-headroom',
    ])
    .nullable()
    .default(null),
  /**
   * The plan's `Assignee:` field, for a row with NO PR — `''` where the plan
   * names nobody, or where this row carries no plan at all.
   *
   * SET WHERE THE ROW IS CREATED, from the plan's parsed meta — never derived
   * in the renderer from `planFile`. `sprint` above states why at length: a
   * derivation in the client is a guess with a rule attached, and it goes
   * wrong first on the rows that have no plan. Read by `ownedFromRow`'s `plan`
   * arm, together with {@link AgentRowSchema.author} and
   * {@link AgentRowSchema.approver}.
   *
   * Defaults to `''` so a pulse from an older server still validates — and the
   * row then names no owner through this field, same as a plan that names
   * nobody.
   */
  assignee: z.string().default(''),
  /**
   * Who wrote the plan this row's branch belongs to, for a row with NO PR —
   * `''` where the git history has no record, or where this row carries no
   * plan at all.
   *
   * The plan's first committer on the default branch, the same reading
   * `board.ts`'s `planAuthors` gives the Discovery card's `author` field. Not
   * the PR author: a row WITH a pr keeps `{ kind: 'pr', author }` from the
   * host's handle instead, and this field is not consulted.
   *
   * Defaults to `''` for the reason {@link AgentRowSchema.assignee} gives.
   */
  author: z.string().default(''),
  /**
   * Who approved the plan this row's branch belongs to, for a row with NO
   * PR — `''` where the plan is not yet approved, or where this row carries
   * no plan at all.
   *
   * Read off the plan's `Approved:` line through the domain's `approverOf`,
   * the same reading the Discovery card's `approver` field uses.
   *
   * Defaults to `''` for the reason {@link AgentRowSchema.assignee} gives.
   */
  approver: z.string().default(''),
});
export type AgentRow = z.infer<typeof AgentRowSchema>;

/**
 * What a successful scan LOST relative to the one before it.
 *
 * ## Why a success needs a guard at all
 *
 * The cache already refuses to let a FAILED refresh overwrite a good result,
 * and says why: replacing real state with emptiness because one scan failed is
 * what makes a monitoring view untrustworthy. That rule has an unstated
 * assumption underneath it — *any success is authoritative* — and it is false.
 * A scan can exit 0, emit schema-valid JSON, and describe fewer plans than the
 * scan before it. Measured 2026-08-18: `origin/main` carried three plans, the
 * scan reported two, because it enumerates the working tree rather than the ref
 * it names. Nothing treated the smaller answer as suspicious, so it was cached,
 * rendered, and replaced by the next full one — rows vanishing and returning
 * seconds later, with no error and no staleness marker.
 *
 * ## Why it is carried rather than acted on
 *
 * A smaller pulse is NOT rejected. Plans really do get delivered, and a
 * monitoring view that cannot shrink is a different kind of lie — it would keep
 * a dead row forever. So the new pulse is accepted (it may well be correct) and
 * this rides beside it, letting the tab MARK the view instead of swapping it
 * without comment. *Degrade, do not hide*, the rule the bridge already follows
 * for staleness.
 *
 * Null is the overwhelmingly common case and the only one that renders nothing:
 * a view flagged on every poll is a view nobody reads.
 */
export const PulseShrinkSchema = z.object({
  /**
   * Plan files present in the previous pulse and absent from this one, BY NAME.
   *
   * Identities rather than counts, and the extra set difference is the point.
   * "3 plans became 2" cannot tell an operator whether the plan that vanished is
   * one they just delivered — expected — or one another agent pushed a minute
   * ago, which is the defect. The name answers that at a glance.
   *
   * It also catches a shape counts cannot see: one plan appearing while another
   * disappears leaves the total unchanged, so a count comparison passes it in
   * silence even though a row really did vanish.
   */
  plans: z.array(z.string()),
  /**
   * Branches that were in the previous pulse and are not in this one, by branch
   * name — including branches whose PLAN survived. A plan that keeps its file
   * but loses a slice's branches produces no plan-level difference at all, and
   * that is precisely the reported symptom: WORKING rows for agents that were
   * demonstrably running, gone and then back.
   */
  branches: z.array(z.string()),
  /**
   * Epoch ms of the pulse these were lost FROM — the age of the larger answer,
   * not of this one.
   *
   * The tab needs it to say *how long ago the board knew more*, which is what
   * makes the mark actionable: seconds old is a scan caught mid-rebase, minutes
   * old is a plan that genuinely went away.
   */
  previousAt: z.number(),
});
export type PulseShrink = z.infer<typeof PulseShrinkSchema>;

/**
 * An open tracker issue that no plan references — a signal nobody has decided
 * about yet.
 *
 * NOT AN `AgentRow`, and the distance is the point. Every field on that type
 * describes a BRANCH (its state, its tip age, its PR, the plan governing it),
 * and an issue has none of them: it has not entered the plan lifecycle, which
 * is exactly what the manifesto means by keeping issues as the inbox. Giving it
 * an `AgentRow` with six empty fields would make it a plan in an earlier state,
 * and the four phases would then have a fifth in everything but name.
 *
 * So it is its own small shape, carrying only what a human needs to answer the
 * one question the row exists for — *is this worth a plan?* — and nothing that
 * mirrors tracker state. No labels and no priority: those age into lies the
 * moment the tracker moves, and Plot never writes them back. `assignees` is the
 * second narrow exception, read-only like `status`: *Waiting on you* and *Only
 * my work* decide by it, and `[]` means the tracker named nobody.
 *
 * `status` and `statusCategory` are the NARROW exception, and the refusal above
 * still holds for the rest — the entity's own sentence is amended the same way.
 * What that refusal guards is a write-back loop, a field Plot mirrors and then
 * edits, and reading a status is not one; `title` is already mirrored and
 * equally mutable. The status is what this row renders in place of the `open`
 * it used to assume for every issue.
 */
/**
 * One issue identity, normalised so two sides cannot disagree about it.
 *
 * THE COMPARISON IS THE REASON THIS EXISTS. `referencedIssues` builds a set
 * from what plans record and the inbox filters against what the host reported;
 * a plan writing `#849` and a host sending `849` must land on one value, and a
 * Jira plan writing `PROJ-123` must survive untouched. Passing both sides
 * through here is what makes `has()` answer truthfully.
 *
 * @param n - the identity as its source spelled it.
 * @returns the same identity as a string.
 */
export const issueKey = (n: string | number): string => String(n);

/**
 * One row identity, so a section remembered on one pulse is found again on the
 * next.
 *
 * `repo/branch/plan`, and the PLAN is the load-bearing third part. `repo/branch`
 * was the key until a board FLASHED: two rows for one double-claimed branch
 * shared it, so each pulse one overwrote the other's remembered `wave`, saw a
 * difference, and lit the change mark — for hours, on a branch nobody had
 * touched. A carried-forward section keyed the same way would inherit that bug
 * whole, handing one row the other's section.
 *
 * THE CLIENT'S `rowKey` IS THIS FUNCTION. `app/lib/agent-rows/row-identity.ts`
 * lives in the client tree, which the server may not import — so the shared
 * identity lives here, in the contract both sides already read, rather than as
 * a second copy that would drift the first time either changed.
 *
 * @param row - anything carrying the three identity fields.
 * @returns the row's identity, stable across pulses.
 */
export const sectionKey = (
  row: { repo: string; branch: string; plan?: string | null },
): string => `${row.repo}/${row.branch}/${row.plan ?? ''}`;

export const IssueRowSchema = z.object({
  /**
   * `ticket`, always — and stated rather than assumed, for the same reason
   * `AgentRow.kind` is a field: the tuple row reads slot 2 from the data, and a
   * renderer that knew "this array holds tickets" would be deriving the kind
   * from its call site. One constant here costs nothing and keeps every one of
   * the seven kinds arriving the same way.
   *
   * A literal rather than the full enum: an issue cannot honestly be any other
   * kind, and a wider type here would invite a caller to say so.
   */
  kind: z.literal('ticket').default('ticket'),
  /**
   * The issue's identity, as the tracker spells it — `849` from GitHub, or
   * `PROJ-123` from Jira.
   *
   * A STRING, and the entity said so first: `Issue` documents identity as "a
   * natural key — an opaque string, which fails by the source lying." Four
   * consumers declared `number` anyway, and `plot-host.sh` puts `.key` on the
   * wire, so a Jira arm sent `PROJ-123` through a `z.number()` that could only
   * reject it.
   *
   * COERCED FROM A NUMBER, never the reverse. `849` and `"849"` name one issue
   * and stringify losslessly; `PROJ-123` has no integer form at all, so
   * narrowing to a number would mean inventing an identity the tracker does not
   * use. Both sides of a comparison pass through {@link issueKey}.
   */
  number: z.union([z.string(), z.number()]).transform((n) => String(n)),
  title: z.string(),
  /**
   * The tracker address, or "" when the host reported none. The consumer then
   * renders the number as PLAIN TEXT rather than inventing a link — the rule
   * `AgentRow.pr.url` already follows, and for the same reason: a fabricated
   * URL is indistinguishable from a real one until it 404s.
   */
  url: z.string().default(''),
  /** Minutes since the issue was opened, or null when the host gave no date. */
  ageMinutes: z.number().nullable().default(null),
  /**
   * The tracker's own word for the stage — *Internal Approving*, *Reviewing* —
   * which is WHAT A PERSON READS. Per-workflow and possibly localised, so it is
   * never grouped on: two projects spell one stage differently and a board
   * grouping on this fragments across them. {@link statusCategory} is the field
   * that decides; this is the field that informs.
   *
   * DEFAULTED, because a payload from a server that predates these fields must
   * still parse — the rule `url` and `ageMinutes` already follow. The renderer
   * therefore has to answer `''`, and does: absent renders as absent.
   */
  status: z.string().default(''),
  /**
   * The stable three-value vocabulary — `To Do`, `In Progress`, `Done` — which
   * is what a board could group and colour on.
   *
   * `''` IS A LEGITIMATE ANSWER, not a failure to read one. `plot-host.sh`
   * gives Bitbucket's `ON HOLD`, `INVALID`, `DUPLICATE` and `WONTFIX` the empty
   * string deliberately: they are terminal without being done, and filing a
   * `WONTFIX` as `Done` would put abandoned work beside finished work. Inventing
   * a word here — `unknown`, or back to `open` — re-opens a question the read
   * path already closed.
   */
  statusCategory: z.string().default(''),
  /**
   * The tracker's own logins or accounts assigned, `[]` where the tracker
   * states none or the row predates this field — the same default-on-absence
   * rule `status` and `ageMinutes` already follow.
   */
  assignees: z.array(z.string()).default([]),
  /**
   * The tracker's own word for the kind of work, lowercased — `null` where it
   * stated none or the row predates this field. NULLABLE rather than
   * defaulted to `''`: a ticket genuinely stating no type and a server that
   * never answered are different facts, the same distinction `owner` draws.
   */
  type: z.string().nullable().default(null),
  /**
   * The first assignee, resolved through `People` the same way the Discovery
   * card's `owner` resolves it — a handle where declared, the raw spelling
   * otherwise, `null` where nobody is assigned.
   */
  owner: z.string().nullable().default(null),
  /**
   * The release versions the tracker planned the ticket for, from the issue
   * index. OPTIONAL and never defaulted: absent means the row was never asked
   * for them, `[]` means it was asked and named none.
   */
  releases: z.array(z.string()).optional(),
  /** `true` where a plan names the ticket — the same join `waitingTickets` makes; absent otherwise. */
  planned: z.literal(true).optional(),
});
export type IssueRow = z.infer<typeof IssueRowSchema>;

/**
 * What WAITING ON YOU shows of the unplanned open tickets, and why — the
 * wire shape of the domain's `waitingTickets` answer.
 *
 * `tickets` holds at most `ISSUE_LIMIT` rows; `shown` and `hidden` count
 * every unplanned open row the read held, which is why they do not sum to
 * `tickets.length`. `complete` is `false` where the read's own cap stopped
 * before every open row was read, which makes `hidden` an "at least".
 */
export const FleetWaitingSchema = z.object({
  tickets: z.array(IssueRowSchema).default([]),
  shown: z.number().default(0),
  hidden: z.number().default(0),
  unassigned: z.number().default(0),
  assignedToOthers: z.number().default(0),
  /** The keys of the hidden rows `unassigned` counts. */
  unassignedKeys: z.array(z.string()).default([]),
  /** The keys of the hidden rows `assignedToOthers` counts. */
  assignedToOthersKeys: z.array(z.string()).default([]),
  complete: z.boolean().default(true),
  notice: z.string().nullable().default(null),
  source: TicketSourceSchema.nullable().default(null),
});
export type FleetWaiting = z.infer<typeof FleetWaitingSchema>;

/**
 * One open or closed issue that a plan names, that carries a review finding
 * title, or that a card's `refutedIssues` names: an {@link IssueRow} with the
 * set it came from.
 *
 * `state` is `closed` for a row of the issue read's closed set, which holds
 * the last 14 days. A ticket closed earlier is absent, and absent is not
 * closed. `complete` is the open set's flag: `false` where the read's own cap
 * stopped before every open row was read.
 */
export const PlanTicketRowSchema = IssueRowSchema.extend({
  state: z.enum(['open', 'closed']),
  complete: z.boolean().default(true),
});
export type PlanTicketRow = z.infer<typeof PlanTicketRowSchema>;

/**
 * One plan that names a ticket, with the slice counts `ticketPhase` reads.
 * `merged` is `null` where no pulse holds the plan, never `0`.
 */
export const TicketPlanSchema = z.object({
  slug: z.string(),
  title: z.string(),
  story: z.string(),
  state: z.string(),
  total: z.number(),
  merged: z.number().nullable(),
});

/**
 * How the registry answers *is this agent still running?* — one fact per pulse.
 *
 * The domain's eight, plus `unknown`. Six describe the PROCESS — `running`,
 * `finished`, `failed`, `ended`, `none`, `elsewhere` — and two the TASK:
 * `waiting` where a `PLOT-BLOCKED:` marker sits in the tree, `stalled` where
 * uncommitted or unpushed work is on the floor with no PR. Every worker exits 0,
 * so the exit code cannot say whether the work is done and the tree refines
 * `finished`.
 *
 * BUILT FROM the domain's own `AgentStateSchema` rather than restated, so the
 * two cannot drift. This enum carried five members until 2026-09-04 and collapsed
 * `failed`, `ended`, `none` and `elsewhere` into `unknown` — answers
 * `plot-worker-state.sh` already gave and `bashLiveness` already received. The
 * four name different next moves: a recorded non-zero exit is a worker to look
 * at, an absent record is a worker that never ran, and one worktree away is a
 * question this machine cannot answer at all.
 *
 * `unknown` is the registry's OWN state and not a ninth shell answer. It means
 * the board could not ask: the resolver threw, the answer count did not match
 * its batch, or the entry names no worktree to look in. Three absences sit side
 * by side and none may be read as another — `none` is *a record says no
 * worker*, `elsewhere` is *no worktree on this machine*, `unknown` is *nobody
 * looked*. Absent is not a guess, which is why a stale record can never
 * masquerade as a live one.
 *
 * Defined in `@plot-pm/fleet/shared/agent-wire`, beside the fleet's
 * `registry.ts`, and re-exported here for the board's importers.
 */
export { AgentStateSchema };
export type { AgentState };

/**
 * The registry states that mean a LIVE WORKER — the one deciding whether an
 * agent is working RIGHT NOW.
 *
 * `running` is a live process. `waiting` is a worker that stopped to ask a
 * person and whose worktree still holds its half-done branch: it is mid-task,
 * not finished. `finished`, `stalled` and `unknown` are NOT live — a finished
 * worker handed its branch back, a stalled one left the desk with work on the
 * floor, and `unknown` is the board unable to say either way.
 *
 * IT LIVES IN THE CONTRACT so the dispatcher and the board share ONE definition
 * of a worker. `auto-dispatch.ts` measures the concurrency cap against it, and
 * WORKING renders exactly its members; a second copy is how the two would drift
 * on the one word — `working` — they both depend on. It sits here rather than in
 * `auto-dispatch.ts` because that module reaches for `node:child_process`, and
 * the board's client bundle must import this set without dragging Node in.
 */
export const LIVE_STATES: ReadonlySet<AgentState> = new Set<AgentState>(['running', 'waiting']);

/**
 * The registry states that mean NO LIVE WORKER — the complement
 * {@link isLiveState} is the denylist reading of.
 *
 * Seven of the nine. `finished` handed its branch back, `stalled` left work on
 * the floor, `failed` recorded a non-zero exit, `ended` recorded no exit at all,
 * `none` has no record, `elsewhere` has no worktree on this machine, and
 * `unknown` is the board unable to say. What every one of them shares is that no
 * process is working here now.
 *
 * NAMED SO THE ENUM AND THE FILTER CANNOT DRIFT APART. `isLiveState` reads this
 * set rather than restating its members, and a test asserts the two partitions
 * cover exactly {@link AgentStateSchema.options}. Widening the enum without
 * widening this is the measured hazard: the four states added 2026-09-04 would
 * each have read as a live worker and rendered in WORKING, which is
 * `the-working-section-shows-every-worker`'s defect running backwards.
 */
const NOT_LIVE_STATES: ReadonlySet<string> = new Set<string>([
  'finished', 'stalled', 'failed', 'ended', 'none', 'elsewhere', 'unknown',
]);

/**
 * Whether a registry state means a live worker — the DENYLIST reading of
 * {@link LIVE_STATES}, not the allowlist.
 *
 * A known-non-live state is not live; ANY OTHER state — including a tenth an
 * older board does not recognise from a newer registry — reads as live and is
 * shown. A worker nobody can see is the worse failure, so the filter fails
 * toward visibility rather than hiding a state it was not taught. The cost,
 * taken deliberately: `LIVE_STATES` is the complement this is derived from, a
 * weaker guarantee than a bare set-membership test.
 */
export function isLiveState(state: string): boolean {
  return !NOT_LIVE_STATES.has(state);
}

/**
 * The registry states that mean a BROKEN WORKER — one that stopped without
 * finishing and needs a person to look.
 *
 * `stalled` is work on the floor with no PR: the worker stopped without asking,
 * and what it was doing is uncommitted. `failed` is a recorded non-zero exit —
 * the process itself reported the failure, which is the clearest *go look at
 * this* the fleet produces. `unknown` is a question the board cannot answer: the
 * pid is gone, no exit code was recorded, so the worker's fate is unknown. All
 * three belong in WAITING ON YOU as problem reports.
 *
 * `finished` is NOT broken — the work reached review, and the PR carries it. A
 * finished entry drains through the reconciliation; it needs no row of its own
 * while the PR still does.
 *
 * NEITHER ARE `ended`, `none` AND `elsewhere`, and that is deliberate. Each says
 * no worker is here — an unreadable record, an absent one, a worktree on another
 * machine — and an agent with no process is not a problem report. Filing them in
 * WAITING ON YOU would put a row in front of a person for every agent that has
 * ever finished and been forgotten.
 *
 * An allowlist, unlike {@link isLiveState}: an unrecognised state is NOT broken,
 * because calling it broken and filing it in WAITING ON YOU is a claim this
 * function cannot verify. The fallback for an unknown state is WORKING — see
 * `isLiveState` — so an unrecognised tenth state renders where a worker renders
 * rather than where a problem report renders.
 */
export function isBrokenState(state: string): boolean {
  return state === 'stalled' || state === 'failed' || state === 'unknown';
}

/**
 * One agent from the dispatcher's registry — a process with an identity that
 * outlives the branch it was launched on.
 *
 * The first five fields are LAUNCH-TIME facts, written by `plot-dispatch.sh`
 * before the worker starts; they can never be wrong about the past. `model`,
 * `contextTokens` and `lastActivity` are read from the session transcript and
 * are **optional on purpose**: a transcript that is missing, still empty, or in
 * a format this board does not recognise costs those fields and never the entry.
 * The transcript format is the runtime's private business.
 *
 * `pid` and `state` are what let the registry answer liveness. The manifest now
 * carries the agent's pid — a launch fact, written by the wrapper the instant it
 * learns its own child — and `state` is refreshed on EVERY pulse from
 * `plot-worker-state.sh`, so a stale manifest reads `finished` on the next scan
 * rather than persisting. An earlier design refused a pid outright, having
 * measured one shown for a worker gone hours; the cure was not to drop the pid
 * but to stop reading liveness OFF it — `state` is the liveness, decided per
 * pulse, and `pid` is only the launch fact and the value a reader can go check.
 */
/**
 * The processes one dispatch started beside the agent — the wrapper and the
 * monitor.
 *
 * Named fields rather than a list or a process-group id: the wrapper inherits the
 * DISPATCHER's process group (verified 2026-08-31, both `pgid=1298`), so a pgid
 * here would name a group containing `plot-dispatch.sh` itself. See
 * `registry.ts`'s `ProcessGroup` for the full argument.
 *
 * Each member defaults to `''` — that process was never started — so a pulse
 * carrying a partial group still validates. This is a plain `z.object`, not
 * `.strict()`: an older wire payload that still carries `buildMonitorPid` has
 * that key ignored rather than refused.
 */
export const ProcessGroupSchema = z.object({
  wrapperPid: z.string().default(''),
  workerMonitorPid: z.string().default(''),
  agentMonitorPid: z.string().default(''),
});

/**
 * Whether an agent's identity was declared or inferred — the fleet's copy of
 * the domain's `AgentIdentitySchema`.
 *
 * Defined in `@plot-pm/fleet/shared/agent-wire`, beside the fleet's
 * `registry.ts`, and re-exported here for the board's importers.
 */
export { AgentIdentitySchema };
export type { AgentIdentity };

export const AgentEntrySchema = z.object({
  /**
   * The session id, minted at launch. The identity, and the transcript's name.
   *
   * Defaults to `''` — the same *empty is a real value* rule `branch` follows.
   * It is the id the runtime writes its transcript under, so a worktree with no
   * manifest never had one, and the registry SYNTHESIZES an entry for such a
   * worktree to make the section truthful. That entry must validate, so this is
   * `''` rather than required: absent is a real state, not a rejection.
   */
  session: z.string().default(''),
  /**
   * Whether a manifest DECLARED this agent, or the registry inferred it from a
   * desk with no manifest.
   *
   * The domain has answered this since `AgentIdentitySchema`
   * (`packages/domain/src/entities/agent.ts`) and `identityWasDeclared` reads
   * it; the wire dropped it, so the board's client could not tell the two
   * apart. A row for a desk nobody registered is not a lesser row — the desk
   * is what holds the work — but it is a DIFFERENT row, and the section said
   * so nowhere.
   *
   * Defaults to `manifest`: every producer that predates this field wrote
   * entries it had read a manifest for, and the synthesizing path is the one
   * that now says so explicitly. A default of `synthesized` would retag every
   * declared agent on an older server as an error.
   */
  identity: AgentIdentitySchema.default('manifest'),
  /** The branch it holds, or `''` while it holds none — empty is a real value. */
  branch: z.string().default(''),
  /**
   * The branch the DESK has checked out, for a synthesized entry — display
   * only, and no decision reads it.
   *
   * `#1101`: a synthesized entry used to carry the desk's checkout IN
   * `branch`, so the row read as an agent assigned to that branch and
   * `isAgentFree`/`handedTo`/`liveAgentBranches` all treated it as holding
   * work. The checkout is a fact about the desk, not an assignment from the
   * registry, so it lives in its own field and `branch` stays `''` for an
   * entry nothing declared. Defaults to `''` so a pulse from an older server
   * — which never carried this field — still validates.
   */
  checkout: z.string().default(''),
  worktree: z.string().default(''),
  /** The `Worker command` as launched, quotes and newlines intact. */
  command: z.string().default(''),
  startedAt: z.string().default(''),
  /**
   * The AGENT's pid at launch, or `''` where the manifest carried none or one
   * that cannot be a pid (`0`, junk). A launch fact, never liveness on its own —
   * see `state`. Defaults to `''` so a pulse from before the field validates.
   */
  pid: z.string().default(''),
  /**
   * The pid this run DISPLACED when it relaunched in place, or `''` on a first
   * dispatch that displaced nothing.
   *
   * A relaunch in an existing worktree overwrites `pid` with the new process and
   * records the corpse here — the value the row used to name. `/api/continue`
   * already computed this to show *replacing pid Y* and then threw it away;
   * persisting it costs nothing at the write and keeps a fact the board could
   * not otherwise recover once `pid` is overwritten. `''` (not a synthetic 0) so
   * a first dispatch is byte-for-byte what it was before this field existed.
   */
  previousPid: z.string().default(''),
  /**
   * Every process the registry started for this agent, or ABSENT on a manifest
   * written before the field existed.
   *
   * `.optional()` with NO default, unlike every sibling here, and that is the
   * contract rather than an oversight: absent must stay absent. A default would
   * turn *this manifest cannot say what it started* into *it started nothing*,
   * and those are different facts — the same `absent is not none` rule `pid`
   * follows. A member that is `''` means that process was genuinely never
   * started (a dispatch with no monitors); the whole object missing means
   * unknown.
   *
   * A display fact, like `pid`: the pulse carries it so a reader can go check the
   * process table, and nothing derives liveness from it.
   */
  group: ProcessGroupSchema.optional(),
  /**
   * How many times this worktree's worker has been relaunched in place — 0 on a
   * first dispatch.
   *
   * A read-modify-write on each relaunch, deliberately UNLOCKED: a lost
   * increment costs an inaccurate diagnostic count, while a lock would introduce
   * a stale-lock failure mode for a counter nothing yet acts on. A branch
   * restarted three times is struggling, and this is the only place the board
   * can say so. Defaults to 0 so a first dispatch and an older pulse both read
   * as *never relaunched*.
   */
  relaunches: z.number().default(0),
  /**
   * Pulse-refreshed liveness. Defaults to `unknown` so an older pulse — which
   * never carried a state — validates as *cannot say* rather than blanking a
   * client's open page.
   */
  state: AgentStateSchema.default('unknown'),
  model: z.string().optional(),
  contextTokens: z.number().optional(),
  /**
   * Every input token the last turn carried, not just the cache read.
   *
   * Kept apart from `contextTokens` rather than replacing it: that field is
   * `cache_read_input_tokens` and has been rendered since 2026-08-19; this is
   * the sum a context ceiling is a fraction of. Two meanings for one word is
   * how `Wave`/`Slice` drifted.
   */
  contextSpend: z.number().optional(),
  /**
   * The four counters of the agent's last finished run, from the spend record.
   * Absent where the record holds no run line for the agent's branch and role,
   * or could not be read: absent is not zero.
   */
  lastRun: z
    .object({ inputTokens: z.number(), outputTokens: z.number(), cacheCreationTokens: z.number(), cacheReadTokens: z.number() })
    .strict()
    .optional(),
  lastActivity: z.string().optional(),
  /**
   * Where the desk belongs once its loop has ended, from `endedDeskPlacement`.
   * Absent where no ending record was read, which keeps the entry's placement
   * unchanged; `section: 'quiet'` (and `owesPerson: false`) moves the entry
   * from Waiting on you to Quiet.
   */
  ended: z
    .object({ section: z.enum(['waiting-on-you', 'quiet']), owesPerson: z.boolean(), note: z.string() })
    .optional(),
});
export type AgentEntry = z.infer<typeof AgentEntrySchema>;

/**
 * Metadata about the registry the board read — the facts that make a
 * synthesized fleet legible rather than silent.
 *
 * The bug this exists for: a board started in a worktree with no
 * `.plot/agents/` of its own synthesizes the entire fleet from
 * `git worktree list`, and nothing on screen says so. The rows render, the
 * agents carry no sessions, the drop menu vanishes, and the operator has no
 * way to tell a synthesized fleet from one that happens to have nothing to
 * offer. Reporting the directory and the counts makes the state visible.
 *
 * WHY THREE COUNTS. The manifest count alone does not say enough: `0 manifests`
 * could mean "no dispatch has ever run" or "the board is reading an empty
 * directory while the manifests sit elsewhere". The synthesized count is what
 * distinguishes them — `12 synthesized` says the fleet is NOT empty, just
 * identity-less.
 */
export const RegistryInfoSchema = z.object({
  /**
   * The resolved absolute path where the board read manifests — what
   * `resolveManifestDir` returned, so an operator seeing `0 manifests` can
   * verify the directory themselves.
   */
  directory: z.string(),
  /**
   * How many `.json` files were read and successfully parsed as manifests.
   * A manifest that failed to parse (invalid JSON, missing session) is NOT
   * counted — the board is reporting what it SAW, not what the directory held.
   */
  manifestCount: z.number().int(),
  /**
   * How many entries were synthesized from worktrees the registry had no
   * manifest for. A synthesized entry has `session: ''` and no drop action.
   */
  synthesizedCount: z.number().int(),
  /**
   * How many of the synthesized entries are checkouts where no worker ran —
   * a person's worktree. `registryFact` leaves them out of both of its counts.
   */
  checkoutCount: z.number().int(),
  /**
   * How many of the synthesized entries have the state `unknown`, because the
   * worker-state read gave no answer for their desk. `registryFact` leaves
   * them out of both of its counts. A payload without the field reads 0.
   */
  unreadCount: z.number().int().default(0),
  /**
   * How many of the synthesized entries are finished desks: a worker ran,
   * it ended, and the PR index holds a merged PR for the desk's branch.
   * `registryFact` leaves them out of both of its counts. A payload without
   * the field reads 0.
   */
  finishedCount: z.number().int().default(0),
});
export type RegistryInfo = z.infer<typeof RegistryInfoSchema>;

/**
 * Whether anything supervises the fleet, as the WORKING header renders it.
 *
 * THE VERDICT AND NOT THE READING. The state, its prominence and its two
 * sentences are decided by `supervisorVerdict` in the domain and travel here
 * whole, so the client picks no word and no colour of its own — the rule
 * `CLAUDE.md` states as *every rendered state is a domain property*.
 *
 * The bug this exists for, measured 2026-09-07: `plot-fleetctl.sh --status`
 * reported `supervisor=down` while six workers ran 23–25 hours against an
 * 8-hour bound, all six spent, and the board showed six rows that looked
 * exactly like six healthy ones — it carried no supervisor field at all.
 *
 * `unknown` IS NOT OPTIONAL and is not a spelling of `down`. A board that could
 * not ask must render neither: `down` is an alarm nobody can act on, and `up`
 * is the failure being removed.
 */
export const SupervisorSchema = z.object({
  /**
   * `up` when `--status` exits 0, `down` when it exits 1, `unknown` for every
   * other outcome — another code, no code, a call that could not be made, or a
   * run that stopped before its own summary line.
   *
   * `died` IS EXIT 1 WITH A FINISHED START BEHIND IT — the script recorded a
   * start here and nothing unloaded what it started, so the supervisor went
   * away on its own. It refines `down` rather than opposing it, and is a
   * separate word because the repair differs: a fleet that was never started
   * needs starting, and one that died needs its log read first.
   *
   * THIS ENUM IS THE ONLY GUARD. The client casts this payload rather than
   * parsing it, so a word the server emits and this list omits fails the
   * SERVER's own parse — which is why the member is added here in the same
   * change that teaches the banner to draw it.
   */
  state: z.enum(['up', 'down', 'unknown', 'died']),
  /**
   * How loudly to say it, combining the state with the agent count. `down` and
   * `died` with no agents are `quiet` — nothing is being neglected; either with
   * agents running is `alert`, because every one of them is unreapable and no
   * slice will be picked up. `alert` is the level a chip cannot carry: measured
   * 2026-09-09, the correct sentence sat in a grey chip for an hour and nobody
   * acted on it. `warn` is `up` whose last tick is stale: the state stays `up`
   * and the label names how long the fleet has been silent.
   */
  prominence: z.enum(['quiet', 'note', 'warn', 'alert']),
  /**
   * Whether there is anything worth saying; false for a loaded supervisor that
   * ticked recently or reported no tick age.
   */
  shown: z.boolean(),
  /** The badge's label. */
  label: z.string(),
  /** The sentence its title attribute carries. */
  detail: z.string(),
});
export type Supervisor = z.infer<typeof SupervisorSchema>;

/**
 * The fleet controls a payload is READ AS when it carries none.
 *
 * Exported, and read by the client rather than only defaulted by Zod. The
 * schema's `.default()` runs where the payload is PARSED, which is the server;
 * `packages/board/src/app` casts the fleet it fetches and never parses it, so a
 * client reading `fleet.fleetControls.autoDispatch` on an older payload throws
 * and the whole Delivery tab renders nothing.
 *
 * Measured 2026-08-22: every fixture predating this field — 40 selectors across
 * five browser suites — took a 10s timeout waiting for a section that a
 * TypeError had prevented from rendering at all. The suite read as slow (151s
 * for 15 tests) and CI as a 15-minute timeout; both were this.
 *
 * Off and 3: a fleet that dispatches nothing is the safe reading of silence.
 */
export const FLEET_CONTROLS_DEFAULT = { autoDispatch: false, parallelAgents: 3 } as const;

/**
 * The four exhaustive counts a sprint's plans fall into — the numbers the
 * Agents-tab control renders beside the sprint's name, plus the total.
 *
 * FOUR BUCKETS, NOT EIGHT STATUS VALUES. The question the control answers is
 * *how much of this sprint is left*, and that has four answers:
 *
 * | bucket | holds |
 * |---|---|
 * | **open** | committed, not started — Draft/Approved with no branch in flight |
 * | **wip** | started, not delivered — in-progress or deliverable |
 * | **done** | delivered — Phase: Delivered (the Testing column) |
 * | **withdrawn** | given up on — Phase Rejected or Superseded |
 *
 * Every member lands in exactly one bucket, so `total = open + wip + done +
 * withdrawn`. The old four buckets (`delivered`, `deliverable`, `inProgress`,
 * `approved`) could silently drop a Draft member; these cannot — the
 * arithmetic fails visibly when a member falls through.
 *
 * `withdrawn` JOINED ON 2026-09-17 and is not a return to the old shape: it
 * splits *work that will not happen* out of `open`, where a rejected plan had
 * been counted as outstanding. It is a bucket rather than an exclusion because
 * `total` stays the member count.
 *
 * `released` is NOT counted. While a sprint is Active its target release has
 * not been cut, so no member can be Released — measured on this repo 2026-08-24:
 * 21 members, 17 delivered, 4 draft, zero released. Where a released member
 * DOES appear under an Active sprint, that is drift worth seeing rather than
 * a case to absorb.
 *
 * COUNTED FROM `plan.status` via {@link PlanStatus}, never recomputed.
 */
export const SprintCountsSchema = z.object({
  /** Total non-deferred members. Always equals `open + wip + done + withdrawn`. */
  total: z.number().int().default(0),
  /** Committed, not started: Draft, open, or Approved with no branch in flight. */
  open: z.number().int().default(0),
  /** Started, not delivered: in-progress or deliverable. */
  wip: z.number().int().default(0),
  /** Delivered: Phase: Delivered (the Testing column). */
  done: z.number().int().default(0),
  /**
   * Given up on: Phase Rejected or Superseded.
   *
   * A FOURTH BUCKET, AND `total` STILL COUNTS IT. Dropping withdrawn plans from
   * `total` was weighed and refused: the estate total would stop being the plan
   * count, and a reader comparing "112 plans" against the directory would find
   * it short with nothing on screen explaining why. The bucket is additive, so
   * the arithmetic a reader checks by eye still closes.
   *
   * Withdrawn plans used to land in `open`, which read as outstanding work.
   */
  withdrawn: z.number().int().default(0),
});
export type SprintCounts = z.infer<typeof SprintCountsSchema>;

/**
 * One Active sprint, as the Delivery tab shows it: its name, its target release,
 * and its three exhaustive counts. Distinct from {@link SprintCardSchema} —
 * that carries the MEMBERSHIP the two sprint filters join on; this carries the
 * PROGRESS the fleet control renders, aggregated server-side so the client
 * casts it rather than joining plan status itself.
 *
 * Emitted once per Active sprint. Two teams may share one train, so the fleet
 * carries a list and the control renders one row each — picking the newest
 * would silently hide a commitment.
 */
/** One row's `releases` — present where the tracker was asked, absent where it was not. */
const ReleaseRowSchema = z.object({ releases: z.array(z.string()).optional() });

/** The wire shape of the domain's `ReleaseTicketReading`. */
/** One `releaseUnbooked` answer and its source. */
export const ReleaseUnbookedShownSchema = z.object({
  answer: z.union([
    z.object({
      version: z.string(),
      plans: z.array(z.string()).readonly(),
      sprintOpen: z.string().nullable(),
      sprintHeld: z.object({ slug: z.string(), musts: z.array(z.string()).readonly() }).nullable().default(null),
    }),
    z.literal('none'),
    z.literal('unaskable'),
  ]),
  source: z.enum(['fleetd', 'board']),
  /** The release's last recorded finish on this machine; `null` where none reads. */
  lastFinish: z
    .object({ at: z.string(), outcome: z.enum(['booked', 'refused', 'already-released']), reason: z.string() })
    .nullable()
    .default(null),
});

export const ReleaseTicketsSchema = z.object({
  open: z.array(ReleaseRowSchema),
  closed: z.array(ReleaseRowSchema).nullable(),
  closedComplete: z.boolean(),
  closedSince: z.string().nullable(),
});
export type ReleaseTickets = z.infer<typeof ReleaseTicketsSchema>;

export const FleetSprintSchema = z.object({
  slug: z.string(),
  title: z.string(),
  /** The sprint's `- **Release:** x.y.z`, or "" — see {@link SprintCardSchema}. */
  release: z.string().default(''),
  /** The sprint's `- **Start:** YYYY-MM-DD`, or "" — the Delivery tab's release line compares it with the closed window. */
  start: z.string().default(''),
  /** The sprint's `- **End:** YYYY-MM-DD`, or "". */
  end: z.string().default(''),
  /** The sprint's `- **Owner:**` handle as written, or "". Not checked against `People` here; `sprintIsMine` does that. */
  ownerHandle: z.string().default(''),
  counts: SprintCountsSchema,
  /**
   * Where the sprint sits against its dates, and the label the row prints —
   * `rules/timebox.ts`'s answers, stamped server-side against one day.
   *
   * Carried here as well as on {@link SprintCardSchema} because the Agents-tab
   * control reads the FLEET payload, not the board's, and a timebox nobody can
   * see has passed is the fact this slice exists to show. Both default to the
   * absent answer, so a sprint file naming no dates still validates.
   */
  timebox: z.enum(['none', 'upcoming', 'running', 'late']).default('none'),
  /** The timebox as the row prints it — see {@link FleetSprintSchema.shape.timebox}. */
  timeboxLabel: z.string().default(''),
  /**
   * The sprint's plan array — the same structure `board.sprints` already carries
   * and `parseSprintMembers` produces. `AgentList.tsx` reads the fleet payload,
   * not the board payload, so without this the Delivery tab cannot join on sprint
   * membership (the bug that #386 did not fix).
   */
  members: z.array(SprintMemberSchema).default([]),
});
export type FleetSprint = z.infer<typeof FleetSprintSchema>;

/**
 * `FleetSchema`'s shape, without the either-spelling preprocess in front of it.
 *
 * `z.preprocess` types its input as `unknown`, so `z.input<typeof FleetSchema>`
 * is `unknown` and a fixture builder loses every field name. Consumers that
 * want the INPUT type read this; consumers that PARSE read `FleetSchema`, which
 * is the only one that accepts the old `waves` spelling.
 */
/**
 * A plan at `Draft`, as the Delivery tab needs it — the source of the WAITING ON
 * YOU row that says a decision is owed on a plan with no branch.
 *
 * `rounds` is OPTIONAL and never defaulted, for the reason `PlanMetaSchema`
 * gives: `undefined` means no `Rounds:` field (nobody has interrogated the
 * plan), and `0` means interrogated and found nothing.
 */
export const DraftPlanSchema = z.object({
  /** The plan's slug — the same key `AgentRow.plan` carries. */
  plan: z.string(),
  /** The plan's filename — the same value `AgentRow.planFile` carries. */
  planFile: z.string(),
  title: z.string().default(''),
  rounds: z.number().optional(),
  openQuestions: OpenQuestionsSchema.optional(),
  /** The tracker keys the plan answers, as `CardSchema.issues` carries them. */
  issues: z.array(z.string()).default([]),
  /**
   * The plan's assignee, author and approver — the same `PlanOwnerFields`
   * shape an `AgentRow` with no PR carries, so the ownership rule can tell
   * whose this row is. `''` where the plan names nobody, same as `title`, so
   * a payload from a server that predates these fields still parses.
   */
  assignee: z.string().default(''),
  author: z.string().default(''),
  approver: z.string().default(''),
});
export type DraftPlan = z.infer<typeof DraftPlanSchema>;

/**
 * The fleet's automatic verification, as `plot-fleetd` last wrote it to
 * `.plot/state/auto-verify-in-flight.json`.
 */
export const VerificationStatusSchema = z.object({
  /** Whether the fleet starts no verify run of any plan: three failed runs since the last success. */
  halted: z.boolean(),
  /** The plans with a run the fleet started that has not settled. */
  running: z.array(z.string()),
  /** The last reason the fleet gave per plan for starting no run. */
  refusals: z.record(z.string(), z.string()),
  /** The plans whose verification waits on a person, with the restart command. */
  rows: z.array(
    z.object({
      slug: z.string(),
      reason: z.string(),
      log: z.string(),
      restart: z.string(),
      stopped: z.boolean(),
      fleetHalted: z.boolean(),
    }),
  ),
});
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

/**
 * The fleet's automatic spec runs, as `plot-fleetd` last wrote it to
 * `.plot/state/auto-design-in-flight.json`.
 */
export const DesignStatusSchema = z.object({
  /** Whether the fleet starts no spec run of any plan: three failed runs since the last success. */
  halted: z.boolean(),
  /** The plans with a run the fleet started that has not settled. */
  running: z.array(z.string()),
  /** The last reason the fleet gave per plan for starting no run, including `ask-host`. */
  refusals: z.record(z.string(), z.string()),
  /** The plans whose spec run waits on a person, with the restart command. */
  rows: z.array(
    z.object({
      kind: z.literal('spec'),
      plan: z.string(),
      reason: z.string(),
      log: z.string(),
      restart: z.string(),
      stopped: z.boolean(),
      halted: z.boolean(),
    }),
  ),
});
export type DesignStatus = z.infer<typeof DesignStatusSchema>;

/**
 * One reviewer, fixer, design or verify agent the server read from a state file
 * (`.plot/state/review-in-flight.json`, `fixer-attempts/<pr>.json`,
 * `auto-design-in-flight.json`, `auto-verify-in-flight.json`). A reviewer run
 * also comes from a `plot-review` run lock, `<common git dir>/plot/state/reviews/<pr>-<sha>.lock`;
 * a lock and an in-flight entry on the same PR and head give one run.
 */
export const RoleRunSchema = z.object({
  id: z.string(),
  role: z.enum(['reviewer', 'fixer', 'design', 'verify']),
  /** The PR the run acts on; absent for a design or verify run. */
  pr: z.number().optional(),
  /** The plan the run acts on; absent for a reviewer or fixer run. */
  plan: z.string().optional(),
  /** The branch a design run claims; absent for every other run and from an older server. */
  branch: z.string().optional(),
  /** Epoch milliseconds; `null` where the source carries no start. */
  startedAt: z.number().nullable(),
  /** Present on a design or verify run that stopped or failed. */
  stopped: z.object({ reason: z.string(), restart: z.string(), log: z.string() }).optional(),
  /** A fixer run's attempt on the finding it answers, from 1; absent from an older server and from every other role. */
  attempt: z.number().int().positive().optional(),
  /** A fixer run's kind of finding, read from its in-flight attempt; absent from an older server and from every other role. */
  finding: z.enum(['high', 'ci', 'conflict']).optional(),
  /** A reviewer run's head commit, possibly abbreviated; absent from an older server and from every other role. A run with no head matches no PR. */
  head: z.string().optional(),
});
export type RoleRunPayload = z.infer<typeof RoleRunSchema>;

/** One bucket of the host's budget as the record last read it. */
export const MachineBudgetSchema = z.object({
  bucket: z.string(),
  limit: z.number().nullable(),
  remaining: z.number().nullable(),
  resetAt: z.number().nullable(),
  /** How the reading was come by; `predicted` reads as an estimate. Optional so an older server still parses. */
  basis: z.enum(['actual', 'predicted', 'unknown']).optional(),
});
export type MachineBudget = z.infer<typeof MachineBudgetSchema>;

/**
 * One `/api/fleet` plan index entry: the plan's file, the tracker issues its
 * `Issue:` field names, and the plan facts the counted slices read.
 *
 * `phase`, `type` and `slices` are optional so a client talking to an older
 * server still validates. An entry with no `phase` or `type` reads as a plan
 * the pulse does not omit.
 */
export const FleetPlanEntrySchema = z.object({
  file: z.string(),
  issues: z.array(z.string()).default([]),
  /** The plan's phase, in lower case. */
  phase: z.string().optional(),
  /** The plan's `Type:` value, as the plan store reads it. */
  type: z.string().optional(),
  /** The names of the slices that hold at least one non-deferred branch, in document order. */
  slices: z.array(z.string()).optional(),
});
export type FleetPlanEntry = z.infer<typeof FleetPlanEntrySchema>;

/** What the Machine line reads: the headroom verdict, its context, and the host budget. */
export const FleetMachineSchema = z.object({
  headroom: HeadroomSchema,
  /** The 1-minute load average, or null where unmeasured. */
  load1: z.number().nullable(),
  cores: z.number().nullable(),
  host: z.object({ connector: z.string(), buckets: z.array(MachineBudgetSchema) }).nullable(),
});
export type FleetMachine = z.infer<typeof FleetMachineSchema>;

export const FleetShape = z.object({
  generatedAt: z.string(),
  /** Seconds since the cached scan completed — the tab shows this. */
  ageSeconds: z.number(),
  /**
   * The commit the cached scan actually READ — the same honesty the tab gets
   * from "scanned 10s ago", for a consumer that cannot see the tab.
   *
   * The gap this closes was measured, not imagined. During a two-agent dispatch
   * on 2026-08-18 an operator read current-looking data while their local
   * `origin/main` was behind other agents' pushes; three wrong diagnoses
   * followed, including "the fleet endpoint is broken". The board was right
   * every time — it simply could not say WHICH WORLD it was right about.
   * `ageSeconds` dates the READ; this names what was read.
   *
   * NULL MEANS THE SCAN DID NOT SAY, and it may never be filled in from
   * `localHead` to avoid a null. Those are different facts, and substituting
   * one for the other is the original defect: a report signed with the name of
   * a commit it did not read. Null before the first scan, and null against a
   * scan predating `read_ref`.
   *
   * The string `unknown` is distinct from null: the scan looked and could not
   * resolve the ref (no remote, fresh clone). Absence of an answer, either way,
   * never reads as a confident one.
   */
  readRef: z.string().nullable().default(null),
  /**
   * How old that read is, in seconds — the age of the last SUCCESSFUL fetch of
   * the ref, not of the last finished scan.
   *
   * A scan keeps running after a failed `git fetch`, and this keeps counting
   * from the last fetch that refreshed the ref. `ageSeconds` is this value with
   * null read as 0, so both date the last successful fetch, not the last scan.
   * Null exactly when no fetch has ever succeeded — never 0, which would claim
   * a read that just happened.
   */
  readRefAge: z.number().nullable().default(null),
  /**
   * The local checkout, which MAY DIFFER from `readRef` — and when it does,
   * that difference is the whole answer.
   *
   * Reported even when it agrees with `readRef`, because "these two are the
   * same" is a fact a consumer needs stated rather than inferred from one
   * field's absence. Null when no scan has landed.
   */
  localHead: z.string().nullable().default(null),
  /** False until the first scan lands: "not ready yet", never an empty fleet. */
  ready: z.boolean(),
  /**
   * Whether `rows` and `summary` describe EVERY plan the scan found, or only
   * the ones that had resolved when this answer was built.
   *
   * A third state `ready` cannot express, and beside it for the same reason
   * `shrink` sits beside `error`: `ready` asks *has anything arrived*, this
   * asks *has everything*. A scan is 18.3 s on 84 branches against a 5 s
   * cadence, so between the two there is a long window where rows exist and
   * more are coming — and rendering that window as a finished answer is a count
   * of what has been measured presented as a count of what there is.
   *
   * What a consumer must do with `false`: render the rows it has, and render
   * every AGGREGATE — the summary counts, the stuck tally — as not-yet-arrived
   * rather than as the number given. The rows are true; the totals are true
   * about a document that is still being written.
   *
   * Defaults to true so a payload from a server predating the streaming scan
   * still validates, and reads as what that server actually meant: it only ever
   * published whole documents.
   */
  complete: z.boolean().default(true),
  /** Last scan error, if any. A failed refresh never clears a good result. */
  error: z.string().nullable(),
  /**
   * Why the bridge the board shows is old while the fleet still owns the scan:
   * its age and the fleet's last failed attempt. Null where the bridge is fresh
   * or the board scans itself.
   */
  scanNote: z.string().nullable().default(null),
  /**
   * What the most recent SUCCESSFUL scan lost relative to its predecessor.
   *
   * A DIFFERENT condition from `error`, and beside it rather than folded into
   * it, because the two are opposites in the one way that matters: `error` is a
   * scan that failed and whose result was therefore discarded, this is a scan
   * that SUCCEEDED and whose result was accepted. Reporting a shrink as an error
   * would claim the numbers below are the last good ones when they are in fact
   * the new ones.
   *
   * Cleared by the first scan that does not shrink — it describes the last
   * transition, never an accumulated history. A mark that outlived the condition
   * would leave the tab flagged permanently after one blip, which is the same
   * "flags everything, so flags nothing" failure `stuck` avoids by staying null.
   *
   * Defaults to null so a payload from an older server still validates, and null
   * reads as *nothing was compared* — which for that server is true.
   */
  shrink: PulseShrinkSchema.nullable().default(null),
  rows: z.array(AgentRowSchema),
  /**
   * THE SLICES this fleet holds — one entry per `(plan, wave)`, derived once on
   * the server beside the rows. See {@link SliceSchema} for what a slice is and
   * why it is a thing the contract carries rather than a string re-grouped by
   * every consumer.
   *
   * BESIDE `rows`, NOT DERIVED FROM THEM BY THE CLIENT — the `issues`/`agents`
   * precedent, and the whole point of the entity. A row is a branch that names
   * its slice; this is the slice that holds branches, and the section/completeness
   * it carries are the answers a consumer would otherwise re-derive from the
   * rows and disagree about.
   *
   * Defaults to [] so a client talking to an older server still validates. BUT
   * THE DEFAULT DOES NOT SAVE A CLIENT THAT CASTS: a Zod `.default()` fires only
   * at parse time, and the board CASTS this payload (`board as Board`) rather
   * than parsing it, so a renderer reading `fleet.waves` on a pre-slice pulse
   * gets `undefined`, not `[]`. This repo has shipped that bug before
   * (`FLEET_CONTROLS_DEFAULT`, 2026-08-22). A consumer must guard for the
   * absent case, and the server emits this field unconditionally — cold cache
   * included — so a live server never leaves it off.
   */
  slices: z.array(SliceSchema).default([]),
  summary: FleetReadingSchema.shape.summary,
  /**
   * The Fleet header's figure: today's finished-run output tokens, with the
   * other three counters in `title`. `text` is `—` where the spend record could
   * not be read: absent is not zero. Built by `fleetTokensFigure`.
   */
  tokensToday: z.object({ text: z.string(), title: z.string() }).strict().default({ text: '—', title: '' }),
  /**
   * How many branches cannot move, and in which of the four ways.
   *
   * A machine-countable tally beside the rows, the way every scan in this repo
   * ends on one: `plot-fleet-scan.sh`, `plot-merge-queue.sh` and
   * `plot-reconcile-scan.sh` all emit a summary line so a consumer reads it
   * rather than re-counting a body.
   *
   * EVERY STATE NAMED, EVERY ONE PRESENT AT ZERO. `stuck` alone would be the
   * one-label-many-states defect wearing a number — two conflicts and two
   * unpushed rebases are the same count and opposite errands — and a key that
   * disappeared when zero could not be read as zero, only as unknown.
   *
   * DERIVED FROM THE ROWS, never tallied beside the decision that produces
   * them: a counter incremented in parallel with a classification is a second
   * implementation of it, and the two drift the first time a state is added.
   *
   * All zeroes on an older payload, which is also the healthy-fleet answer.
   * That collision is acceptable here and nowhere else in this file: the
   * summary says HOW MANY, and `ready` already says whether anything was
   * looked at.
   */
  stuck: z.object({
    stuck: z.number(),
    artifact: z.number(),
    conflict: z.number(),
    unpushed: z.number(),
    ci: z.number(),
  }).default({ stuck: 0, artifact: 0, conflict: 0, unpushed: 0, ci: 0 }),
  /**
   * Who read PRs on this board's last tick: `fleet` where `fleetd`'s own
   * heartbeat is live under the reader lock, `reader <pid>` where a live
   * non-`fleetd` claim holds it, or `this board` where the lock names no
   * live holder.
   *
   * Defaulted, not optional: an older server that predates the reader lock
   * has no concept of this field, and `this board` is the one answer that was
   * already true of every board before the lock existed.
   */
  prReader: z.string().default('this board'),
  /**
   * PR data ages separately from the pulse, because the two sources fail
   * separately. null means it has never landed — not that it is fresh.
   */
  prAgeSeconds: z.number().nullable(),
  /**
   * The server's PR refresh cadence, in milliseconds — the clock `prAgeSeconds`
   * is measured against, not the client's own poll interval.
   *
   * `scheduleNextPr` stretches this per entry by the backend's per-refresh
   * request cost (`prRefreshMsFor`), so it is not one constant across a fleet.
   *
   * Null on an older server, matching every sibling field here
   * (`prNextInSeconds`, `scanNextInSeconds`): the client then falls back to its
   * own default cadence rather than inventing a value it was not told.
   */
  prIntervalMs: z.number().nullable().default(null),
  /**
   * Seconds until the server intends to fetch PR data again — backoff included,
   * because it is read from the one gate the fetch actually obeys.
   *
   * Optional, and its absence is load-bearing. `PR_REFRESH_MS` is 60 s but backs
   * off to 120 s when the host reports a rate limit, so a client ASSUMING 60 s
   * would count to zero and sit there through the wait — rendering "I don't
   * know" as "any moment now", which is the exact failure this whole view exists
   * to remove. An older server sends nothing here, and the client must then show
   * no PR countdown at all: the age alone is still true.
   */
  prNextInSeconds: z.number().nullable().default(null),
  /**
   * Seconds the next scheduled PR read is past due, 0 while it is still ahead.
   *
   * Null where no reader has scheduled the next read, or where the schedule is
   * a host backoff: the client then measures the data's age against
   * `prIntervalMs`. A reader stretches its cadence by the account's spend, so
   * this, not the age, says whether a read is late.
   */
  prOverdueSeconds: z.number().nullable().default(null),
  /**
   * Seconds until the server rescans git — the companion to `ageSeconds`, and
   * for the same reason `prNextInSeconds` exists.
   *
   * The client cannot compute this from its own poll interval, and trying to
   * was a real bug: `ageSeconds` dates the SERVER's scan (5 s timer) while the
   * client polls every 4 s, so `interval − age` was reliably negative and the
   * countdown sat at "next in 0s" forever. Two clocks, one subtraction.
   *
   * Null on an older server, and the client then shows the age without a
   * countdown — the same honest degradation as the PR side.
   */
  scanNextInSeconds: z.number().nullable().default(null),
  /**
   * The server's git scan interval in milliseconds — the cadence `readRefAge`
   * is stamped at. Null on an older server: the client then measures the age
   * against its own poll interval alone.
   */
  scanIntervalMs: z.number().nullable().default(null),
  prError: z.string().nullable(),
  /**
   * How many spenders the budget record accounts for on this account, or null
   * where the record could not be read.
   *
   * FOR THE SECONDARY-LIMIT BANNER, which is the one failure the number
   * explains. A secondary limit is local contention — the fix is closing a
   * board rather than waiting for GitHub — so the reader needs to know how many
   * spenders are competing. A spent quota is an account ceiling one spender can
   * reach alone, and naming a population there would point at the wrong lever.
   *
   * FROM THE RECORD, NEVER A HEADCOUNT. The spenders are eleven scripts, the
   * board, and a person at a terminal; a count of board processes misses the
   * scripts and a count of processes misses the person. `localSpenders` divides
   * the observed rate by one spender's share, which is the same arithmetic the
   * cadence divides by.
   *
   * Defaults to null so a client talking to an older server validates, and null
   * is an ABSENT MEASUREMENT rather than an idle account: the banner then names
   * the limit and invents no population.
   */
  prSpenders: z.number().nullable().default(null),
  /**
   * The cap on host calls this board has open at once, or null where nothing
   * licenses one.
   *
   * **DISCOVERED, NEVER COMPILED IN.** Derived from the connector's own limit
   * reading by `boundFromLimit` and lowered by every secondary refusal, so it
   * moves with the connector rather than with a constant somebody guessed.
   * Seven — the number the 2026-08-27 incident is usually quoted as — appears
   * nowhere: eight workers failed and seven is the inference from that one
   * event.
   *
   * NULL IS UNBOUNDED, NOT ZERO. A connector that reports no ceiling and has
   * refused nothing gives no evidence for any number, and the board runs as it
   * did before the cap existed.
   */
  prConcurrencyCap: z.number().nullable().default(null),
  /**
   * How many of the account's slots are claimed right now, or null where the
   * claims could not be read.
   *
   * **THE EVIDENCE THAT THE BOUND IS WORKING RATHER THAN MERELY QUIET.** A cap
   * that refuses nothing and reports nothing is indistinguishable from no cap
   * at all, which is why this is a number a reader can see: `2 of 5` says the
   * account has two callers in flight and room for three more.
   *
   * ACROSS PROCESSES, NOT WITHIN ONE. The claims are one directory per account
   * beside the budget record, so this counts the workers and the operator's own
   * shell as readily as it counts this board — the population 2026-08-27
   * measured.
   */
  prSlotsHeld: z.number().nullable().default(null),
  /**
   * The machine the fleet runs on and the host's remaining budget, for the Delivery tab's Machine line.
   *
   * `headroom` is the spawn-cost verdict and the only input to the line's dot; `load1` and `cores` are context. The
   * board measures at most once per 60 s per process and serves the last reading to every poll. `host` carries the
   * connector's own name and the record's reading per bucket, and is null where no connector is named or the record
   * is unread. Null on an older server and before the first measurement; the client then reads `unmeasured`.
   */
  machine: FleetMachineSchema.nullable().default(null),
  /**
   * Open tracker issues no plan references, for WAITING ON YOU.
   *
   * Beside `rows` rather than inside it — see `IssueRowSchema`. Defaults to []
   * so a client talking to an older server validates; `issueAnswer` is what
   * says whether that emptiness means anything, and a consumer must read the
   * two TOGETHER. [] alone is not "no issues".
   */
  issues: z.array(IssueRowSchema).default([]),
  /**
   * Every agent the dispatcher has launched, from the manifests under
   * `.plot/agents/`, newest first.
   *
   * **Beside `rows`, and not derived from them, because an agent is not a
   * branch.** A row is a branch and mentions its agent; this list is agents and
   * mentions their branches — `branch` is `''` for one that holds none, which is
   * the state `waiting` needs and no row can express. A running worker therefore
   * appears twice, as its branch's row and as its own entry, and that is not
   * duplication: the two entities differ.
   *
   * Defaults to [] so a client talking to an older server validates — the
   * `issues` precedent. Unlike `issues` it needs **no companion answer field**,
   * and the difference is worth stating: `issues` asks a remote tracker that can
   * refuse, time out or rate-limit, so `[]` there is ambiguous between "none"
   * and "never asked". This reads a local directory. An unreadable or absent
   * `.plot/agents` means no dispatch has run, which is a real answer rather than
   * a failure to obtain one.
   */
  agents: z.array(AgentEntrySchema).default([]),
  /**
   * Every plan at `Draft` in the working tree, whether or not a branch row
   * names it. The client decides which of them get a WAITING ON YOU row: only
   * a plan no row in `rows` belongs to, because a Draft plan with a branch
   * already reaches that section through the per-branch classifier.
   *
   * Defaults to [] so a client talking to an older server validates, the
   * `agents` precedent. The client casts the fleet rather than parsing it, so
   * a reader must still write `fleet.draftPlans ?? []`.
   */
  draftPlans: z.array(DraftPlanSchema).default([]),
  /**
   * Metadata about the registry the board read — directory, manifest count, and
   * how many entries were synthesized. Makes a synthesized fleet legible: a
   * reader seeing `0 manifests, 12 synthesized` knows immediately that the
   * fleet on screen has no identities and no drop actions.
   *
   * Optional so a client talking to an older server still validates. The client
   * must guard for the absent case — a missing `registry` renders as nothing
   * rather than as zeroes. The server emits this field unconditionally.
   */
  registry: RegistryInfoSchema.optional(),
  /**
   * Every plan at the default branch, keyed by slug, with its file and the
   * tracker issues its `Issue:` field names — the same read `ticketPlansOf`
   * already makes, carried onto the payload so `planIndexOf` can resolve a
   * plan reference from `/api/fleet` alone, before `/api/board` answers.
   *
   * Optional so a client talking to an older server still validates, the
   * `registry` precedent: metadata about a read, not a list the client always
   * needs a value for. The server emits this field unconditionally.
   */
  plans: z.record(z.string(), FleetPlanEntrySchema).optional(),
  /**
   * Whether anything supervises the fleet — the WORKING header's second
   * annotation, beside the registry's.
   *
   * Optional so a client talking to an older server still validates, and the
   * ABSENT case renders as nothing rather than as `unknown`. The distinction is
   * worth the extra state: a server that predates this field was never asked
   * the question, while `unknown` is a server that asked and got no answer. The
   * server emits this field unconditionally.
   */
  supervisor: SupervisorSchema.optional(),
  /**
   * Whether fleetd is alive, as two facts: what its heartbeat file reads and
   * what the board's channel link reads. They can disagree, and neither wins.
   * Optional so a client talking to an older server still validates.
   */
  fleetd: z.object({ file: z.enum(['live', 'stale', 'absent']), channel: z.enum(['unknown', 'up', 'down']) }).optional(),
  /**
   * Where the last refresh took the view from: `snapshot` where the board
   * installed fleetd's snapshot, `own` where it read for itself, `held` where a
   * live fleetd speaks another snapshot protocol and the board installed only
   * fleetd's bridge. Optional so a client talking to an older server still
   * validates.
   */
  viewSource: z.enum(['snapshot', 'own', 'held']).optional(),
  /**
   * The note a `held` view shows: both snapshot protocols and the command that
   * reloads fleetd (`heldViewNote`). Null for every other view.
   */
  heldNote: z.string().nullable().default(null),
  /**
   * Whether the tracker could be asked. `.nullable()` because the cache entry
   * this reads now seeds `null` ("not read yet") rather than `unsupported` —
   * see `freshCacheEntry`. Defaults to `unsupported` only for an OLDER server
   * that sends nothing at all: that server never asked the question, and
   * `unsupported`, not `null`, is what keeps a client built against this
   * schema from showing a pending button forever against a server that will
   * never answer.
   */
  issueAnswer: IssueAnswerSchema.nullable().default('unsupported'),
  /** The failure, when `issueAnswer` is `failed` — shown, never swallowed. */
  issueError: z.string().nullable().default(null),
  /**
   * The sentence shown where `issueAnswer` is `unsupported` and a reason is
   * known — the domain's `issueAbsence`. Null where none is known, which an
   * older server and a board that has not asked yet both send.
   */
  issueAbsence: z.string().nullable().default(null),
  /**
   * The kind of absence `issueAbsence` names. Null where none is known, which an
   * older server and a board that has not asked yet both send, and a client
   * then reads a bare `unsupported` answer as before.
   */
  issueAbsenceKind: IssueAbsenceKindSchema.nullable().default(null),
  /**
   * The `Auto-review` key of `## Plot Config`, as the server read it. Absent
   * where the key is missing or an older server sends nothing; never defaulted.
   */
  autoReview: z.boolean().optional(),
  /** The `Correction budget` key, absent on the same terms as `autoReview`. */
  correctionBudget: z.number().optional(),
  /**
   * How old the rows in `issues` are, where they came from `issues.json`
   * rather than a live read — the fleet's own `at` on the index, not the
   * moment this board read the file. Null where the rows are fresh (a live
   * answer, or none shown), and on an older server, which sends nothing here.
   */
  issueAgeSeconds: z.number().nullable().default(null),
  /**
   * Which unplanned open tickets WAITING ON YOU shows, decided on the server
   * by the domain's `waitingTickets` over every unplanned open row the read
   * holds — not only the 50 `issues` sends.
   *
   * `null` only where the read failed or the source is `nobody`; the section
   * then falls back to `issueError` or `issueAbsence`. Optional so a client
   * talking to an older server still validates, and the ABSENT case renders
   * as the pre-slice behaviour — `issues` cut to 50 with no count and no
   * notice — rather than as a server that answered and found nothing.
   */
  waiting: FleetWaitingSchema.nullable().optional(),
  /**
   * The issue index as the Delivery tab's release line reads it: each open and
   * closed row's `releases` and nothing else, so the domain's
   * `releaseTicketWording` counts on the client without a second read.
   *
   * `null` where `issues.json` holds no usable rows (no read yet, source
   * `nobody`); `closed` is null where no closed read has answered. Optional so
   * an older server renders the line with slice counts only.
   */
  releaseTickets: ReleaseTicketsSchema.nullable().optional(),
  /**
   * What the newest merged release still owes, for the Delivery tab's
   * `unbooked` row: `releaseUnbooked`'s answer and the reading it came from,
   * `fleetd` (the channel's `release unbooked` finding) or `board` (the
   * board's own reading). Optional so an older server renders no row.
   */
  releaseUnbooked: ReleaseUnbookedShownSchema.optional(),
  /**
   * The release tags merged into the default branch that carry a version an
   * Active sprint names, each `{ tag, date }`; `'unaskable'` where the read
   * failed. A release card no release PR binds whose version a tag carries
   * reads released. Optional so an older server reads as unaskable.
   */
  releaseTags: z.union([z.array(z.object({ tag: z.string(), date: z.string() })).readonly(), z.literal('unaskable')]).optional(),
  /**
   * The issues the Tickets section's scope groups read, from the same open and
   * closed sets as `releaseTickets`, with no `ISSUE_LIMIT` cut: each row a plan
   * names, each row whose title is a review finding title, and each row a
   * card's `refutedIssues` names. `[]` where no issue read holds rows.
   */
  planTicketRows: z.array(PlanTicketRowSchema).default([]),
  /**
   * The plans that name each ticket, keyed by issue key, from the same plan
   * read that marks `waiting` rows planned. `{}` where the plans could not be
   * read or no issue read has run.
   */
  ticketPlans: z.record(z.string(), z.array(TicketPlanSchema)).default({}),
  /**
   * The two fleet controls, SHARED across every board reading this repo.
   *
   * The switch belongs to NOT STARTED (*is the queue being served?*) and the
   * cap to WORKING (*how many agents at once?*), each rendered on the section it
   * is about. They ride here rather than in `localStorage` on purpose: they
   * spawn agents that write code, so two people reading one board must not
   * disagree about whether the fleet is running — the board's one departure from
   * *view state in the URL, convenience in localStorage*. The server reads them
   * from `.plot/state/fleet-controls.json` on every render, seeded from
   * `## Plot Config`; the client renders these values and POSTs a change to
   * `/api/fleet-controls`, holding no authoritative copy of its own.
   *
   * Defaults `{ autoDispatch: false, parallelAgents: 3 }` so a payload from a
   * server predating this slice still validates and reads as a fleet that is not
   * serving its queue — the safe direction, since this slice dispatches nothing
   * and slice 3 acts only while the switch is on.
   */
  fleetControls: z
    .object({
      autoDispatch: z.boolean(),
      parallelAgents: z.number().int(),
      /**
       * Whether the operator has said *now anyway* to a starved machine.
       *
       * NAMED HERE BECAUSE THE CLIENT CASTS THIS PAYLOAD RATHER THAN PARSING
       * IT — a Zod default never fires client-side, so a field the schema does
       * not name is `undefined` in the renderer no matter what the server
       * sends. Optional so a payload from a server predating this field still
       * validates; absent reads as no override, which keeps the deferral in
       * force rather than silently disabling it.
       */
      machineOverride: z.boolean().optional(),
      /**
       * The four automatic-step switches beside auto-dispatch. Optional for
       * the reason `machineOverride` is: the client casts this payload, and an
       * absent switch reads as off.
       */
      autoReview: z.boolean().optional(),
      autoVerify: z.boolean().optional(),
      autoDesign: z.boolean().optional(),
      autoAdmit: z.boolean().optional(),
      /**
       * How many workers are in WORKING — the registry size, one derivation
       * read twice.
       *
       * The WORKING section renders one row per registry entry (`agents`). This
       * is that same count, computed server-side so the stepper's "N working"
       * label matches the rows without re-deriving in the client. `agents.length`
       * is the whole rule — every entry renders, so every entry is counted.
       *
       * This is NOT the cap's balance (that's `parallelAgents − liveAgentCount`,
       * computed by auto-dispatch). It is the size of what the user sees in the
       * WORKING section.
       *
       * OPTIONAL for backwards compatibility: a payload from a server predating
       * this field should render no count rather than a wrong one.
       */
      working: z.number().int().optional(),
    })
    .default(FLEET_CONTROLS_DEFAULT),
  /**
   * The Active sprints, each with its release and four `status` counts — what
   * the Agents-tab sprint control renders. One entry per Active sprint (two
   * teams may share one train); [] where none is Active, which the control shows
   * as its disabled-but-visible state.
   *
   * Aggregated server-side from `plan.status` on the render clock, beside `rows`
   * and for the same reason: a sprint file edited between two scans, or a plan
   * whose status just moved, shows on the very next poll. Emitted
   * UNCONDITIONALLY — [] on a cold cache — because the client CASTS this payload
   * and a Zod `.default([])` never fires client-side; a field the server left
   * off would reach the renderer as `undefined`, the `fleetControls` lesson from
   * 2026-08-22.
   */
  sprints: z.array(FleetSprintSchema).default([]),
  /**
   * Estate-wide counts over ALL plans, the same three buckets the sprint counts
   * use. Shown in the sprint control when the filter is OFF, so a reader sees
   * the effect of turning it on: "21 members" versus "112 plans".
   *
   * Computed by the same derivation as the sprint counts (`open + wip + done +
   * withdrawn = total`), which is the plan's requirement — one derivation, two
   * scopes, so the numbers cannot disagree about what a bucket means.
   *
   * Defaults to zeroes so a payload from an older server still validates, and
   * zeroes beside `ready: false` read as *nothing measured yet* rather than
   * *an empty estate*. The same rule the stuck counts already follow.
   */
  estateTotals: SprintCountsSchema.default({ total: 0, open: 0, wip: 0, done: 0, withdrawn: 0 }),
  /**
   * The branch the MAIN CHECKOUT is on — where a person and the master agent
   * do the concept work — derived from git, never recorded.
   *
   * NOT THE SERVER'S CHECKOUT. The board server may run from a linked worktree,
   * or from the main checkout while the operator works in another. What this
   * names is the first entry of `git worktree list`, which is the main checkout
   * whether or not it is where the server started. Measured 2026-08-25: the
   * first entry is `…/plot` at `bug/a-head-counts-its-own-waves`, the operator's
   * branch, regardless of which worktree `pnpm board` ran in.
   *
   * READ ON A TTL, NOT ONCE. Unlike `server.branch`, which is the branch the
   * server process serves and changes only when a new process starts, this can
   * change WHILE THE SERVER RUNS: the operator `git checkout` in the main tree
   * while the board stays open. The TTL shape from `server-info.ts` (#410) is
   * copied, 5 s — the fork stays off the per-request path and a checkout shows
   * up within seconds.
   *
   * EMPTY STRING FOR EVERY FAILURE. Detached HEAD, not a git repo, unresolvable
   * main checkout — all three produce `''`, and `''` renders NO ROW AT ALL. Not
   * the label alone, not a placeholder, not a short SHA. Absent is not false;
   * the field is `''` and never absent. The schema's convention is that absent
   * and empty answer different questions, and this is the empty one: the board
   * asked and got no answer.
   *
   * Defaults to `''` so a client talking to an older server validates. `''` is
   * also the signal to render nothing, so the default is the honest one.
   */
  masterAgentBranch: z.string().default(''),
  /**
   * The prefix for constructing branch URLs on this repo's host.
   *
   * `branchUrlBase(origin)` in `fleet.ts` — `https://github.com/org/repo/tree/`
   * for GitHub, `https://bitbucket.org/org/repo/branch/` for Bitbucket Cloud,
   * `''` for any host whose branch-page shape the board does not recognise.
   *
   * THE MASTER AGENT ROW needs it to link its branch. Every other row receives
   * its `branchUrl` fully constructed server-side; this row is assembled
   * client-side from `masterAgentBranch`, so the prefix must travel with it.
   *
   * `''` renders as plain text — the same rule `branchUrl` follows on rows.
   * Defaults to `''` so a client talking to an older server validates; that
   * default is also the "unknown host" answer, so the two are consistent.
   */
  branchUrlBase: z.string().default(''),
  /**
   * The fleet's automatic verification: the halt, the runs, the refusal per
   * plan and the *Waiting on you* rows. `null` where the state file cannot be
   * read. The board renders no row from it yet.
   */
  verification: VerificationStatusSchema.nullable().default(null),
  /**
   * The fleet's automatic spec runs, the same shape as `verification` for the
   * design pass. `null` where the state file cannot be read. The board
   * renders no row from it yet.
   */
  design: DesignStatusSchema.nullable().default(null),
  /**
   * The reviewer, fixer, design and verify agents, each read from its own state
   * file on the render clock. A source that cannot be read adds none. Absent from
   * an older server, so the client reads `?? []`.
   */
  roleRuns: z.array(RoleRunSchema).default([]),
  /**
   * The run bounds in seconds the Time left column measures against; `null`
   * where the board could not read one. Absent from an older server.
   */
  bounds: z
    .object({ worker: z.number().nullable(), reviewer: z.number().nullable(), fixer: z.number().nullable() })
    .optional(),
  /**
   * Where the hub's copy of fleetd's snapshot stands. `mismatch` names both
   * protocol versions, with `theirs` absent where an older fleetd refused the
   * purpose. Absent from an older server. The board renders nothing from it yet.
   */
  snapshotChannel: z
    .discriminatedUnion('state', [
      z.object({ state: z.literal('absent') }),
      z.object({ state: z.literal('resyncing'), reason: z.string() }),
      z.object({ state: z.literal('current'), epoch: z.string(), generation: z.number() }),
      z.object({ state: z.literal('mismatch'), reason: z.string(), ours: z.number(), theirs: z.number().optional() }),
    ])
    .optional(),
});
export const FleetSchema = z.preprocess(readEitherSpelling, FleetShape);
export type Fleet = z.infer<typeof FleetSchema>;

/* ------------------------------------------------------------------ */
/* /api/attention — what needs doing, and by whom                      */
/* ------------------------------------------------------------------ */

/**
 * WHY a row needs attention — a verdict, which is the one thing `/api/fleet`
 * deliberately does not produce.
 *
 * The read path answers *what is true* and is silent on *what should I do*.
 * That silence is not an oversight — a board for an eye that glances renders
 * facts and lets a person conclude — but it means every consumer assembles the
 * same conclusion by hand from `state`, `group`, `note`, `worker`, `localDirty`
 * and `localAhead`. An operator did exactly that for an afternoon on
 * 2026-08-18, in a shell guard beside the board, and it gathered nothing the
 * board did not already have: its whole value was three lines of judgement.
 *
 * EVERY VERDICT TRACES TO A FACT THE SCAN ALREADY REPORTS, and the `evidence`
 * field below carries the trace so a reader can check the claim rather than
 * take it. A verdict the board guessed is the defect this repo has spent days
 * removing; the rule that prevents it is that this enum can only ever RENAME
 * something already in the payload.
 *
 * | verdict        | traces to                        | the move          |
 * |----------------|----------------------------------|-------------------|
 * | `abandoned`    | `worker: 'failed' \| 'ended'`     | restart it        |
 * | `unfinished`   | `worker: 'stalled'`              | resume it         |
 * | `question`     | `worker: 'waiting'`              | answer it         |
 * | `ci-approval`  | `pr.state: 'none'`               | approve the run   |
 * | `ci-failing`   | `pr.state: 'failing'`            | look at the checks|
 * | `conflict`     | `pr.state: 'conflicts'`          | rebase it         |
 * | `review`       | `worker: 'finished'`, or a green PR | review it      |
 * | `unpushed`     | `stuck.state: 'unpushed'`        | push it           |
 * | `eligible`     | `waitingOn: 'click'`             | claim it          |
 *
 * `abandoned` COVERS `failed` AND `ended` AND NOTHING ELSE. Both mean a process
 * stopped and left nobody working, and both take the same move — restart it —
 * which is the only test that matters for merging two states into one verdict.
 * `stalled` is deliberately NOT among them: its move is *resume*, which sends a
 * worker back to work rather than starting one over, and the guard that
 * conflated them restarted a branch into work it had already done.
 *
 * `question` NEVER READS AS `abandoned`, and this is the verdict the prototype
 * learned the hard way. It restarted one branch twice while its worker waited
 * on an answer it had asked for; the second restart re-ran what the first had
 * finished. Uncommitted files look identical whether a worker walked away or is
 * holding the door open — only a marker IN THE TREE separates them, and the
 * scan is what reads it.
 */
export const AttentionVerdictSchema = z.enum([
  'abandoned',
  'unfinished',
  'question',
  'ci-approval',
  'ci-failing',
  'conflict',
  'review',
  'unpushed',
  'eligible',
  // ---------------------------------------------------------------------
  // THE MONITORS' VERDICTS — read from a finding rather than from a row field
  // ---------------------------------------------------------------------
  //
  // The nine above rename something the SCAN reports. These nine rename
  // something a MONITOR published, and they are separate values rather than a
  // mapping onto the first nine because the two say different things about the
  // same branch. `owes-review` is the case in point: its row reads `finished`
  // or `none` on `worker` and carries no PR — indistinguishable from a branch
  // nobody has started, which is exactly why the scan alone could not report
  // it, and why finished work sat invisible twice in one session.
  //
  // The `evidence` rule holds unchanged. A monitor publishes its own evidence
  // string — the CPU delta, the missing PR, the marker path — and it travels
  // onto the entry, so a verdict here is as auditable as one read off a row.
  'idle',
  'gone',
  'owes-review',
  'owes-answer',
  'owes-gate',
  'unlanded',
  'build-failed',
  'build-approval',
  'build-timed-out',
  'head-moved',
]);
export type AttentionVerdict = z.infer<typeof AttentionVerdictSchema>;

/**
 * One thing that needs attention, with the fact that says so.
 *
 * EVIDENCE TRAVELS WITH THE VERDICT — the rule `StuckSchema` states for the
 * same reason. An entry that says *abandoned* and makes the reader go find out
 * why has moved the investigation rather than removed it, and worse, it cannot
 * be audited: a caller has no way to tell a verdict read off the scan from one
 * the endpoint invented. `evidence` names the row field the verdict came from,
 * so the claim is checkable against `/api/fleet` without running anything.
 */
export const AttentionItemSchema = z.object({
  /** The branch this is about, or "" for a PR that no plan's branch list names. */
  branch: z.string().default(''),
  /** Why it needs attention — see `AttentionVerdictSchema`. */
  verdict: AttentionVerdictSchema,
  /**
   * The single move that clears it, in words — *restart it*, *answer it*.
   *
   * PROSE, and prose ONLY, deliberately. `verdict` is the value a consumer
   * branches on; this is the sentence it shows a person. They are separate
   * fields precisely so nobody has to parse the sentence to get the value —
   * the "parser for a format nobody declared" shape this contract keeps
   * removing. A reworded action must never change a caller's behaviour.
   */
  action: z.string(),
  /**
   * The row field this verdict was read from — `worker: failed`, `pr.state:
   * none`. The audit trail, and the whole reason a caller can trust the list.
   */
  evidence: z.string(),
  /**
   * The PR number where one exists, else null.
   *
   * Null rather than 0: a branch with no PR has no number, and 0 is a number.
   * The same rule every absent value in this file follows.
   */
  pr: z.number().nullable().default(null),
  /** The plan file this branch belongs to, or "" for an unplanned PR. */
  planFile: z.string().default(''),
  /** The row's own note, verbatim — the fuller sentence the board renders. */
  note: z.string().default(''),
  /**
   * Which monitor found this, or null where the verdict was read off the row.
   *
   * AN ENTRY MUST SAY WHICH MONITOR SPOKE. A WorkerMonitor `idle` and an
   * AgentMonitor finding call for different responses — one is a process to
   * look at, the other a debt to discharge — and an entry that flattened them
   * would make every reader re-derive which, from the verdict, by hand.
   *
   * NULL IS NOT "NO MONITOR", it is *this verdict did not come from one*. The
   * nine scan-derived verdicts are read from row fields the fleet scan
   * produces, and naming a monitor for them would claim a reading nobody took.
   */
  monitor: MonitorNameSchema.nullable().default(null),
  /**
   * Which subject the monitor was watching — *the process*, *the desk*, *the
   * run* — or "" where no monitor found it.
   *
   * PROSE BESIDE THE VALUE, the split `action` and `verdict` already make.
   * `monitor` is what a caller branches on; this is the phrase it shows a
   * person, so a rewording never changes a consumer's behaviour.
   */
  subject: z.string().default(''),
  /**
   * When this finding first held, ISO-8601, or "" where it came from a row.
   *
   * A MONITOR'S FINDING HAS AN AGE THE ROW CANNOT GIVE IT. The AgentMonitor
   * samples every five minutes and publishes only on change, so a debt held for
   * an hour and one first seen at the last pass carry the same `measuredAt` and
   * very different `since`. On a slow cadence this is the field that says how
   * long nobody noticed.
   */
  since: z.string().default(''),
});
export type AttentionItem = z.infer<typeof AttentionItemSchema>;

/**
 * A branch nobody has taken, with what an agent needs to take it.
 *
 * Its own shape rather than an `AttentionItem`, because it answers a different
 * question. The other three lists say *something went wrong, here is the move*;
 * this one says *here is work, here is where the specification is*. Forcing one
 * shape over both would give every claimable branch an empty `evidence` and a
 * `verdict` that never varies — a field carrying no information is worse than
 * no field.
 */
export const ClaimableSchema = z.object({
  branch: z.string(),
  /** The plan's filename, as `/plan/<file>` wants it. */
  plan: z.string(),
  /** The slice this branch sits in — `(unnamed)` where the plan has no `###`. */
  wave: z.string(),
  /**
   * Where this branch's hand-off brief IS or WOULD BE — a path, always, plus
   * `briefExists` saying which of the two it is.
   *
   * BOTH FIELDS, because a missing brief is the NORMAL case rather than an
   * error. `plot-dispatch.sh` reports `brief=missing` unconditionally and says
   * why: it cannot write one and never will — a brief is interpretation, and
   * `/plot-implement` owns it. So an eligible branch usually has none, and a
   * path alone would be a confident claim about a file that is not there.
   *
   * The path is still worth reporting when the file is absent: it is where the
   * caller should LOOK, and where `/plot-implement` will put it.
   */
  brief: z.string(),
  /** Whether the file at `brief` exists. False is common and is not an error. */
  briefExists: z.boolean().default(false),
  /**
   * How long this has been waiting to be started, in days, or null.
   *
   * `AgentRow.waitingDays` forwarded — a different clock from a branch's tip
   * age, and the one that matters for work nobody has begun. Null where the
   * plan's approval date is unavailable, never 0, which would claim it was
   * approved today.
   */
  waitingDays: z.number().nullable().default(null),
});
export type Claimable = z.infer<typeof ClaimableSchema>;

/**
 * What needs attention right now, split by WHO can clear it.
 *
 * Four lists rather than one, and the split is by actor rather than by
 * severity, because that is the question a caller actually has. An agent asks
 * *what can I pick up* and reads `claimable`; it asks *what did my fleet drop*
 * and reads `needsAgent`. A person asks *what is on me* and reads `needsHuman`
 * and `waiting`. One ranked list would make every caller filter, and they would
 * filter differently.
 *
 * READ-ONLY AND IDEMPOTENT. It NAMES candidates; it reserves nothing and starts
 * nothing. `/api/dispatch` spawns work and is same-origin locked precisely
 * because it does — keeping this endpoint read-only preserves the split this
 * repo rests on, where read-only investigation gates every write, and it leaves
 * the seam where a person can disagree with a verdict. That seam earned its
 * place: the prototype's judgement was wrong twice before it learned about
 * questions.
 */
export const AttentionSchema = z.object({
  generatedAt: z.string(),
  /**
   * FALSE UNTIL THE FIRST SCAN LANDS — and the reason this field exists is that
   * without it a cold cache and a quiet fleet are the same four empty lists.
   *
   * They are opposite facts. *Nothing to do* invites a caller to stop; *nothing
   * has been read yet* invites it to wait and ask again. A caller that cannot
   * tell them apart concludes the first, exits, and the fleet sits still — the
   * failure `2026-08-18-not-yet-asked-is-not-nothing` shipped this same rule
   * for on the board's own rows.
   *
   * `Fleet.ready` verbatim, not a second computation of it.
   */
  ready: z.boolean(),
  /** Seconds since the cached scan completed, or null when none has. */
  ageSeconds: z.number().nullable().default(null),
  /**
   * The commit the scan actually read, or null — `Fleet.readRef` forwarded.
   *
   * WHICH WORLD these verdicts are about. A verdict is a stronger claim than a
   * fact, so it needs the provenance at least as much: *restart this branch* is
   * advice, and advice about a world three pushes old is worse than none.
   * Never filled in from `localHead` to avoid a null — those are different
   * commits, and substituting one is the original defect slice 1 removed.
   */
  readRef: z.string().nullable().default(null),
  /** Last scan error, if any — a failed refresh never clears a good result. */
  error: z.string().nullable().default(null),
  /** Work that stopped and needs a machine put back on it. */
  needsAgent: z.array(AttentionItemSchema).default([]),
  /** Work that cannot move without a person: a click, a look, a review. */
  needsHuman: z.array(AttentionItemSchema).default([]),
  /**
   * Workers holding the door open on an unanswered question.
   *
   * ITS OWN LIST rather than part of `needsHuman`, although a person clears
   * both. The distinction is what it costs to get it wrong: an unanswered
   * question is the one state where the WRONG move — restarting — actively
   * destroys work, by re-running what the worker already finished before it
   * asked. Everything in `needsHuman` merely waits longer if ignored. A list
   * that a caller can see and skip is not the same as one folded into a general
   * pile, and the prototype folded it in twice.
   */
  waiting: z.array(AttentionItemSchema).default([]),
  /** Branches nobody has taken, and where each one's specification is. */
  claimable: z.array(ClaimableSchema).default([]),
});
export type Attention = z.infer<typeof AttentionSchema>;

/**
 * `POST /api/claim` — the result of reserving one branch.
 *
 * IT RETURNS THE RESULTING STATE, NOT AN ACKNOWLEDGEMENT. That is the whole
 * reason the endpoint exists rather than being a second button. An agent's loop
 * today is *edit markdown, push, and hope the derived view agrees*, and every
 * step of it can fail quietly — the failure that produced a plan which was
 * valid and invisible at the same time. A `200 OK` with no state leaves the
 * caller doing exactly what this replaces: asking a second endpoint whether the
 * first one landed, and guessing when the answer is stale.
 *
 * `claimed` is the fact; `branch` is what the claim mechanism CHOSE. The
 * endpoint takes a plan slug and not a branch name because `plot-dispatch.sh`
 * picks the branch itself, by asking the fleet scan which one is eligible —
 * eligibility is slice arithmetic and lives in one place. A caller that wants a
 * specific branch is asking for a rule this system deliberately does not have.
 */
export const ClaimResultSchema = z.object({
  /** The plan the claim was requested against. */
  slug: z.string(),
  /**
   * Whether a branch is now reserved for this caller.
   *
   * FALSE IS NOT AN ERROR, and the distinction is the endpoint's most useful
   * one. Losing a claim race is the normal outcome of a fleet doing its job:
   * two dispatchers ask at once, the refs diverge, and the loser's push is
   * rejected as non-fast-forward. That rejection IS the concurrency control, so
   * a caller that gets `claimed: false` should ask again for different work,
   * not retry this branch or report a fault.
   */
  claimed: z.boolean(),
  /**
   * The branch that was claimed, or null when nothing was.
   *
   * Null in two different situations that share a shape: nothing was eligible,
   * and something was eligible but another session won it. `reason` is what
   * tells them apart, and a caller that acts on the null alone will retry a
   * plan that has no work left in it.
   */
  branch: z.string().nullable().default(null),
  /** Where the worktree for that branch is, or null when nothing was claimed. */
  worktree: z.string().nullable().default(null),
  /**
   * The claim mechanism's own words — never this server's paraphrase of them.
   *
   * `plot-dispatch.sh` says `dispatched <branch> → <path>`, or
   * `skipped <branch> (claimed by another session)`, or nothing at all when the
   * eligible set is empty. Forwarding that verbatim is what keeps the endpoint
   * a wrapper: a summary written here would be a second account of an outcome
   * that already has one, free to disagree with it exactly when something
   * unusual happened.
   */
  reason: z.string(),
  /** The script's machine-countable footer, forwarded whole for auditing. */
  summary: z.string().default(''),
});
export type ClaimResult = z.infer<typeof ClaimResultSchema>;

/**
 * The phase transitions this API can apply.
 *
 * ONE ENTRY, AND THE SHORTNESS OF THIS LIST IS A FINDING RATHER THAN A GAP.
 * Plot has four phases and three transitions between them, but only
 * `Draft → Approved` has a mechanical implementation: `plot-approve.sh`, which
 * performs seven writes with no judgement in any of them. `Delivered` and
 * `Released` are written by /plot-deliver and /plot-release as PROSE — an agent
 * editing markdown — and there is no script to wrap.
 *
 * So supporting them here would mean writing the phase rules a second time,
 * beside the ones that already exist in the spokes, which is the single thing
 * this branch was told not to do. The endpoint refuses them by name instead,
 * and says which command owns them. A refusal that names the owner is a smaller
 * failure than a duplicate guardrail that drifts.
 */
export const TransitionSchema = z.enum(['approve']);
export type Transition = z.infer<typeof TransitionSchema>;

/**
 * `POST /api/transition` — the result of applying one phase transition.
 *
 * THE GUARDRAILS ARE NOT NEGOTIABLE THROUGH THIS ROUTE. A transition the spoke
 * would refuse is refused here, with the spoke's own reason, because the spoke
 * is what evaluates it: this endpoint runs `plot-approve.sh` and reports what
 * it said. There is no phase check in this server at all, and that absence is
 * the design — an API that could approve an unreviewed draft would have become
 * a bypass of the lifecycle rather than an interface to it.
 */
export const TransitionResultSchema = z.object({
  slug: z.string(),
  /** Which transition was requested. */
  transition: TransitionSchema,
  /** Whether the plan is now in the target phase. */
  applied: z.boolean(),
  /**
   * The plan's phase AFTER the attempt, re-read from the file — never assumed
   * from the exit code.
   *
   * READ BACK, NOT INFERRED. The endpoint's entire promise is that the caller
   * never has to re-derive whether its write landed, and inferring `Approved`
   * from `exit 0` would be the same act of hoping this replaces. Null when the
   * plan cannot be parsed at all, which is itself worth reporting rather than
   * flattening into a phase that sounds plausible.
   */
  phase: z.string().nullable().default(null),
  /**
   * Why, in the words of whatever decided it.
   *
   * On a refusal this is the spoke's own sentence — *"Plan is still a draft PR
   * (#N). Mark it ready for review first."* — forwarded rather than replaced.
   * Replacing it with a status name sends the reader to a terminal, and then
   * the command could have been typed there in the first place.
   */
  reason: z.string(),
});
export type TransitionResult = z.infer<typeof TransitionResultSchema>;

/**
 * The `author` the board's continue control sends, and the author
 * `POST /api/continue` records when a request names none. The board holds no
 * session and no config key names its operator, so it names the channel the
 * answer came through rather than a person.
 */
export const BOARD_ANSWER_AUTHOR = 'board';
