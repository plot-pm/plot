import {
  LIVE_STATES,
  identityWasDeclared,
  isFree,
  type Agent,
} from '../entities/agent.ts';
import type { Branch, FleetReading } from '../entities/fleet.ts';
import {
  deferralMessage,
  dispatchDefers,
  hasRoomToDispatch,
  type Machine as MachineEntity,
} from '../entities/machine.ts';
import { ceilingFor } from './fleet-size.ts';
import { sliceHold, startabilityVerdict } from './verdict.ts';
import { branchForeignReason } from './slice-foreign-repo.ts';

/**
 * The planners behind auto-dispatch: which plans to fan out on a pulse, and how
 * many branches each may start. Every function here is pure — values in, values
 * out, no clock, no disk and no process.
 *
 * The cross-pulse cap is `parallelAgents − (live + inFlight)`: `--max N` bounds
 * one invocation of `plot-dispatch.sh`, so the planner subtracts what is
 * already live or marked in flight before it hands a plan its `max`. Lowering
 * the cap or switching the control off withholds the next dispatch and stops no
 * running agent.
 */

/** The registry states that occupy a concurrency slot. */
const LIVE: ReadonlySet<string> = new Set<string>(LIVE_STATES);

/** What the planner reads of an agent registry entry. */
export type AutoDispatchAgent = Pick<Agent, 'branch' | 'identity'> & { state: string };

/** The fleet controls the planner reads. */
export interface AutoDispatchControls {
  /** Whether queued slices start without a click. */
  autoDispatch: boolean;
  /** How many agents may run at once. */
  parallelAgents: number;
  /** Whether to dispatch while the machine reads `starved`. */
  machineOverride: boolean;
}

export interface AutoDispatchPlan {
  /** The plan slug, as `plot-dispatch.sh` resolves it — see {@link planSlug}. */
  slug: string;
  /**
   * The `--max` for THIS invocation: at most this many branches start. Always
   * ≥ 1 (a plan with a zero budget is not named at all) and never more than the
   * plan has startable branches, so the script's own fan-out cannot exceed the
   * board's remaining budget even if the plan gained branches since the pulse.
   */
  max: number;
}

/**
 * The plan slug `plot-dispatch.sh` will use to find the plan file — the basename
 * with its `YYYY-MM-DD-` prefix and `.md` suffix stripped, the exact spelling
 * the `/api/dispatch` route already sends and `deriveSlices` writes into a row's
 * `plan`.
 */
export const planSlug = (file: string): string => {
  return file.replace(/^.*\//, '').replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.md$/, '');
};

/**
 * The states that OCCUPY A SLOT are exactly the LIVE ones — {@link LIVE_STATES},
 * imported from the contract rather than restated here.
 *
 * The cap is measured against the same set the board's WORKING section renders,
 * so the dispatcher and the board cannot drift on what a worker is. Starting
 * another agent against the cap while one merely `waits` would let the fleet
 * exceed the stepper the moment a worker paused, which is why `waiting` counts;
 * `finished`, `stalled` and `unknown` do not.
 *
 * @see LIVE_STATES for why the definition lives in `schema.ts` and not here.
 */

/**
 * How many registry entries occupy a concurrency slot right now.
 *
 * Read from the registry the scan just refreshed, so it is this pulse's liveness
 * and not a stale one. It is HALF of the budget denominator; the other half is
 * the in-flight set of branches dispatched but not yet visible here — see
 * {@link planAutoDispatch}.
 *
 * A live agent ALWAYS occupies a slot, even if its branch has already merged.
 * The pulse argument is kept for API compatibility but no longer affects the
 * count — every live agent consumes a machine (CPU, memory, worktree) regardless
 * of what its branch did.
 *
 * Measured 2026-08-25: eleven workers whose branches had merged sat at zero CPU
 * for up to ten hours, none counted against the cap (bug/a-landed-branch-still-
 * holds-a-slot). The "liveness takes two facts" rule inverted the defect: it
 * excluded landed agents and let the fleet grow unbounded.
 *
 * This is the simpler rule: a live agent counts. The loop's timeout
 * (bug/the-loop-bounds-its-child) is what makes hung agents exit; excluding them
 * from the count only hid them from the cap while they held their machines.
 */
export const liveAgentCount = (agents: AutoDispatchAgent[], _pulse?: FleetReading): number => {
  return agents.filter((a) => LIVE.has(a.state)).length;
};

/**
 * The branches that occupy concurrency slots right now — the names behind
 * {@link liveAgentCount}'s number.
 *
 * Returned when auto-dispatch refuses at the cap so the refusal names what
 * holds the slots, not just how many are held. A count says "you're at the
 * cap"; the branches say "these agents are the cap".
 *
 * MUST stay consistent with {@link liveAgentCount} — the two must not diverge.
 * The refusal message explains the number. See bug/a-landed-branch-still-holds-
 * a-slot plan requirement #10.
 */
export const liveAgentBranches = (agents: AutoDispatchAgent[], _pulse?: FleetReading): string[] => {
  return agents
    .filter((a) => LIVE.has(a.state))
    .map((a) => a.branch)
    .filter((b): b is string => Boolean(b));
};

/**
 * The branches this pulse reports as landed — the source for `isFree`'s
 * `sliceHasMerged` argument.
 *
 * READ FROM THE PULSE, NEVER ASKED OF THE HOST. The scan already pays the host
 * round trip once and publishes `state: 'merged'` per branch; asking again per
 * agent would spend a request per pulse per agent to re-learn a fact already in
 * hand. `isFree` takes the answer as an argument precisely so the caller can
 * source it from whatever it already knows.
 *
 * A branch the pulse does not mention is absent from the set, so `isFree` sees
 * `false` for it — an agent on a branch nothing reports as merged is treated as
 * still holding it. Silence is never taken as landed.
 */
export const mergedBranches = (pulse: FleetReading): Set<string> => {
  const merged = new Set<string>();
  for (const plan of pulse.plans) {
    for (const wave of plan.slices) {
      for (const b of wave.branches) {
        if (b.state === 'merged') merged.add(b.branch);
      }
    }
  }
  return merged;
};

/**
 * How many live agents could take a slice right now — {@link isFree} counted
 * over the registry, with `sliceHasMerged` sourced from the pulse.
 *
 * THE SECOND QUESTION, NOT A REPLACEMENT FOR THE FIRST. {@link liveAgentCount}
 * answers *does this agent consume a machine?* and protects the cap;  this
 * answers *can this agent take a slice?* and protects against waiting for a slot
 * that is already free. A landed-branch agent is **occupied and free at once**,
 * so both answers are true of it and neither is redundant.
 *
 * Merging the two reintroduces a measured defect. Measured 2026-08-25: eleven
 * workers whose branches had merged sat at zero CPU for up to ten hours, none
 * counted against the cap (bug/a-landed-branch-still-holds-a-slot) — the
 * "liveness takes two facts" rule excluded landed agents and let the fleet grow
 * unbounded. This function adds a READER and changes no arithmetic.
 *
 * `waiting` is not free: it is live and blocked on a person, so it holds a slot
 * and can take nothing. That rule lives in `isFree` and is not restated here.
 */
export const freeAgentCount = (agents: AutoDispatchAgent[], pulse: FleetReading): number => {
  return freeAgents(agents, pulse).length;
};

/**
 * The branches behind {@link freeAgentCount}'s number — what a dispatch names
 * when it proceeds against a free agent rather than an empty slot.
 *
 * MUST stay consistent with {@link freeAgentCount}, for the same reason
 * {@link liveAgentBranches} must stay consistent with {@link liveAgentCount}:
 * the count is the decision and the names are the explanation, so a divergence
 * makes the message describe a different fleet than the one that was counted.
 *
 * An agent between slices holds no branch, so it contributes `(between slices)`
 * rather than an empty string — the reason a slot is reusable is worth reading.
 */
export const freeAgentLabels = (agents: AutoDispatchAgent[], pulse: FleetReading): string[] => {
  return freeAgents(agents, pulse).map((a) => a.branch || '(between slices)');
};

/**
 * The live agents that can take a slice — the one place `isFree` is asked, so
 * the count and the names cannot answer differently.
 *
 * UNDECLARED ENTRIES ARE EXCLUDED FIRST, and that is a second question from
 * `isFree`'s. `#1101`: a synthesized entry's `branch` is `''` (the desk's
 * checkout moved to `checkout` instead), and `isFree` reads exactly that
 * shape as *running with no branch and available* — so without this filter a
 * desk no manifest names turns FREE and a dispatch proceeds against an agent
 * the registry cannot even name. `identityWasDeclared` is the one property
 * that distinguishes the two, and it is read here rather than inside
 * `isAgentFree`: that rule's inputs (`state`, `branch`) are right for every
 * manifest-backed agent, and widening them to carry identity too would make
 * a question about WHO answers a question about WHETHER.
 */
const freeAgents = (agents: AutoDispatchAgent[], pulse: FleetReading): AutoDispatchAgent[] => {
  const merged = mergedBranches(pulse);
  // `isFree` reads `state` and `branch` only, and an `AutoDispatchAgent` carries both
  // with the same meanings — so the registry entry answers the domain's
  // question directly, with no cast between two state vocabularies that are
  // not in fact the same set.
  return agents
    .filter((a) => identityWasDeclared(a))
    .filter((a) => isFree(a, merged.has(a.branch)));
};

/**
 * Whether a plan's phase admits it to dispatch. `approved` plans qualify; a
 * `design` plan qualifies too, and `sliceVerdict` then lets through only its
 * approved spike slice.
 */
export const dispatchPhase = (phase: string): boolean => phase === 'approved' || phase === 'design';

/**
 * A branch the pulse shows as still startable — open or wip, not yet claimed,
 * merged or deferred. The claim ref is the one mechanism that makes a taken
 * branch safe, and the pulse reflects it as `state: 'claimed'`; a startable
 * branch is one no ref has taken and no merge has closed.
 *
 * STATE-ONLY, and it stays that way. `wip` means *there is work here*, and
 * accepting it is deliberate — a slice someone began and abandoned should be
 * resumable. This is the ROW predicate's original purpose and the client's
 * `isStartable(row)` keeps the same shape; auto-dispatch layers a second
 * question on top of it in {@link dispatchable}, never inside here.
 */
const isStartable = (state: string): boolean => {
  return state === 'open' || state === 'wip';
};

/**
 * Whether the branch's own ref already blocks a claim `plot-dispatch.sh` would
 * try to push — the difference between *is there work here?* and *would spawning
 * a dispatch change anything?*.
 *
 * `plot-dispatch.sh` claims by pushing an empty commit and REFUSES a
 * non-fast-forward against a ref that is already there — Plot's whole locking
 * mechanism. So auto-dispatch spending budget on a branch whose ref exists buys
 * a dispatch the script immediately discards, every pulse, forever.
 *
 * THE FIX FOR `a-claimed-branch-is-not-startable`. Before this slice, the check
 * was `state === 'wip'`, which ASSUMES a ref because `wip` is derived by walking
 * `origin/<branch>`. But a branch can be `open` (no work commits) AND have a
 * claim ref — three of four branches measured in the plan had that exact shape.
 * A dispatch against `open` with a ref is refused identically.
 *
 * Now the check reads `ref_held` directly: the fact the scan publishes, derived
 * from the same refs `plot-dispatch.sh` checks. The two answers are now the same
 * question asked of the same source.
 *
 * DEFENSIVE: `state === 'wip'` remains as a fallback. A pulse from a scan
 * predating `ref_held` reports false for every branch (the schema default), so
 * the old `wip` logic keeps working until the scan is updated. The fallback is
 * one-directional: it can only ADD refusals, never remove one `ref_held` would
 * have made.
 */
const refBlocksClaim = (branch: Branch): boolean => {
  // Primary: ref_held is the direct answer from the scan.
  // Fallback: state === 'wip' implies a ref (derived from walking it).
  return branch.ref_held || branch.state === 'wip';
};

/**
 * Would a dispatch of this branch this pulse actually claim it? Startable AND
 * not already blocked by its own ref. This, not {@link isStartable}, is the
 * question auto-dispatch spends budget against — see {@link refBlocksClaim}.
 */
const dispatchable = (branch: Branch): boolean => {
  // A branch its plan places in another repository is never started here, in
  // whatever state that repository's host leaves it.
  return isStartable(branch.state) && !refBlocksClaim(branch) && branch.foreign_repo === undefined;
};

export interface PlanAutoDispatchInput {
  controls: AutoDispatchControls;
  pulse: FleetReading;
  /**
   * This pulse's machine reading, for the OTHER question a dispatch asks: not
   * *is an agent free* but *has the machine room*. See {@link machineDefers}.
   *
   * A READING, not a port — the caller measures and passes the value, so this
   * function stays pure and synchronous. Absent means the question was not
   * asked, which dispatches: silence is never a refusal.
   */
  machine?: MachineEntity;
  /** Live registry entries this pulse — see {@link liveAgentCount}. */
  liveCount: number;
  /**
   * The registry this pulse, for the SECOND question a dispatch asks: not *how
   * many slots are taken* but *can any agent take a slice?* — see
   * {@link freeAgentCount}.
   *
   * Optional, and absent means no free agent rather than an error: a caller
   * that does not pass it gets exactly the cap-only behaviour that predates
   * this field. `liveCount` stays a separate input and is NOT re-derived from
   * this list — the two counts answer different questions and the caller has
   * already computed the first.
   */
  agents?: AutoDispatchAgent[];
  /**
   * Branches this board has dispatched whose claim/manifest the pulse cannot yet
   * confirm. `plot-dispatch.sh` is spawned detached, so a branch dispatched last
   * pulse may show neither a manifest nor a claim ref on the next one; counting
   * only the registry would dispatch it a second time and reach 2N. These count
   * against the budget AND are removed from the startable set, so an in-flight
   * branch is neither re-dispatched nor double-charged.
   *
   * THIS BOARD'S MARKS AND EVERY OTHER BOARD'S, already merged by the caller —
   * see {@link sharedInFlight} for the reading that carries the others and why
   * they are merged before this function sees them.
   */
  inFlight: Set<string>;
  /**
   * Whether the SHARED in-flight record could be read this pulse. `false` means
   * a file exists on disk and this board could not read it.
   *
   * A READING, not a port: the caller reads `.plot/state/auto-in-flight.json`
   * and hands the answer in as a value, so this function stays pure. The
   * branches themselves arrive merged into {@link inFlight}, because a mark is a
   * mark whoever wrote it — what this flag carries is the one fact the merged
   * set cannot express, namely that the merge is INCOMPLETE.
   *
   * ABSENT DISPATCHES, the convention `machine` and `agents` already keep:
   * `undefined` means the question was not asked, which is a caller that predates
   * the shared record and gets exactly its old single-board behaviour.
   *
   * FALSE STARTS NOTHING. The tempting fallback is *count what I can see*, and
   * it reproduces the bug exactly — a board that cannot read the shared record
   * concludes it is alone and spends the whole budget. Same call
   * `plot-pr-merged.sh` makes: an unreachable host answers *not merged*, so
   * silence is never permission. See {@link sharedInFlightBlocks}.
   */
  sharedInFlight?: boolean;
  /**
   * Branches whose brief does not exist on `origin/main`. A slice with no brief
   * is not started — see `a-worker-starts-with-its-brief.md`.
   *
   * INJECTED, not computed here, so `planAutoDispatch` stays pure. The caller
   * reads git once per pulse and passes the set; this function treats it as any
   * other exclusion filter.
   */
  missingBriefs: Set<string>;
}

/**
 * Decide which plans to fan out this pulse, and with what per-plan `--max`.
 *
 * PURE — no spawn, no disk, no clock. Every output is a function of its inputs,
 * which is what lets the cross-pulse cap be asserted over repeated calls in a
 * unit test rather than through a live fleet.
 *
 * A dispatch asks TWO questions, and a refusal names which one failed: *is
 * there a slot?* (`parallelAgents` against the live count) and *is there a free
 * agent?* ({@link freeAgentCount}). A spent budget falls through to the second,
 * because an agent between slices or holding a landed branch can take work now
 * on a slot already paid for. The cap is never raised by it — see the fall-
 * through comment in the body.
 *
 * The budget is `parallelAgents − (liveCount + inFlight.size)`, clamped at zero.
 * It is spent across approved plans' eligible slices in document order, each plan
 * taking `min(remaining budget, its startable branches not already in flight)`,
 * and a plan that would take zero is not named at all. The SUM of every returned
 * `max` never exceeds the budget — that sum, held below the cap across every
 * pulse, is the property the whole slice exists to guarantee.
 */
/**
 * Whether the machine is clear enough that a dispatch costs nothing to explain.
 *
 * THE OTHER MACHINE QUESTION, and it is not the gate. {@link hasRoomToDispatch}
 * is true only on `clear`, so a `tight` machine answers false here and
 * dispatches anyway — `tight` is fit to work on, and only `starved` defers.
 * The two are kept apart for the same reason `liveAgentCount` and `isFree` are:
 * *is the machine clear?* and *should a dispatch wait?* are different
 * questions, and collapsing them would stop the fleet on every `tight` reading.
 *
 * Used to say so in the log: a dispatch proceeding on a non-clear machine is
 * worth one sentence, because it is the reading an operator wants when the
 * fleet feels slow and nothing is refusing.
 *
 * @returns true when the reading exists and is `clear`.
 */
export const machineIsClear = (machine: MachineEntity | undefined): boolean => {
  return machine !== undefined && hasRoomToDispatch(machine);
};

/**
 * Whether this pulse's machine reading defers a dispatch, and what it measured.
 *
 * THE OVERRIDE LIVES HERE, because §10 of `DESIGN-machine.md` makes this a
 * deferral and not a veto: *"the operator can always say now anyway — and that
 * is what keeps this a deferral rather than a veto."* `machineOverride` is that
 * sentence in code; when it is set the reading is still measured and still
 * logged, and it simply stops gating.
 *
 * ABSENT DISPATCHES. No reading means the question was not asked, which is the
 * `unmeasured` case by another route — and `unmeasured` dispatches, because a
 * reading nobody can date is not evidence of harm. Silence is never a refusal.
 *
 * Only `starved` defers. `tight` does not, which is why this asks
 * {@link dispatchDefers} rather than negating `hasRoomToDispatch` — that
 * function answers *is the machine clear?* and `tight` fails it while still
 * being fit to work on.
 *
 * @returns the deferral sentence when a dispatch should wait, else null.
 */
export const machineDefers = (
  machine: MachineEntity | undefined,
  controls: AutoDispatchControls,
): string | null => {
  if (!machine) return null;
  if (controls.machineOverride) return null;
  if (!dispatchDefers(machine)) return null;
  return deferralMessage(machine);
};

/**
 * Whether an unreadable shared in-flight record stops this pulse.
 *
 * THE FAILURE DIRECTION, and it is the opposite of every other reading here.
 * `machine` absent dispatches, `agents` absent dispatches, a malformed fleet
 * control falls back to a default — because in each case the unknown fact
 * cannot hide a worker. This one can. The shared record is the ONLY evidence
 * that another board has already spent a slot, so a board that cannot read it
 * and dispatches anyway is a board that concludes it is alone, which is exactly
 * the bug: two boards, each seeing nothing, each spending `parallelAgents`.
 *
 * So a file that exists and will not read is a REFUSAL. Same call
 * `plot-pr-merged.sh` makes on an unreachable host — it answers *not merged*,
 * because silence is never permission.
 *
 * ABSENT IS NOT FALSE. `undefined` means the caller never asked, which is a
 * caller predating the shared record; it gets its old behaviour rather than a
 * refusal it has no way to clear. A MISSING file is not this case either — the
 * reader answers it as an empty set, since no board having dispatched anything
 * is a complete answer rather than an unreadable one.
 *
 * @returns true when the pulse must start nothing.
 */
export const sharedInFlightBlocks = (sharedInFlight: boolean | undefined): boolean => {
  return sharedInFlight === false;
};

export const planAutoDispatch = (input: PlanAutoDispatchInput): AutoDispatchPlan[] => {
  const {
    controls,
    agents = [],
    pulse,
    liveCount,
    inFlight,
    missingBriefs,
    machine,
    sharedInFlight,
  } = input;
  if (!controls.autoDispatch) return [];

  // THE SHARED RECORD IS UNREADABLE, SO NOTHING STARTS. Checked before the
  // budget and before the machine, because it is the only refusal here whose
  // absence is not recoverable by the next pulse: a dispatch made blind to the
  // other boards' marks has already spent the slot by the time the file reads
  // again. See {@link sharedInFlightBlocks} for why this reading alone refuses
  // where every other absent reading dispatches.
  if (sharedInFlightBlocks(sharedInFlight)) return [];

  // THE MACHINE QUESTION, beside the budget and before it is spent. A dispatch
  // asks two things — *is an agent free* and *has the machine room* — and this
  // is the second. See {@link machineDefers} for why only `starved` defers and
  // why an absent reading does not.
  //
  // TODO(decision): does a starved reading also stop the free-agent
  // fall-through below? See the discussion in the PR.
  if (machineDefers(machine, controls)) return [];

  let budget = controls.parallelAgents - (liveCount + inFlight.size);

  // AT THE CAP IS NOT THE SAME ANSWER AS NO FREE AGENT, and this is where the
  // two part. The slot budget being spent says every machine is held; it does
  // NOT say every agent is busy. An agent between slices, or one whose branch
  // has landed, is running and can take the next unit of work right now — its
  // slot is already paid for.
  //
  // So a spent budget falls through to the free agents rather than refusing:
  // the fleet reuses a slot it already holds instead of waiting for one to be
  // released. `parallelAgents` is still the ceiling — a free agent is an
  // EXISTING slot, never an extra one — which is why the budget becomes the
  // free count and is not added to it. Adding them would raise the cap and
  // re-invert bug/a-landed-branch-still-holds-a-slot (2026-08-25).
  if (budget <= 0) {
    budget = freeAgentCount(agents, pulse);
    if (budget <= 0) return [];
  }

  // THE MACHINE BOUNDS THE PASS, the way the supervisor's own start already is.
  // `plot-registryd` decides once a minute and applies `ceilingFor(headroom)`;
  // this loop decided twelve times a minute and applied nothing, against the
  // same reading. One rule, two callers — not a second rule.
  //
  // AFTER BOTH ASSIGNMENTS, because there are two. The free-agent fall-through
  // above REPLACES the budget rather than adding to it, so a bound applied only
  // to the first is no bound at all on the path that reaches it — and that path
  // is taken exactly when the fleet is at its cap, which is when a tight machine
  // most needs bounding.
  //
  // `min` ONLY EVER LOWERS. The comment above forbids raising the budget, for
  // `bug/a-landed-branch-still-holds-a-slot` (2026-08-25); this cannot, whatever
  // the reading says. `clear` and `unmeasured` answer `Infinity`, so a healthy
  // or unsampled machine is bounded by exactly what bounded it before.
  //
  // NO STATE CROSSES A PASS. The ceiling is a pure function of this pulse's
  // reading, and the quantity it bounds is a DIFFERENCE that closes itself as
  // agents come up — not a level that could pin the fleet where it stands. A
  // ratchet holding a `tight` reading against the next pass was proposed and
  // rejected (`the-tight-band-remembers-what-it-started`): `clear` was observed
  // zero times in 102 readings, so its reset never fired.
  //
  // THE OVERRIDE IS NOT CONSULTED, and that is the one subtle call here. It
  // stands down THE DEFERRAL — `machineOverride` is *"dispatch
  // even while the machine reads `starved`"* — and a ceiling is not a deferral:
  // *now anyway* still starts work, at the rate the reading bears. Exempting it
  // would also exempt `tight`, which never deferred and so was never what the
  // operator overrode. This is the ONLY route by which `STARVED_CEILING` is
  // reachable from the board: a plain starved reading has already returned at
  // {@link machineDefers} above.
  if (machine) {
    budget = Math.min(budget, ceilingFor(machine.headroom));
  }

  const plans: AutoDispatchPlan[] = [];
  for (const plan of pulse.plans) {
    if (budget <= 0) break;
    // Only approved plans. The script gates on this too (it refuses a Draft),
    // but naming a Draft here would spend budget on a spawn the script rejects,
    // so the phase is read from the pulse first.
    if (!dispatchPhase(plan.phase)) continue;

    // Every startable branch across this plan's ELIGIBLE slices, minus the ones
    // already in flight or missing a brief. A blocked or complete slice
    // contributes nothing: the scan's verdict is the eligibility arithmetic,
    // not re-derived here.
    let startable = 0;
    for (const wave of plan.slices) {
      if (wave.verdict !== 'eligible') continue;
      for (const b of wave.branches) {
        // `dispatchable`, not `isStartable`: a branch whose ref already exists
        // is one a dispatch cannot claim, so naming its plan spends budget on a
        // spawn the script refuses — see {@link refBlocksClaim}.
        // A branch with no brief is excluded too — the worker would spend its
        // first hour re-deriving what the brief already says.
        if (
          dispatchable(b) &&
          !inFlight.has(b.branch) &&
          !missingBriefs.has(b.branch)
        ) {
          startable += 1;
        }
      }
    }
    if (startable === 0) continue;

    const max = Math.min(budget, startable);
    plans.push({ slug: planSlug(plan.file), max });
    budget -= max;
  }
  return plans;
};

/**
 * The branches an eligible slice of an approved plan currently offers to start —
 * the set that should enter `inFlight` when this pulse's plan is dispatched.
 *
 * Kept beside the planner because both read the same "startable, eligible,
 * approved, not-yet-in-flight" rule, and a second spelling of it is a second
 * place for the two to disagree about what a dispatch will claim. The spawn side
 * marks these in flight so the NEXT pulse counts them before the detached script
 * has pushed their refs.
 */
export const startableBranches = (
  pulse: FleetReading,
  slug: string,
  inFlight: Set<string>,
  missingBriefs: Set<string> = new Set(),
): string[] => {
  const out: string[] = [];
  for (const plan of pulse.plans) {
    if (!dispatchPhase(plan.phase)) continue;
    if (planSlug(plan.file) !== slug) continue;
    for (const wave of plan.slices) {
      if (wave.verdict !== 'eligible') continue;
      for (const b of wave.branches) {
        // The spawn side must mark exactly what a dispatch will claim, so this
        // uses the same `dispatchable` rule the planner counts by: a ref-held
        // branch is refused, so it is neither dispatched nor marked in flight.
        // A branch with no brief is excluded too.
        if (
          dispatchable(b) &&
          !inFlight.has(b.branch) &&
          !missingBriefs.has(b.branch)
        ) {
          out.push(b.branch);
        }
      }
    }
  }
  return out;
};

/** One branch a dispatch is held on. */
export interface HeldBranch {
  branch: string;
  state: 'waiting' | 'blocked';
  waits_on: string[];
}

/** What a pulse says about starting a plan: see {@link dispatchReading}. */
export type DispatchReading =
  | { kind: 'no-reading' }
  | { kind: 'branch'; branch: string }
  | { kind: 'held'; held: HeldBranch[] }
  | { kind: 'briefed'; branches: string[] }
  | { kind: 'no-branch' };

/**
 * What a pulse says about starting `slug`.
 *
 * `no-reading` is no pulse, a plan the pulse omits, or a phase dispatch rejects.
 * `branch` carries the first startable branch. `held` means no branch is
 * startable, at least one slice is `eligible`, and every eligible slice is held
 * by {@link sliceHold}; it carries each held branch. Anything else is
 * `no-branch`. Only `held` is positive evidence that a start cannot succeed.
 * A branch's `held` flag (a local worktree lock) is not read.
 *
 * Where the caller passes `missingBriefs`, `branch` carries the first
 * startable branch in that set, as {@link firstBrieflessBranch} orders it, and
 * a plan whose startable branches are all outside the set answers `briefed`
 * with those branches. Without the set, `branch` carries the first startable
 * branch.
 *
 * @param pulse - a fleet reading, or `null` where there is none.
 * @param slug - the plan slug.
 * @param missingBriefs - the branches read to have no brief; absent reads no brief.
 * @returns the reading.
 */
export const dispatchReading = (
  pulse: FleetReading | null,
  slug: string,
  missingBriefs?: ReadonlySet<string>,
): DispatchReading => {
  if (pulse === null) return { kind: 'no-reading' };
  const plan = pulse.plans.find((p) => dispatchPhase(p.phase) && planSlug(p.file) === slug);
  if (plan === undefined) return { kind: 'no-reading' };
  const startable = startableBranches(pulse, slug, new Set());
  if (missingBriefs !== undefined && startable.length > 0) {
    const briefless = firstBrieflessBranch(pulse, slug, new Set(startable.filter((b) => missingBriefs.has(b))));
    return briefless === undefined ? { kind: 'briefed', branches: startable } : { kind: 'branch', branch: briefless };
  }
  const first = startable[0];
  if (first !== undefined) return { kind: 'branch', branch: first };
  const held: HeldBranch[] = [];
  let eligible = 0;
  for (const slice of plan.slices) {
    if (slice.verdict !== 'eligible') continue;
    eligible += 1;
    const hold = sliceHold(
      slice.verdict,
      slice.branches.map((b) => ({
        branch: b.branch,
        state: b.state,
        startability: startabilityVerdict(b.state, plan.phase, slice.verdict, 'unknown'),
      })),
    );
    if (hold === null) return { kind: 'no-branch' };
    for (const b of slice.branches) {
      if (b.state === 'waiting' || b.state === 'blocked') {
        held.push({ branch: b.branch, state: b.state, waits_on: b.waits_on });
      }
    }
  }
  return eligible > 0 ? { kind: 'held', held } : { kind: 'no-branch' };
};

/** Why a dispatch that names its branch refuses it: see {@link dispatchReadingFor}. */
export type NamedBranchRefusal =
  | 'no-pulse-reading'
  | 'branch-not-in-plan'
  | 'branch-not-startable'
  | 'branch-foreign'
  | 'pulse-partial';

/**
 * What a pulse says about starting a plan, refusals of a named branch included.
 *
 * `pulse-partial` and the `branch-refused` reason of that name come only from
 * `dispatchReadingForPulses`: the live scan is unfinished and no pulse lists the plan.
 */
export type DispatchReadingFor =
  | DispatchReading
  | { kind: 'pulse-partial'; detail: string }
  | { kind: 'branch-refused'; reason: NamedBranchRefusal; branch: string; detail: string };

/** A list of names as prose: `a`, `a and b`, `a, b and c`. */
const joinNames = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? 'an unnamed prerequisite') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** A prerequisite's name, with the repository its plan places it in where that is not this one. */
const waitName = (b: Branch, name: string): string => {
  const repo = b.waits_foreign?.[name];
  return repo === undefined ? name : `${name} in ${repo}`;
};

/**
 * Why a branch of an eligible slice is not startable, or `null` where it is.
 * The caller refuses a foreign branch before it asks, so no case reads `foreign`.
 */
const branchHold = (b: Branch): string | null => {
  switch (b.state) {
    case 'waiting':
    case 'blocked':
      return `it is held on ${joinNames(b.waits_on.map((name) => waitName(b, name)))}`;
    case 'claimed':
    case 'merged':
    case 'deferred':
      return `it is ${b.state}`;
    case 'unknown':
      return 'the host could not say whether it merged';
    default:
      return refBlocksClaim(b) ? 'its claim ref already exists' : null;
  }
};

/**
 * What a pulse says about starting `slug`, optionally at one named branch.
 *
 * Without `branch` the answer is {@link dispatchReading}'s. With `branch` the
 * answer is `branch` carrying that name where the branch belongs to an eligible
 * slice of the plan and no hold applies (exactly where {@link startableBranches}
 * offers it, since `branchHold` covers every state it excludes). Otherwise it is
 * `branch-refused`: `no-pulse-reading` where the pulse holds no dispatchable
 * reading of the plan, `branch-not-in-plan` where no slice of the plan names the
 * branch, `branch-foreign` where the plan places the branch in another
 * repository, whatever its slice's verdict, with that repository in `detail`,
 * and `branch-not-startable` with the reason (the slice's verdict, the
 * prerequisites it is held on, or its state) in `detail`.
 *
 * @param pulse - a fleet reading, or `null` where there is none.
 * @param slug - the plan slug.
 * @param branch - the branch the caller names, or `undefined`.
 * @param missingBriefs - the branches read to have no brief, passed to {@link dispatchReading} where no branch is named.
 * @returns the reading.
 */
export const dispatchReadingFor = (
  pulse: FleetReading | null,
  slug: string,
  branch?: string,
  missingBriefs?: ReadonlySet<string>,
): DispatchReadingFor => {
  if (branch === undefined) return dispatchReading(pulse, slug, missingBriefs);
  const refuse = (reason: NamedBranchRefusal, detail: string): DispatchReadingFor => ({ kind: 'branch-refused', reason, branch, detail });
  const plan = pulse?.plans.find((p) => dispatchPhase(p.phase) && planSlug(p.file) === slug);
  if (pulse === null || plan === undefined) return refuse('no-pulse-reading', `the pulse holds no dispatchable reading of plan ${slug}`);
  const slice = plan.slices.find((s) => s.branches.some((b) => b.branch === branch));
  const found = slice?.branches.find((b) => b.branch === branch);
  if (slice === undefined || found === undefined) return refuse('branch-not-in-plan', `${branch} is not a branch of plan ${slug}`);
  // A FOREIGN BRANCH IS REFUSED IN EVERY STATE: its own host may read it
  // `merged` or `unknown`, and neither makes it work for this repository.
  const foreign = branchForeignReason(found);
  if (foreign !== null) return refuse('branch-foreign', `${branch} is ${foreign}`);
  const why = slice.verdict === 'eligible' ? branchHold(found) : `its slice "${slice.name}" is ${slice.verdict}`;
  if (why !== null) return refuse('branch-not-startable', `${branch} is not startable: ${why}`);
  return { kind: 'branch', branch };
};

/**
 * The branches auto-dispatch DECLINED to start because their own ref already
 * blocks a claim — `ref_held` is true. See {@link refBlocksClaim}.
 *
 * Named across every approved plan's eligible slices so the refusal can be
 * reported once per pulse: a budget that buys nothing is the failure this slice
 * removes, and a budget WITHHELD for a stated reason is a decision the operator
 * can act on. Skips branches already in flight — those are this board's own
 * dispatches, not a claim it is declining. Skips a branch whose PR is open
 * too: the conflict fixer, not dispatch, acts on it.
 *
 * @param pulse - the fleet reading.
 * @param inFlight - the branches this fleet already dispatched.
 * @param openPr - the head branches of the PRs the PR index holds as open; a
 *   branch absent from it stays in the answer.
 * @returns the skipped branches, in pulse order.
 */
export const skippedClaimedBranches = (pulse: FleetReading, inFlight: Set<string>, openPr: ReadonlySet<string> = new Set()): string[] => {
  const out: string[] = [];
  for (const plan of pulse.plans) {
    if (!dispatchPhase(plan.phase)) continue;
    for (const wave of plan.slices) {
      if (wave.verdict !== 'eligible') continue;
      for (const b of wave.branches) {
        if (refBlocksClaim(b) && !inFlight.has(b.branch) && !openPr.has(b.branch)) out.push(b.branch);
      }
    }
  }
  return out;
};

/**
 * The first branch of one plan that has no brief on `origin/main`.
 *
 * WHICH BRANCH THE PROMPT NAMES. A brief is per BRANCH — `briefPath` derives it
 * from the branch's last segment — while the ask is per PLAN, because that is
 * the unit `skippedPlans` reports and the unit `/plot-implement` takes. So one
 * branch has to be named, and the first briefless one in the pulse's own order
 * is the one `/plot-implement` would reach first anyway.
 *
 * PURE, and it reads the pulse in the SAME ORDER as {@link skippedPlans} and
 * {@link planAutoDispatch} — plan, then slice, then branch, eligible slices
 * only. A different order would name a branch the skip was not about.
 *
 * A plan reported `no-brief` always has one. The `undefined` return is for a
 * caller that hands in a reason and a pulse that disagree, which is a bug rather
 * than a state — the caller skips the ask rather than guessing a branch.
 *
 * @param pulse This pulse's fleet reading.
 * @param slug The plan slug, as {@link planSlug} spells it.
 * @param missingBriefs Branches with no brief on `origin/main`.
 * @returns The branch to name in the prompt, or `undefined`.
 */
export const firstBrieflessBranch = (
  pulse: FleetReading,
  slug: string,
  missingBriefs: Set<string>,
): string | undefined => {
  for (const plan of pulse.plans) {
    if (!dispatchPhase(plan.phase)) continue;
    if (planSlug(plan.file) !== slug) continue;
    for (const wave of plan.slices) {
      if (wave.verdict !== 'eligible') continue;
      for (const b of wave.branches) {
        if (missingBriefs.has(b.branch)) return b.branch;
      }
    }
  }
  return undefined;
};

/**
 * Why auto-dispatch dropped a plan from this pulse's candidates.
 *
 * A NAME A READER CAN ACT ON, following `idea.ts`'s `no-idea-command` and
 * `plot-dispatch.sh:419`'s `no-brief-command`: an absent capability is a named
 * refusal, never an error.
 *
 * - `no-brief` — every branch it could have started is missing a brief on
 *   `origin/main`. The operator runs `/plot-implement`, or the `Brief command`
 *   writes one.
 * - `ref-held` — every branch's own ref already blocks the claim
 *   `plot-dispatch.sh` would push. Nothing to do until those refs are reaped.
 * - `refused` — a branch's desk reset at take-up was refused, and the
 *   `refused-slice` hold keeps it from the queue. fleetd retries a desk-reset
 *   refusal once; after that a person runs
 *   `plot-dispatch-command.mjs <slug> --branch <branch>`.
 * - `in-flight` — this board already dispatched them and the pulse cannot yet
 *   confirm it. The next pulse resolves it; no action.
 * - `no-eligible-wave` — the plan has no eligible slice at all. Its slices are
 *   complete, blocked, or its branches are merged, claimed or deferred.
 * - `budget-spent` is NOT a plan reason and is not listed here: the cap refusal
 *   already has its own sentence, and a plan the budget never reached was not
 *   skipped for anything about the plan.
 */
export type PlanSkipReason = 'no-brief' | 'refused' | 'ref-held' | 'in-flight' | 'no-eligible-wave';

/** One plan auto-dispatch did NOT name this pulse, and the reason it did not. */
export interface SkippedPlan {
  /** The plan slug, the same spelling {@link planSlug} gives the dispatcher. */
  slug: string;
  /** Why the plan was dropped — see {@link PlanSkipReason}. */
  reason: PlanSkipReason;
}

/**
 * The approved plans whose startable count fell to zero, and why — the PLAN-level
 * decision `planAutoDispatch` makes at `if (startable === 0) continue;` and has
 * until now made in silence.
 *
 * NOT a fourth spelling of *this branch has no brief*. `BriefStateSchema` and the
 * `needs-brief` verdict already carry per-branch brief presence to the row, and
 * the pulse log at {@link maybeAutoDispatch} already names the branches. What
 * nothing recorded is that a whole PLAN left the candidate list for that reason,
 * so this names the plan and stops there.
 *
 * PURE, and deliberately a second pass over the same pulse rather than an output
 * of {@link planAutoDispatch}: the planner's contract is the dispatch decision,
 * and threading a diagnostic through it would make every caller carry a value
 * only the logger reads. The two read the same filters — a divergence would make
 * the board explain a plan it dispatched — which is why `dispatchable`,
 * `inFlight` and `missingBriefs` are asked here in the identical order.
 *
 * A plan the budget never reached is absent from the result. The budget is not a
 * property of the plan, and the cap refusal is already its own sentence; naming
 * plans the budget stopped short of would print a reason that is not about them.
 *
 * @param pulse This pulse's fleet reading.
 * @param inFlight Branches dispatched but not yet confirmed — see {@link planAutoDispatch}.
 * @param missingBriefs Branches with no brief on `origin/main`.
 * @param refused Branches the `refused-slice` record holds. Such a branch counts
 *   under `refused` before `in-flight`, because fleetd's own dispatch keeps its
 *   in-flight mark renewed while the hold stays.
 * @returns One entry per approved plan that offered nothing startable, in the
 *   pulse's own plan order.
 */
export const skippedPlans = (
  pulse: FleetReading,
  inFlight: Set<string>,
  missingBriefs: Set<string>,
  refused: ReadonlySet<string> = new Set(),
): SkippedPlan[] => {
  const out: SkippedPlan[] = [];
  for (const plan of pulse.plans) {
    if (!dispatchPhase(plan.phase)) continue;
    // A Design plan is reported only once a slice is eligible: with no approved
    // spike it is not a dispatch candidate gone stale.
    if (plan.phase === 'design' && !plan.slices.some((w) => w.verdict === 'eligible')) continue;

    let startable = 0;
    let noBrief = 0;
    let held = 0;
    let flying = 0;
    let refusedCount = 0;
    let eligibleBranches = 0;
    // Merged, claimed or deferred: counted so the totals still add up, and
    // never a reason on its own — a plan whose eligible slice holds only these
    // falls through to `no-eligible-wave`, which is what the final `else` says.
    let unstartable = 0;
    for (const wave of plan.slices) {
      if (wave.verdict !== 'eligible') continue;
      for (const b of wave.branches) {
        eligibleBranches += 1;
        // THE PLANNER'S ORDER, and it is what makes the reason single-valued.
        // A branch can be both ref-held and brief-less; the planner's `&&`
        // chain refuses it at the first failing clause, so the reason reported
        // is the one that actually stopped it.
        // `held` MEANS A REF A REAPER COULD RELEASE, not "not startable".
        // `dispatchable` is `isStartable(state) && !refBlocksClaim(b)`, so a
        // merged or deferred branch fails it on STATE and counting that as
        // `held` sends an operator to reap work that is already finished.
        // Measured 2026-09-02: a slice of one merged and one deferred branch
        // reported `ref-held`, and the reason this function exists is to name
        // somebody's next move.
        if (!isStartable(b.state)) unstartable += 1;
        else if (refBlocksClaim(b)) held += 1;
        else if (refused.has(b.branch)) refusedCount += 1;
        else if (inFlight.has(b.branch)) flying += 1;
        else if (missingBriefs.has(b.branch)) noBrief += 1;
        else startable += 1;
      }
    }
    // Not skipped. The planner will name it, budget permitting.
    if (startable > 0) continue;

    // THE REASON IS THE ONE THAT ACCOUNTS FOR THE MOST BRANCHES, and ties break
    // toward the actionable one. `no-brief` is a person's next move, `ref-held`
    // is a reaper's, and `in-flight` asks for nothing — so a plan whose branches
    // split evenly reports the reason somebody can act on.
    let reason: PlanSkipReason;
    if (eligibleBranches === 0) reason = 'no-eligible-wave';
    else if (noBrief >= refusedCount && noBrief >= held && noBrief >= flying && noBrief > 0) reason = 'no-brief';
    else if (refusedCount >= held && refusedCount >= flying && refusedCount > 0) reason = 'refused';
    else if (held >= flying && held > 0) reason = 'ref-held';
    else if (flying > 0) reason = 'in-flight';
    // Every eligible branch is merged, claimed or deferred — the slice has work
    // but none of it startable, which is the same answer as no eligible slice
    // from a dispatch's point of view.
    else reason = 'no-eligible-wave';

    out.push({ slug: planSlug(plan.file), reason });
  }
  return out;
};

/**
 * All branches that auto-dispatch would consider starting this pulse — the
 * candidates whose briefs must exist before a dispatch is allowed.
 *
 * Returns every dispatchable branch across approved plans' eligible slices, minus
 * those already in flight. The result is the set `findMissingBriefs` checks.
 */
export const dispatchCandidates = (pulse: FleetReading, inFlight: Set<string>): string[] => {
  const out: string[] = [];
  for (const plan of pulse.plans) {
    if (!dispatchPhase(plan.phase)) continue;
    for (const wave of plan.slices) {
      if (wave.verdict !== 'eligible') continue;
      for (const b of wave.branches) {
        if (dispatchable(b) && !inFlight.has(b.branch)) out.push(b.branch);
      }
    }
  }
  return out;
};

/**
 * The branches whose in-flight mark can be RETIRED: the pulse now confirms them
 * one way or another. A branch stays in flight only while the board cannot see
 * what its dispatch did; once the pulse reports it merged, gone from every plan,
 * or held by a live registry entry, the mark has served its purpose and keeping
 * it would over-charge the budget forever.
 *
 * THE CLAIMED-REF PATH CANNOT FIRE, and saying so is the repair. This docstring
 * and the comment in the body both used to name *claimed* as a retirement path,
 * and `runAutoDispatch`'s said a dispatch *"pushes a claim"*. Measured
 * 2026-09-11: `grep -n 'git push' skills/plot/scripts/plot-dispatch.sh` returns
 * one line and it is a COMMENT about `plot-push-main.sh`. Dispatch stopped
 * pushing a claim when it became a hand-over to the registry, so a mark waiting
 * for a claim ref waits for something nothing writes. What actually retires a
 * mark today is a live registry entry, or the branch leaving the startable set.
 *
 * WHICH IS WHY THE SHARED MARKS EXPIRE. With one of four paths dead, a mark
 * whose board died before its registry entry appeared would be held by nothing
 * and retired by nothing. The TTL in `in-flight-store.ts` is not new machinery
 * bolted on; it restores a retirement path this set had already lost.
 *
 * Returns the pruned set rather than mutating in place, so the caller decides
 * when to install it — the same one-directional discipline the rest of the cache
 * keeps.
 */
export const pruneInFlight = (
  inFlight: Set<string>,
  pulse: FleetReading,
  agents: AutoDispatchAgent[],
): Set<string> => {
  if (inFlight.size === 0) return inFlight;
  // A branch the pulse still shows as startable in an eligible slice, and which
  // no live registry entry holds, is one whose dispatch has not landed yet — it
  // stays in flight. Everything else is confirmed and drops.
  const stillPending = new Set<string>();
  const liveBranches = new Set(
    agents.filter((a) => LIVE.has(a.state) && a.branch).map((a) => a.branch),
  );
  for (const branch of inFlight) {
    if (liveBranches.has(branch)) continue; // the registry caught up — confirmed
    let stillStartable = false;
    for (const plan of pulse.plans) {
      for (const wave of plan.slices) {
        for (const b of wave.branches) {
          // Still startable in the pulse: nothing the scan can see has yet
          // taken this branch, so the dispatch has not landed and the mark
          // still stands. NOT "the claim ref has not appeared" — dispatch
          // pushes no claim ref (measured 2026-09-11); what has not appeared is
          // the registry entry, which the `liveBranches` check above answers.
          if (b.branch === branch && isStartable(b.state)) stillStartable = true;
        }
      }
    }
    if (stillStartable) stillPending.add(branch);
  }
  return stillPending;
};
