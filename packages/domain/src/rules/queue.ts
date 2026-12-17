import { type AgentReading, isAgentFree } from './free.ts';
import { sliceVerdicts, type PrereqAnswer } from './eligible.ts';
import type { LandedAnswer } from './landed.ts';
import { unnamedBranches } from './slice-name.ts';
import { sliceReadingsOf } from './slice-readings.ts';
import type { SliceRefusal } from '../ports/refused-slices.ts';
import type { PlanRecord, PlanRecordSlice } from '../ports/plan-store.ts';
import { planIdOf } from '../entities/plan.ts';
import type { NextDeadline } from './next-deadline.ts';
import { sliceForeignRepo } from './slice-foreign-repo.ts';

/**
 * One slice waiting to be handed to an agent.
 *
 * **DERIVED, NEVER STORED.** An eligible slice with a brief and no claim *is*
 * queued — there is no queue file, no ordering record and nothing to reconcile
 * after a restart. `the-registry-supervises-its-agents` specifies the daemon
 * *"stateless across restarts by construction"*, and a stored queue is the one
 * thing that would break it: a daemon SIGKILLed mid-tick would come back
 * holding assignments nobody can verify against the estate.
 *
 * So every field here is a reading the fleet scan and the brief gate already
 * take. Nothing in this file asks a question that was not already being asked.
 */
export interface QueuedSlice {
  /** The branch, as the plan names it. */
  branch: string;
  /** The plan slug the slice belongs to, for the agent's own scope. */
  slug: string;
  /**
   * The branch the desk is cut from and the slice PR targets, without
   * `origin/`; `''` for the default branch. It is the plan's declared `Base:`
   * where the plan has one, else the plan's home (`rules/slice-base.ts`).
   */
  base: string;
  /**
   * The branch the plan file and the slice's brief are read on, without
   * `origin/`; `''` for the default branch. Absent where the reader read only
   * the base, which then is also the home.
   */
  home?: string;
  /**
   * Whether a usable brief exists on the ref the agent will read.
   *
   * **A READING, NOT A PATH.** `plot-dispatch.sh`'s `brief_present` asks
   * `git cat-file -s origin/<main>:.plot/briefs/<suffix>.md` and answers
   * readable-and-non-empty; the caller hands that answer through. A rule that
   * took the path would have to decide what *present* means a second time, and
   * the two spellings would drift in the direction that starts an agent with
   * nothing to read.
   */
  briefPresent: boolean;
  /**
   * The `<ref>:<path>` the brief was read at, where the reader names it;
   * absent otherwise. The `no-brief` hold prints it.
   */
  briefAt?: string;
  /**
   * Whether the slice may be started at all — the fleet scan's `isClaimable`.
   *
   * Taken as a value for the reason every other reading here is: the verdict
   * needs the plan's phase, the slice's ordering and the host's answer about a
   * `waits:` prerequisite, and none of those is this rule's to fetch.
   */
  claimable: boolean;
  /**
   * Whether the plan names this branch under no slice heading.
   *
   * **A PROPERTY OF THE PLAN RECORD, SO IT COSTS NO READING.** The caller
   * already holds the plan it derived this slice from, and `unnamedBranches`
   * answers from the slices alone — no host call, no ref and no file.
   *
   * The heading is the slice's name on the board and its PR title, so an agent
   * handed such a slice meets the refusal at `openSlicePr` and writes the
   * heading on its own branch. Held here instead, the repair stays on the
   * default branch where every reader of the plan can see it.
   */
  unnamed: boolean;
  /**
   * Whether the host says this branch's work already landed.
   *
   * **A SECOND QUESTION, NOT A SECOND OPINION ON {@link QueuedSlice.claimable}.**
   * The caller's other reading — a remote ref — answers *has somebody started
   * this*, and merging DELETES that ref, so the event that finishes a slice is
   * the same event that returns it to the queue looking untouched. Measured
   * 2026-09-05: of the first three hand-overs this fleet ever decided, two were
   * branches whose PRs had merged an hour earlier.
   *
   * **THE ANSWER IS THE HOST'S `mergedAt`** — {@link landed} over the readings
   * `plot-pr-merged.sh` takes — never a PR's `state` and never ancestry. A
   * merged PR reports `CLOSED`, and squash-merge leaves a branch ahead of the
   * default branch forever.
   *
   * `unknown` is a host that could not be asked, and it HOLDS the slice. That
   * inverts the reaper's direction on purpose: there, *not merged* keeps what
   * was about to be deleted, and here the same word means *offer this to an
   * agent*, so an unreachable host would return every finished branch to the
   * queue at once.
   */
  landed: LandedAnswer;
  /**
   * Whether the branch name holds as `branch-name-reused`: a slice of another
   * plan names the same branch and a merged PR exists on it
   * (`reusedSliceBranches`). The merge may be the other plan's, so it neither
   * finishes this slice nor offers it to an agent. Absent or false holds
   * nothing.
   */
  nameReused?: boolean;
  /**
   * Whether an earlier slice of this plan holds a branch whose landing the host
   * could not answer this pass.
   *
   * **IT SEPARATES TWO ESTATES THAT SHARE ONE WORD.** `claimable: false`
   * answers *the plan's ordering blocks this*, which is true both of a plan
   * whose earlier slice is genuinely unfinished and of a plan whose earlier
   * slice nobody could ask about. The first is a queue waiting its turn; the
   * second is a host outage, and a reader told `not-claimable` reads the plan
   * when the fault is the host.
   *
   * {@link behindUnknownLanding} answers it per plan; the caller sets it.
   */
  priorUnknown: boolean;
  /**
   * Whether the plan's declared `Base:` names a branch whose `origin/<base>`
   * ref reads absent or unknown this pass (`sliceBaseOf` answering `held`).
   *
   * A reading the caller derives each pass and never persists: the next pass
   * that reads the ref present lifts the hold. `false` for a plan without
   * `Base:`.
   */
  baseUnreadable: boolean;
  /**
   * Whether an agent was handed this slice and wrote a marker rather than
   * working it.
   *
   * **A READING, LIKE EVERY OTHER FIELD HERE — THE QUEUE DOES NOT READ FILES.**
   * Measured 2026-10-03: an agent handed `bug/the-queue-reads-the-scans-order`
   * wrote `PLOT-BLOCKED.md` and stopped, holding a checkout nothing else here
   * had a hold for. The next pass read the slice as queued — no ref, no
   * marker this rule could see — and handed it to another free agent, which
   * hit the same refusal. 250 desks came from one slice this way, at 17 to 19
   * an hour.
   *
   * **IT NEVER ENDS ON A TIMER.** The caller's reading clears when the marker
   * is gone or the record naming it is removed, and only then; nothing here
   * ages it out.
   */
  refused: boolean;
  /**
   * Who refused the slice, why and when, where `refused` holds and the record
   * names them; absent otherwise. Fields are `''` for a refusal recorded
   * before the record carried them.
   */
  refusal?: SliceRefusal;
  /**
   * The agent a live manifest names this branch to, or `''` where none does.
   *
   * **A READING, TAKEN BEFORE THE REF IS.** A dispatch writes the manifest and
   * only then pushes the claim commit, so between a hand-over and that push
   * nothing a remote ref can see records the assignment — the queue would read
   * the branch as unclaimed and hand it to a second agent. A manifest naming
   * the branch closes that gap: it exists from the moment the hand-over is
   * decided, before either write lands.
   *
   * **ONLY A LIVE MANIFEST COUNTS**, `running` or `waiting` — a dead agent's
   * manifest is not an assignment, because a dead agent pushes nothing and
   * counting it would hold the slice forever.
   */
  assignedTo: string;
  /**
   * Every branch this one's `<!-- waits: ... -->` annotation names, empty
   * where it names none.
   *
   * Carried for the held-list line, which names every prerequisite.
   */
  waitsOn: readonly string[];
  /**
   * Whether `waitsOn` still holds the slice, and why — `''` where it does
   * not, answered by {@link planQueue} from the merged listing.
   *
   * `'unmerged'` and `'unreachable'` are {@link PrereqAnswer}'s own words,
   * kept apart rather than folded into {@link waitVerdict}'s `'waiting'`: the
   * held-list line names which.
   */
  waitHeld: '' | 'unmerged' | 'unreachable';
}

/**
 * One agent the registry may hand a slice to.
 *
 * Carries the manifest's identity beside the reading `free.ts` judges, because
 * the assignment names an agent and {@link AgentReading} deliberately does not:
 * it answers *can this one take work?* and nothing about who it is.
 */
export interface QueueAgent {
  /** The session id the manifest is keyed on — the agent's identity. */
  session: string;
  /** The desk it holds, absolute; the registry writes its manifest, not its tree. */
  worktree: string;
  /** What was measured of it, for {@link isAgentFree}. */
  reading: AgentReading;
}

/**
 * How fully the host answered *which branches merged* for one pass.
 *
 * **IT TRAVELS BESIDE THE SLICES BECAUSE IT EXPLAINS THEM.** Every `unknown`
 * landing and every hold behind one comes from this answer, and a reader of the
 * holds alone cannot tell a plan that is genuinely waiting from an estate whose
 * host refused. Under HTTP 429 the supervisor held 36 slices and the tick line
 * named no refusal (#1094).
 *
 * `partial` is *the listing answered and left a refusal behind*, so a branch
 * missing from its rows may still have merged. `unaskable` is *the listing
 * failed*, and its rows are empty.
 */
export interface MergedSetState {
  /** `whole` answered in full; `partial` answered with a refusal; `unaskable` failed. */
  state: 'whole' | 'partial' | 'unaskable';
  /**
   * The refusal's kind, or `null` where the listing answered whole from one
   * unconditional page.
   *
   * **`delta` IS NOT A REFUSAL — IT IS THE OTHER WAY `whole` CAN HAPPEN.**
   * The merged set answered whole either from the one 500-row page this field
   * used to mean exclusively, or from the PR index's stored rows plus one
   * narrow host delta. Both are `state: 'whole'`; `kind: 'delta'` says which
   * path bought it, the same way `'throttled'` says which refusal did. A
   * second field would let a caller print `whole` while silently never
   * learning which read paid for it.
   *
   * `aged` is a whole plain listing asked because the last one was an hour
   * old or older, while the store could have answered a delta. `store` is the
   * store's MERGED rows, unioned with the carried heads, with no host call.
   */
  kind: 'throttled' | 'secondary' | 'auth' | 'failed' | 'delta' | 'aged' | 'store' | null;
  /**
   * The read path that bought a whole answer: `delta` (the store's rows plus
   * one host call since its watermark), `aged` (the hourly plain listing),
   * `store` (the store's rows with no host call), or `plain` (the unconditional
   * listing, with {@link MergedSetState.plainReason}). The tick line prints it
   * only where `state` is `whole`, as `merged-set=whole(<path>)`, and a plain
   * path as `merged-set=whole(plain(<reason>))`.
   */
  path: MergedSetPath;
  /** Why the read asked the plain listing; present only where `path` is `plain`. */
  plainReason?: MergedSetPlainReason;
  /**
   * The store's `complete` flag as the read found it, or `none` where no store
   * read at the expected version. The tick line prints `store=complete`,
   * `store=incomplete` or `store=none`. A label only: it decides nothing.
   */
  storeComplete: boolean | 'none';
  /** The `--since` stamp of the delta the read asked; absent where it asked no delta. */
  since?: string;
  /**
   * The host calls the read made, counted by the read's `HostTally`. One
   * `pr-list` call counts once however many pages the connector walks, so on
   * Bitbucket this is a lower bound on HTTP requests.
   */
  requests: number;
}

/** The path a whole merged-set read took; see {@link MergedSetState.path}. */
export type MergedSetPath = 'delta' | 'aged' | 'store' | 'plain';

/**
 * Why a merged-set read asked the plain listing: `no-store` (no backend, or no
 * store at the expected version), `incomplete` (the store reads
 * `complete: false`), `no-watermark` (a complete store with no usable
 * watermark), `delta-full` (the delta answered as many rows as its limit), or
 * `delta-failed` (the delta failed or answered with a refusal).
 */
export type MergedSetPlainReason = 'no-store' | 'incomplete' | 'no-watermark' | 'delta-full' | 'delta-failed';

/** What the registry read when it asked whether it could hand anything over. */
export interface QueueReadings {
  /** Every slice a dispatch handed over, in the order the plans name them. */
  slices: readonly QueuedSlice[];
  /** Every registered agent, in registry order. */
  agents: readonly QueueAgent[];
  /**
   * How many agents a `--start` launched that are not yet counted in
   * {@link QueueReadings.agents}, bounded by {@link launchedUnregisteredCount}
   * to those still within reach of their own launch. Each holds a process
   * slot beside the agents, so `scaleUp` counts it as running; {@link
   * matchQueue} never reads it. Absent means none.
   */
  launchedUnregistered?: number;
  /**
   * How many verify runs are going. Each holds a process slot beside the
   * agents, so `scaleUp` counts it as running; {@link matchQueue} never reads it.
   * Absent means none.
   */
  verifying?: number;
  /**
   * How many spec runs are going — the fleet's own design-writing runs,
   * `auto-design.ts`'s `runAutoDesignPass`. Each holds a process slot beside
   * the agents, exactly as {@link QueueReadings.verifying} does, so `scaleUp`
   * counts it as running too; {@link matchQueue} never reads it. Absent means
   * none.
   */
  specRunning?: number;
  /**
   * How fully the host answered which branches merged, where it was asked.
   *
   * **OPTIONAL BECAUSE IT IS A REPORT AND NOT A MATCHING INPUT.**
   * {@link matchQueue} and the assignment workflow read the slices and the
   * agents and never this; it travels with them so the tick line can name the
   * refusal behind an `unknown` landing. Absent means no listing was read, and
   * the line omits the field rather than claiming a state nothing measured —
   * the rule its queue fields already follow.
   */
  mergedSet?: MergedSetState;
  /**
   * The branches carrying a claim ref nobody is working and nobody is coming
   * back for, where they were asked about.
   *
   * **OPTIONAL FOR THE SAME REASON {@link QueueReadings.mergedSet} IS.** It
   * travels beside the slices rather than feeding {@link matchQueue}: a claim
   * is a branch ALREADY TAKEN — `planQueue`'s own `claimed.has(branch)` test —
   * so it is never a queued slice and never an input to the assignment lock.
   * Absent means nobody asked; an asked pass that found none is `[]`.
   */
  orphanedClaims?: readonly string[];
  /**
   * The branches carrying a dead claim — no live holder, no commit beyond the
   * default branch that is not itself a claim marker, and a newest claim
   * commit older than `ORPHANED_CLAIM_AGE_MS` — where they were asked about.
   *
   * **OPTIONAL FOR THE SAME REASON {@link QueueReadings.orphanedClaims} IS.**
   * It applies the same age bound to the same readings, so it names the same
   * branches, answered through `claimAnswer`'s `stale-claim`. Absent means
   * nobody asked; an asked pass that found none is `[]`.
   */
  deadClaims?: readonly string[];
  /**
   * Whether the default branch's newest settled CI reading is red.
   *
   * **A PASS-LEVEL READING, NOT A SLICE'S.** It is one fact about the branch
   * every slice would be cut from, so it travels beside the slices and
   * {@link matchQueue} hands it to {@link whyNotReady}. Absent means nobody
   * read the default branch, which holds nothing.
   */
  defaultBranchRed?: boolean;
  /**
   * The earliest wall time an age this pass compared changes its answer: an
   * unheld claim passing `ORPHANED_CLAIM_AGE_MS`, a launch leaving its grace or
   * its pid bound. A report and not a matching input: {@link matchQueue} never
   * reads it. Absent means nobody asked; `null` means none is held.
   */
  deadline?: NextDeadline | null;
}

/**
 * One registry entry, as {@link launchedUnregisteredCount} needs to read it —
 * the fields {@link QueueAgent}'s own state answer does not already cover.
 */
export interface LaunchedEntry {
  /** The state {@link QueueAgent}'s own reading already gave this entry. */
  state: string;
  /** The manifest's recorded pid, `''` where the wrapper has not stamped one yet. */
  pid: string;
  /** The manifest's recorded start time, as written — an ISO string, not epoch millis. */
  startedAt: string;
}

/**
 * How many registry entries still count toward a running total though
 * {@link LaunchedEntry.state} already reads `none` — a launch `scaleUp` must
 * not forget about between the moment it starts and the moment its own state
 * catches up (#2409), and a launch or a pid that should stop counting long
 * before `scaleUp` would otherwise believe (#2486).
 *
 * **TWO SEPARATE BOUNDS, FOR TWO SEPARATE RISKS.** A launch with no recorded
 * pid yet counts only inside `graceMs` of its own `startedAt` — long enough
 * that a wrapper's fork-and-stamp (tens of milliseconds, measured) is never
 * mistaken for a launch that failed, short enough that a launch whose agent
 * never starts frees its slot in the same tick cycle rather than holding it
 * for a working day. A launch that DOES have a stamped pid counts only while
 * `alive` answers true AND its `startedAt` is inside `pidBoundMs` — a reused
 * pid in a manifest nobody cleared must age out rather than counting forever.
 *
 * **ABSENT IS NOT FALSE.** An unparseable `startedAt` (`Number.isFinite`
 * guard) counts as not launching, the same reading {@link settled} and
 * {@link planQueue} give an unanswered question elsewhere in this file.
 *
 * **READINGS AS VALUES, NOT PORTS.** `alive` and `now` are parameters, never
 * read from the process table or the clock here — this function does no I/O,
 * so a test pins both and never touches the real machine.
 *
 * @param entries - the registry's own entries, carrying only the fields this
 *   rule reads.
 * @param graceMs - how long a launch with no recorded pid still counts,
 *   measured from its own `startedAt`.
 * @param pidBoundMs - how long a launch WITH a recorded, live pid still
 *   counts, measured from the same `startedAt`.
 * @param alive - whether a pid is alive; the caller's `kill -0` or equivalent.
 * @param now - epoch milliseconds; a parameter so a test can pin it.
 * @returns how many entries still count toward a running total.
 */
export const launchedUnregisteredCount = (
  entries: readonly LaunchedEntry[],
  graceMs: number,
  pidBoundMs: number,
  alive: (pid: string) => boolean,
  now: number,
): number =>
  entries.filter((entry) => {
    if (entry.state !== 'none') return false;
    const startedAt = Date.parse(entry.startedAt);
    if (!Number.isFinite(startedAt)) return false;
    if (entry.pid !== '') return alive(entry.pid) && now - startedAt < pidBoundMs;
    return now - startedAt < graceMs;
  }).length;

/** One slice, handed to one agent. */
export interface Assignment {
  /** The agent's session id. */
  session: string;
  /** The desk it will work at. */
  worktree: string;
  /** The branch it is handed. */
  branch: string;
  /** That branch's plan slug. */
  slug: string;
  /** The branch the slice is cut from, without `origin/`; `''` for the default branch. */
  base: string;
}

/** Why a queued slice was not handed to anybody this pass. */
export type QueueHold =
  /** No brief on the ref the agent reads — the hand-over gate refused it. */
  | 'no-brief'
  /** The slice is not startable: its plan, its ordering or a `waits:` prerequisite. */
  | 'not-claimable'
  /** Nothing was free. The queue absorbs the timing; this is not an error. */
  | 'no-free-agent'
  /**
   * The host says this branch's work already merged — the slice is finished.
   *
   * Not a failure and not a queue that drains: the branch leaves the queue for
   * good, and this is what says why it left rather than being handed over.
   */
  | 'already-merged'
  /**
   * The host could not be asked whether this branch landed.
   *
   * **A HOLD RATHER THAN AN OFFER, WHICH INVERTS THE REAPER'S DIRECTION.**
   * Silence there keeps a checkout that would otherwise be deleted; silence
   * here would hand finished work to an agent. So an unreachable host costs
   * this pass its hand-overs and the next tick re-asks.
   */
  | 'merge-unknown'
  /**
   * A slice of another plan names this branch too, and a merged PR exists on
   * the name (`reusedSliceBranches`). The merge may be the other plan's work,
   * so the slice neither leaves the queue as `already-merged` nor goes to an
   * agent. The hold ends when a person renames the slice in the plan or
   * releases the claim.
   */
  | 'branch-name-reused'
  /**
   * The default branch's newest settled CI reading is red.
   *
   * **A PASS-LEVEL HOLD: ONE READING HOLDS EVERY SLICE THAT WOULD OTHERWISE BE
   * HANDED OVER.** A slice cut from a red default branch inherits the failure.
   * Tested after the two landing holds, so finished work still reads
   * `already-merged`, and before `assigned`. It may rest on a non-terminal
   * answer because it is reversible: the next settled-green reading lifts it.
   */
  | 'default-branch-red'
  /**
   * A live manifest already names this branch — an agent holds it, even
   * though no ref proves it yet.
   *
   * **TESTED AFTER THE TWO LANDING HOLDS AND BEFORE `waits`, SO IT OUTRANKS
   * EVERY OTHER HOLD BUT THOSE TWO.** A branch an agent is already handling is
   * not waiting on its own brief, its own heading or a `waits:` prerequisite —
   * none of those describe why a second agent must not take it. Measured
   * 2026-10-01: the supervisor handed agent `8111e3ec` a second slice while its
   * manifest still named the first, because `readQueue` built the agent list
   * from manifests and the queue's own hold from refs alone — a hand-over
   * decided and not yet pushed was invisible to both.
   *
   * **ONLY A `running` OR `waiting` MANIFEST COUNTS.** #1039's negative control
   * shows a dead agent pushes nothing, so counting its manifest would hold the
   * slice forever with nobody ever claiming it.
   */
  | 'assigned'
  /**
   * The branch's `waits:` annotation names a prerequisite that has not merged,
   * or that the merged listing could not answer for.
   *
   * Tested after the two landing holds and before `slice-unnamed` and
   * `no-brief`: writing a brief or a heading does not release a slice whose
   * prerequisite is still open.
   */
  | 'waits'
  /**
   * The plan declares a `Base:` whose `origin/<base>` ref is absent or
   * unreadable, so no desk can be cut from it.
   *
   * Derived each pass from {@link QueuedSlice.baseUnreadable} and never
   * recorded, so the pass that reads the ref present lifts it. Tested only of
   * a claimable slice, after `waits` and before `slice-unnamed`. The repair is
   * to push the base branch, or to edit or remove `Base:`.
   */
  | 'base-unreadable'
  /**
   * The plan names this branch under no slice heading.
   *
   * **THE SAME WORD THE APPROVAL REFUSES ON**, so an operator meeting it at the
   * queue and at `/plot-approve` reads one vocabulary and one repair. A plan
   * approved before that refusal existed can still hold such a branch, and the
   * supervisor would otherwise hand it to an agent.
   *
   * **IT IS TESTED ONLY OF A SLICE THAT IS OTHERWISE CLAIMABLE**, which is what
   * keeps it bounded by the queue. The hold means *this slice would be handed
   * over if it had a name* — a slice no plan makes startable yet is held by
   * `not-claimable` as before, and naming it here would move the estate's whole
   * backlog into a new word and print it on every tick.
   */
  | 'slice-unnamed'
  /**
   * An agent was handed this slice and wrote a marker rather than working it.
   *
   * **BOUNDED TO `claimable` THE SAME WAY `slice-unnamed` IS**, and for the same
   * reason: the refusal is read per branch, and a slice no plan makes startable
   * yet is not where this hold belongs — it would otherwise move the estate's
   * backlog into a word meant for a slice an agent actually touched.
   *
   * The repair is a person's, not a timer's: clear the marker or the record
   * naming it, and the slice is queued again on the next pass.
   */
  | 'refused'
  /**
   * An earlier slice of this plan holds a branch whose landing the host could
   * not answer this pass.
   *
   * **IT NAMES THE HOST WHERE `not-claimable` NAMED THE PLAN.** Both words
   * describe a slice its plan's ordering blocks, and until this one existed
   * they were one word: under HTTP 429 on a Bitbucket estate the supervisor
   * held 36 slices `not-claimable`, among them slices whose earlier slices had
   * merged days before (#1094). A reader sent to the plan found nothing wrong
   * with it.
   *
   * The slice stays held either way. The next tick re-asks, and an answer
   * settles the earlier slice and frees this one.
   */
  | 'prior-unknown';

/**
 * Every hold, in the order a reader should scan them.
 *
 * **IT EXISTS SO A COUNT CAN REPORT A ZERO.** Counting the holds that fired
 * names only what happened; a reader then cannot tell `no-brief: 0` from a
 * hold this build does not have. Reporting EVERY hold each pass makes the
 * line's shape constant, so a missing key is a version difference rather than a
 * silence.
 *
 * **THE COUNT IS NOT WRITTEN DOWN HERE.** This comment said *"all six"* while
 * the list held five, which is what a number maintained by hand beside a list
 * does. The property is *every member of {@link QueueHold}*, and the type is
 * where a reader counts.
 *
 * The order is the order {@link whyNotReady} tests them, which is the order the
 * answers were decided in.
 */
export const QUEUE_HOLDS: readonly QueueHold[] = [
  'already-merged',
  'branch-name-reused',
  'merge-unknown',
  'default-branch-red',
  'assigned',
  'waits',
  'base-unreadable',
  'slice-unnamed',
  'refused',
  'no-brief',
  'prior-unknown',
  'not-claimable',
  'no-free-agent',
];

/** One slice that stayed in the queue, and what held it there. */
export interface HeldSlice {
  /** The branch. */
  branch: string;
  /** What held it. */
  hold: QueueHold;
  /** Every prerequisite this branch waits on where `hold` is `'waits'`; `[]` otherwise. */
  waitsOn: readonly string[];
  /** `'unmerged'` or `'unreachable'` where `hold` is `'waits'`; `''` otherwise. */
  waitHeld: '' | 'unmerged' | 'unreachable';
  /** The agent a live manifest names where `hold` is `'assigned'`; `''` otherwise. */
  assignedTo: string;
  /** Who refused it, why and when where `hold` is `'refused'` and the record names them; absent otherwise. */
  refusal?: SliceRefusal;
  /** The `<ref>:<path>` the brief was read at where `hold` is `'no-brief'` and the reading names it; absent otherwise. */
  briefAt?: string;
}

/** What one matching pass made of the queue. */
export interface QueueMatch {
  /** The slices handed over, in the order they were taken. */
  assignments: readonly Assignment[];
  /** The slices that stayed queued, with the reason. */
  held: readonly HeldSlice[];
  /** The agents that were free and got nothing, by session id. */
  idle: readonly string[];
}

/**
 * Whether a slice is ready to be handed to somebody.
 *
 * **THE BRIEF GATE, AT THE HAND-OVER RATHER THAN AT THE LAUNCH.** Its rule is
 * unchanged — a slice with no brief is not handed over — and only its position
 * moved. `plot-dispatch.sh` used to ask it after creating a desk and claiming a
 * branch, so a missing brief left a prepared desk nobody worked at; asked here,
 * the slice simply stays in the queue and no desk exists to strand.
 *
 * `--no-brief` is the operator's override and lives in the shell, where the
 * operator is: it hands over without a brief and says so, which keeps the
 * override on the record. This rule answers what is true of the slice, and a
 * caller carrying the override passes `briefPresent: true` having said so.
 *
 * @param slice - the queued slice.
 * @returns true when the slice may be handed to a free agent.
 */
export const isHandOverReady = (slice: QueuedSlice): boolean =>
  slice.claimable && slice.briefPresent;

/**
 * Why this slice is not ready, or `null` when it is.
 *
 * **IT ASKS {@link isHandOverReady} FIRST** rather than re-deriving the
 * negative, the discipline `whyNotFree` already holds: the word and its
 * explanation cannot then describe different slices.
 *
 * **THE LANDING QUESTION IS ASKED HERE AND NOT IN {@link isHandOverReady}.**
 * That rule reads *claimable and briefed* and was never wrong — it was being
 * told the wrong thing, because the reading that said *nobody has started
 * this* is a remote ref, and merging deletes the ref. So the ref keeps its own
 * question, this one gains a second, and the gate rule is untouched.
 *
 * **THE LANDING IS TESTED FIRST.** A merged branch keeps its brief and its
 * plan, so it answers `claimable` and `briefPresent` exactly as unstarted work
 * does; asked in either other order the hold would read `no-brief` or
 * `not-claimable` and send a reader to fix something that is already finished.
 *
 * **AN UNNAMED SLICE IS ASKED ABOUT AFTER THE LANDING AND BEFORE THE BRIEF, AND
 * ONLY WHERE IT IS CLAIMABLE.** A merged unnamed branch is finished and reads
 * `already-merged`; a slice no plan makes startable reads `not-claimable`, which
 * keeps the estate's backlog out of the new word; and a claimable unnamed slice
 * with no brief reads `slice-unnamed`, because writing a brief would not release
 * it.
 *
 * **`waits` IS TESTED NEXT, AFTER THE LANDING.** A slice held on a `waits:`
 * prerequisite stays held whatever its brief or its heading says, so naming
 * either would send a reader to a repair that releases nothing.
 *
 * **A REFUSAL IS ASKED ABOUT RIGHT AFTER THE NAME, FOR THE SAME REASON AND THE
 * SAME BOUND.** An agent only refuses a slice it was actually handed, which
 * means claimable already held and named already held — so `refused` is bounded
 * to a claimable slice for the reason `slice-unnamed` is, and tested right after
 * it rather than before the landing: a merged or unanswerable slice names its
 * own hold first, because the refusal is history once the branch is finished
 * and a quiet host is a different problem than a person being asked one.
 *
 * **A SLICE'S OWN QUESTION OUTRANKS ITS PREDECESSOR'S.** `prior-unknown` is
 * tested only after {@link isHandOverReady}, so a claimable later slice keeps
 * whichever answer its own `landed` reading gave. A slice that may be handed
 * over is not being held by anything, and one held by its own missing brief is
 * not waiting on the host.
 *
 * **`assignedTo` IS TESTED RIGHT AFTER THE TWO LANDING HOLDS, BEFORE `waits`.**
 * A branch a live manifest already names is not waiting on its own brief, its
 * own heading or a `waits:` prerequisite — a second agent must not take it
 * regardless of what any of those answer.
 *
 * @param slice - the queued slice.
 * @param defaultBranchRed - whether the default branch's settled reading is red.
 * @returns the hold, or null when the slice is ready.
 */
export const whyNotReady = (
  slice: QueuedSlice,
  defaultBranchRed: boolean = false,
): QueueHold | null => {
  if (slice.landed === 'landed') return 'already-merged';
  if (slice.nameReused === true) return 'branch-name-reused';
  if (slice.landed === 'unknown') return 'merge-unknown';
  if (defaultBranchRed) return 'default-branch-red';
  if (slice.assignedTo !== '') return 'assigned';
  if (slice.waitHeld !== '') return 'waits';
  // BOUNDED TO A CLAIMABLE SLICE, as `slice-unnamed` is: a slice no plan makes
  // startable yet reads `not-claimable`.
  if (slice.claimable && slice.baseUnreadable) return 'base-unreadable';
  // AN UNNAMED SLICE IS HELD ONLY WHERE IT WOULD OTHERWISE BE HANDED OVER, and
  // the claimable test is what bounds it to the queue: `not-claimable` covers
  // the estate's backlog, and a plan that makes no slice startable yet is not
  // the slice an agent would be given.
  //
  // BEFORE THE BRIEF, because the repair for `no-brief` is to write a brief and
  // the writer would produce one for a slice that then stays held.
  if (slice.claimable && slice.unnamed) return 'slice-unnamed';
  // SAME BOUND AS `slice-unnamed`, FOR THE SAME REASON: an agent only refuses a
  // slice it was handed, which means claimable. Tested before the brief gate
  // because the repair here is a person clearing the marker, not an agent
  // writing one.
  if (slice.claimable && slice.refused) return 'refused';
  if (isHandOverReady(slice)) return null;
  if (!slice.claimable) return slice.priorUnknown ? 'prior-unknown' : 'not-claimable';
  return 'no-brief';
};

/**
 * Milliseconds a tick's reading may age before a hand-over withholds it —
 * five tick intervals of 60 s.
 *
 * **A MEASUREMENT, NOT A PREFERENCE.** From `.plot/logs/registryd.log`,
 * 2026-10-01: this repository logged 7 167 ticks, median 14.4 s, p95 115 s, 83
 * ticks (1.2%) over 300 s, maximum 2 479 s; `ewz-kus-portal` logged 1 592
 * ticks, 8 (0.5%) over 300 s, maximum 4 692 s — the tick that caused #1149. So
 * this bound withholds about 1% of ticks' hand-overs, and the next tick hands
 * them over.
 */
export const HAND_OVER_MAX_AGE_MS = 300_000;

/** What {@link handOverCheck} reads before a hand-over is made. */
export interface HandOverReading {
  /** Milliseconds from the tick's `startedAt` to the moment of the check. */
  ageMs: number;
  /** The branch's remote ref, asked again at hand-over time. */
  refNow: 'present' | 'absent' | 'unknown';
  /** Whether the branch's work landed, asked again at hand-over time. */
  landedNow: LandedAnswer;
}

/** What {@link handOverCheck} answers. */
export type HandOverAnswer = 'stale' | 'landed' | 'unknown' | 'claimed' | 'hand-over';

/**
 * Whether a hand-over may still be made, from readings taken at the moment of
 * the hand-over rather than at the start of the tick.
 *
 * **THE AGE TEST IS FIRST.** No fresh answer about one branch makes a
 * 78-minute reading of the OTHER branches current — #1149 measured a tick that
 * ran 78 minutes and then handed over a branch that had long since merged. A
 * check that tested `landed` before `stale` would pass every single-branch
 * case and still hand out from a stale reading.
 *
 * **EVERY ANSWER BUT `hand-over` WITHHOLDS THE WRITE**, and the next tick
 * re-derives the queue from disk — the existing recovery for a failed start.
 * Do not retry, remember or queue anything here.
 *
 * **`unknown` WITHHOLDS.** A ref that could not be asked, or a host that could
 * not answer `landed`, is not permission — the repo's rule that absence is not
 * falsehood. The Bitbucket tick that caused #1149 ran at a time its host was
 * slow.
 *
 * @param reading - the age and the two readings taken at hand-over time.
 * @returns `stale` where the reading is older than {@link HAND_OVER_MAX_AGE_MS};
 *   `landed` where the branch's work has landed; `unknown` where either
 *   reading could not be taken; `claimed` where the ref still exists;
 *   `hand-over` otherwise.
 */
export const handOverCheck = (reading: HandOverReading): HandOverAnswer => {
  if (reading.ageMs > HAND_OVER_MAX_AGE_MS) return 'stale';
  if (reading.landedNow === 'landed') return 'landed';
  if (reading.landedNow === 'unknown' || reading.refNow === 'unknown') return 'unknown';
  if (reading.refNow === 'present') return 'claimed';
  return 'hand-over';
};

/**
 * One plan's queued slices, in plan order, for {@link behindUnknownLanding}.
 *
 * Carries the slice index rather than relying on array position, because a
 * plan's slice may name several branches and each one is a separate entry.
 */
export interface PlanOrderedSlice {
  /** The branch, as the plan names it. */
  branch: string;
  /** The plan's slice this branch belongs to, zero-based, in plan order. */
  slice: number;
  /** Whether the slice may be started at all — the fleet scan's `isClaimable`. */
  claimable: boolean;
  /** What the host said about this branch's landing. */
  landed: LandedAnswer;
}

/**
 * The branches held behind a landing the host could not answer, for one plan.
 *
 * A branch qualifies when it is not claimable and some branch in an EARLIER
 * slice of the same plan carries `landed: 'unknown'`. The earlier slice is what
 * the host was asked about; this one is held by the plan's ordering behind it.
 *
 * **ONE PLAN PER CALL, WHICH IS WHAT KEEPS THE ANSWER PER PLAN.** An estate-wide
 * flag would mark a second plan's slices from the first plan's outage: the two
 * plans share a host and nothing else, and their orderings are independent.
 *
 * **A CLAIMABLE SLICE IS NEVER NAMED.** It may be handed over, or it is held by
 * its own brief or its own `landed` answer — none of which is its predecessor's
 * question. {@link whyNotReady} tests this reading last for the same reason.
 *
 * @param slices - one plan's queued branches, in plan order, with the plan's
 *   slice index each belongs to.
 * @returns the branches to mark, in the order given.
 */
export const behindUnknownLanding = (
  slices: readonly PlanOrderedSlice[],
): readonly string[] => {
  // THE EARLIEST UNANSWERED SLICE, BY INDEX RATHER THAN BY POSITION. The
  // entries arrive in plan order, but a slice naming three branches is three
  // entries, so a later branch of the SAME slice is not behind the unknown one.
  const unanswered = slices.filter((slice) => slice.landed === 'unknown').map((s) => s.slice);
  if (unanswered.length === 0) return [];
  const first = Math.min(...unanswered);
  return slices
    .filter((slice) => !slice.claimable && slice.slice > first)
    .map((slice) => slice.branch);
};

/**
 * Matches queued slices to free agents — the registry's assignment lock.
 *
 * **THERE IS ONE LOCK AND THIS IS IT.** Every agent used to shop for its own
 * branch through `plot-fleet-scan.sh --offline --next`, and git's rejection of a
 * diverged claim push was genuinely all that stopped two agents taking one
 * branch. `DESIGN-branch.md:52` called that push *"the whole locking
 * mechanism"* and was accurate while nothing assigned. Here the registry
 * assigns, so a collision stops being reachable rather than being caught: the
 * push is demoted to a backstop that costs nothing and should never fire, and
 * `plot-worker-loop.sh` logs a rejection as the registry bug it now is.
 *
 * **The two invariants a caller may rely on, and both are structural rather
 * than checked afterwards:**
 *
 * - **one slice to one agent** — a matched agent is removed from the pool, so
 *   no later slice can reach it;
 * - **never the same slice twice** — the loop visits each slice once and takes
 *   at most one assignment from it.
 *
 * **IT REFUSES NOTHING FOR WANT OF A FREE AGENT.** `0 free` ends the pass with
 * every remaining slice held on `no-free-agent`, which is a report and not an
 * error. Making the hand-over synchronous with fleet capacity is the coupling
 * `DESIGN-machine.md` §10 spent two revisions rejecting, and `DESIGN-agent.md:173`
 * states the property from the other side — *"a dispatch never asks the machine
 * for capacity"*. **The queue absorbs the timing.** A queue longer than the pool
 * is the normal case.
 *
 * **ORDER IS THE PLANS' AND NOT A PRIORITY.** Slices are taken as the caller
 * listed them and agents in registry order, so the pass is a function of its
 * readings and two daemons reading one estate reach one answer. Nothing here
 * ranks work; that judgement belongs to whoever writes the plan.
 *
 * @param readings - the queue and the fleet, as one pass measured them.
 * @returns what was handed over, what stayed queued, and who was left idle.
 */
export const matchQueue = (readings: QueueReadings): QueueMatch => {
  const free = readings.agents.filter((agent) => isAgentFree(agent.reading));
  const assignments: Assignment[] = [];
  const held: HeldSlice[] = [];
  let next = 0;

  for (const slice of readings.slices) {
    const hold = whyNotReady(slice, readings.defaultBranchRed === true);
    if (hold !== null) {
      held.push({
        branch: slice.branch,
        hold,
        waitsOn: hold === 'waits' ? slice.waitsOn : [],
        waitHeld: hold === 'waits' ? slice.waitHeld : '',
        assignedTo: hold === 'assigned' ? slice.assignedTo : '',
        ...(hold === 'refused' && slice.refusal !== undefined ? { refusal: slice.refusal } : {}),
        ...(hold === 'no-brief' && slice.briefAt !== undefined ? { briefAt: slice.briefAt } : {}),
      });
      continue;
    }

    // THE POOL IS SPENT IN ORDER AND NEVER REVISITED. `next` only advances, so
    // an agent handed a slice is out of reach of every later one — which is the
    // *one slice to one agent* half of the lock, held by the loop's shape
    // rather than by a check that could be forgotten.
    if (next >= free.length) {
      held.push({
        branch: slice.branch,
        hold: 'no-free-agent',
        waitsOn: [],
        waitHeld: '',
        assignedTo: '',
      });
      continue;
    }

    const agent = free[next];
    next += 1;
    assignments.push({
      session: agent.session,
      worktree: agent.worktree,
      branch: slice.branch,
      slug: slice.slug,
      base: slice.base,
    });
  }

  return {
    assignments,
    held,
    idle: free.slice(next).map((agent) => agent.session),
  };
};

/**
 * How many slices each hold refused this pass.
 *
 * **EVERY HOLD GETS A KEY, INCLUDING THE ONES THAT DID NOT FIRE.** A caller
 * rendering this gets a line of constant shape, so `no-brief=0` is a
 * measurement rather than an absence — which is the whole difference between
 * *nothing was ready* and *something is wrong*, and the distinction a tick
 * reporting `handed=0` could not make.
 *
 * @param held - the slices one pass refused, from {@link matchQueue}.
 * @returns a count per hold, zero where the hold did not fire.
 */
export const holdCounts = (
  held: readonly HeldSlice[],
): Readonly<Record<QueueHold, number>> => {
  const counts = Object.fromEntries(QUEUE_HOLDS.map((hold) => [hold, 0])) as Record<
    QueueHold,
    number
  >;
  for (const slice of held) counts[slice.hold] += 1;
  return counts;
};


/**
 * Whether a branch has landed — the one rule the queue's ordering and its
 * fallback both apply.
 *
 * **MERGED-ONLY, AND THAT IS THE SCAN'S OWN RULE.** `plot-fleet-scan.sh`
 * counts only a merged branch settled and every other state outstanding
 * (`:233-236`, `:3887-3900`); a claimed-but-unmerged branch is work under way,
 * not work finished, so it stays outstanding for the order the same way it
 * does for the scan. Widening this to include a claimed branch to keep some
 * other case green is the defect `the-queue-reads-the-order-the-scan-reads`
 * exists to remove — a claimed first slice must not make a second slice
 * `claimable`.
 *
 * `taken` is the separate reading that still keeps a branch out of the queue:
 * {@link planQueue} tests `claimed.has(branch) || settled(branch, merged)`
 * where it decides what to OFFER, so a claimed branch is not handed out twice
 * even though it is not yet `settled` for the order.
 *
 * @param branch - the branch to test.
 * @param merged - the branches the merged listing (and its fallback) named.
 * @returns true only where the merged set names the branch.
 */
export const settled = (branch: string, merged: ReadonlySet<string>): boolean =>
  merged.has(branch);

/**
 * What the merged listing says about a `waits:` prerequisite — the table
 * {@link waitVerdict} reads.
 *
 * Tested in this order: a prerequisite the merged set names (after the
 * `landedWithoutListing`-style fallback a caller may have folded into it)
 * answers `merged`; otherwise a listing that did not answer whole answers
 * `unreachable`; otherwise `unmerged`. The merged listing cannot tell *never
 * had a PR* from *has an open PR*, so `none` is never answered here — that
 * word is the scan's `blocked` to give, not the queue's.
 *
 * @param waitsOn - the prerequisite branch, already known non-empty.
 * @param merged - the branches the merged listing (and its fallback) named.
 * @param listingWhole - whether the merged listing answered in full.
 * @returns the reading {@link waitVerdict} takes.
 */
const prerequisiteAnswer = (
  waitsOn: string,
  merged: ReadonlySet<string>,
  listingWhole: boolean,
): PrereqAnswer => {
  if (merged.has(waitsOn)) return 'merged';
  return listingWhole ? 'unmerged' : 'unreachable';
};

/**
 * One branch {@link planQueue} derived from a plan, before the asked readings.
 *
 * **THE PLAN'S SLICE INDEX IS CARRIED, NOT THE ENTRY'S POSITION.** A plan slice
 * may name several branches, so one entry per branch cannot say which slices
 * are earlier — and *earlier* is the whole of what
 * {@link behindUnknownLanding} asks.
 */
export type QueuedBranch = Omit<
  QueuedSlice,
  'briefPresent' | 'briefAt' | 'landed' | 'nameReused' | 'priorUnknown' | 'refused' | 'assignedTo'
> & {
  /** The plan's slice this branch belongs to, zero-based, in plan order. */
  slice: number;
};

/**
 * Derives the queue from one plan — pure, reading nothing and spawning
 * nothing.
 *
 * **THE ORDERING IS THE PLAN'S, AND `sliceVerdicts` OWNS IT.** A slice is
 * `eligible` only where every slice before it is `complete`, so the fold is
 * the same one the fleet scan runs — re-implementing the ordering here would
 * give the queue and the board two answers about one plan.
 *
 * **THE QUEUE DOES NOT READ THE SCAN'S OUTPUT.** It applies the scan's rule —
 * {@link settled}, merged-only — to the same plan records, so the two answer
 * from one fold rather than from two readings that can disagree about which
 * branch a claim ref alone cannot tell apart from a landing.
 *
 * A branch the plan deferred is skipped: the plan gave it up rather than
 * finishing it, so it is not work waiting for anybody.
 *
 * **A FOREIGN BRANCH IS NEVER QUEUED**, in any state its own host reports
 * (#3805): its slice line places it in another repository
 * ({@link sliceForeignRepo}, the walk's test), and `plot-dispatch --branch`
 * refuses it. It still counts for the ORDER as any branch does: settled where
 * `merged` names it, outstanding otherwise. The caller folds a foreign merge
 * into `merged` (`foreignMergedBranches`).
 *
 * @param plan - the plan, as the plan store parsed it.
 * @param claimed - the remote branches that exist.
 * @param merged - the branches the merged listing (and its fallback) named.
 * @param listingWhole - whether the merged listing answered in full, for a
 *   `waits:` prerequisite the merged set does not name.
 * @param base - the branch the plan was read from, without `origin/`; `''`
 *   for the default branch. Every entry carries it.
 * @param thisRepo - this repository as `owner/repo`, `null` where unread (every
 *   `owner/repo` placement then reads foreign), or `undefined` to read no line
 *   as foreign.
 * @param homeRepo - the repository the plan file lives in, where that is not
 *   this one (a `Plan source`): a line that places no repository then reads
 *   foreign. Absent, the plan is this repository's own.
 * @returns one entry per branch this plan has queued, in plan order, missing
 *   the fields only a caller with the brief and the landing readings can
 *   supply.
 */
export const planQueue = (
  plan: PlanRecord,
  claimed: ReadonlySet<string>,
  merged: ReadonlySet<string>,
  listingWhole: boolean,
  base: string = '',
  thisRepo?: string | null,
  homeRepo?: string,
): readonly QueuedBranch[] => {
  const slug = planIdOf(plan.file);
  const foreign = (text: string | undefined): boolean =>
    thisRepo !== undefined && (text === undefined ? homeRepo !== undefined : sliceForeignRepo(text, thisRepo, homeRepo) !== null);

  // OUTSTANDING IS WHAT NOBODY HAS FINISHED, AND A REF ALONE CANNOT SAY IT —
  // see `settled` above. A claimed branch stays outstanding for the ORDER,
  // which is why this reads `settled` alone rather than `taken` below.
  const verdicts = sliceVerdicts(
    sliceReadingsOf(
      plan,
      plan.slices.map((slice: PlanRecordSlice) =>
        slice.branches.filter((line) => !line.deferred && !settled(line.branch, merged)).length),
    ),
  );

  // THE PLAN'S OWN UNNAMED BRANCHES, the predicate `/plot-approve` refuses on.
  const unnamed = new Set(unnamedBranches(plan.slices));

  const queued: QueuedBranch[] = [];
  plan.slices.forEach((slice: PlanRecordSlice, index: number) => {
    const claimable = verdicts[index] === 'eligible';
    for (const line of slice.branches) {
      if (line.deferred) continue;
      // A CLAIMED OR MERGED BRANCH IS OUT OF THE QUEUE — `taken`, not
      // `settled`: a claimed branch is somebody's and must not be offered
      // again even though the order still counts it outstanding.
      if (claimed.has(line.branch) || settled(line.branch, merged)) continue;
      // A FOREIGN BRANCH IS NEVER OFFERED: no agent here can work it.
      if (foreign(line.line)) continue;
      const answers = line.waitsOn.map((waitsOn) => ({
        waitsOn,
        answer: prerequisiteAnswer(waitsOn, merged, listingWhole),
      }));
      // THE QUEUE CLEARS ONLY WHEN EVERY PREREQUISITE IS MERGED. `waitsOn` here
      // names only the ones that still hold, so the held-list line names what a
      // reader must act on rather than the full declaration — unlike the
      // board's row sentence, which names every prerequisite the plan declares.
      const unresolved = answers.filter((a) => a.answer !== 'merged');
      // `prerequisiteAnswer` NEVER ANSWERS `none` — the merged listing cannot
      // tell *never had a PR* from *has an open PR*, so it only ever says
      // `merged`, `unmerged` or `unreachable`. `waitVerdict` therefore never
      // reads `blocked` here, and a non-empty `unresolved` is always
      // `waiting`: calling it would just re-derive what filtering out
      // `merged` already established.
      const waitHeld: '' | 'unmerged' | 'unreachable' =
        unresolved.length === 0
          ? ''
          : unresolved.some((a) => a.answer === 'unreachable')
            ? 'unreachable'
            : 'unmerged';
      queued.push({
        branch: line.branch,
        slug,
        base,
        claimable,
        unnamed: unnamed.has(line.branch),
        baseUnreadable: false,
        slice: index,
        waitsOn: unresolved.map((a) => a.waitsOn),
        waitHeld,
      });
    }
  });
  return queued;
};
