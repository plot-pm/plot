import { supervise, type SuperviseDetail } from '@plot-pm/domain/workflows/supervise';
import { assign, startableSlices, type AssignDetail, type FleetCap } from '@plot-pm/domain/workflows/assign';
import type { Decision, NotifyWrite, IdleNotifyWrite, UnblockWrite } from '@plot-pm/domain/workflows/decision';
import { holdCounts, QUEUE_HOLDS } from '@plot-pm/domain/rules/queue';
import { earliestDeadline, nextDeadline, type NextDeadline } from '@plot-pm/domain/rules/next-deadline';
import { unclaimedNotice } from '@plot-pm/domain/rules/unclaimed';
import { questionEscalation, type Rung } from '@plot-pm/domain/rules/question-escalation';
import { sliceIdle, type SliceIdleReading } from '@plot-pm/domain/rules/slice-idle';
import { unblockerDue } from '@plot-pm/domain/rules/unblocker-due';
import { unblockOutcome } from '@plot-pm/domain/rules/unblock-outcome';
import type { RegisteredTreeReadings } from '@plot-pm/domain/rules/unclaimed';
import { freshAgentAnswer } from '@plot-pm/domain/rules/fresh-agent';
import { freshAgentTurnLimitAnswer } from '@plot-pm/domain/rules/fresh-agent-turn-limit';
import { readEnding, ENDING_FILENAME, type Ending, type EndingReason } from '@plot-pm/domain/entities/ending';
import { readDeclaration, isComplete, DECLARATION_FILENAME } from '@plot-pm/domain/entities/declaration';
import { freeWaitEnded } from '@plot-pm/domain/rules/ended-desk';
import {
  endingAction,
  endingReleaseBranch,
  claimOnlyOnLocalEvidence,
  holdingWorkAnswer,
  boundAnswer,
  needsPersonMarker,
  endingAsksPersonOutright,
  isBoundEnding,
  boundWorkDecides,
  killedWorkerEnding,
  type DeadDeskReadings,
  type EndingActionVerdict,
  type PrOpenReading,
  type PrMergedReading,
  type UnpushedReading,
} from '@plot-pm/domain/rules/ending-action';
import type { CommitReading } from '@plot-pm/domain/rules/sample';
import type { DeskDeadAnswer } from '@plot-pm/domain/rules/desk-dead';
import type { PortResult, Pr } from '@plot-pm/domain';
import type { MergedAnswer } from '@plot-pm/domain/ports/host';
import type { FreshAgentRecordStore } from '@plot-pm/domain/ports/fresh-agent-record';
import type { EndingAskRecordStore } from '@plot-pm/domain/ports/ending-ask-record';
import type { AnswerRecordStore } from '@plot-pm/domain/ports/answer-record';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import type { Desk } from '@plot-pm/domain/ports/desk';

import { readTick, type SupervisorWorld } from '../../shared/supervisor.ts';
import { readQueue, type QueueWorld } from '../../shared/queue-reading.ts';
import type { AgentEntry } from '../../shared/registry.ts';
import type { MarkerReading } from '../../shared/worker-question.ts';
import type { DeskContinuation } from '../../shared/continuation.ts';

/**
 * How long the daemon waits between ticks, in milliseconds.
 *
 * **MEASURED FIRST, THEN CHOSEN. 60 seconds.** The plan's open question asks for
 * the tick's own cost before the interval; {@link TICK_COST_MS} is that cost,
 * taken by running the daemon rather than by estimating it.
 *
 * The interval sits among three cadences already measured on this machine:
 *
 * | cadence | who | cost |
 * |---|---|---|
 * | 5 s | the board's poll | serves in ~250 ms |
 * | 18.3 s | the fleet scan | 12.7 s of it is git |
 * | **60 s** | **this tick** | **3.5 s for 3 agents at load 38** |
 * | 8 h | the `Worker bound` | the thing being watched |
 *
 * **A tick is 6% of its own interval, so the daemon is idle 94% of the time.**
 * That headroom is the argument for 60 s rather than a smaller number: the tick
 * is 3.5 s at three agents and its per-agent term grows with the fleet, so an
 * interval close to the measured cost would make a busier estate's ticks
 * overlap. At 60 s this estate could hold roughly ten times the agents before
 * that happens.
 *
 * **It does not compete with the board's 5 s poll.** A tick runs in eleven of
 * every twelve board intervals' worth of silence, and the scan's 18.3 s is the
 * cadence it must not approach — 60 s is over three times it.
 *
 * **Why not shorter.** The tick asks the git host once per agent, and the host
 * is the only reading with an account and a rate limit behind it. At 60 s and
 * three agents that is 180 host calls an hour; at 10 s it would be 1,080, buying
 * a stranded desk found 50 seconds sooner.
 *
 * **Why not longer.** The failure this daemon exists for is a worker that died
 * with work committed and no PR; three sat unnoticed for hours on 2026-08-31.
 * An hour-long interval would make the supervisor's own latency comparable to
 * the latency it was built to remove.
 *
 * **It is waited AFTER a tick rather than between starts.** A slow tick delays
 * the next one instead of overlapping it, so two ticks never run at once on one
 * registry — the cheapest answer to the plan's open question about a lock.
 */
export const TICK_INTERVAL_MS = 60_000;

/**
 * What one tick cost when it was measured, end to end, in milliseconds.
 *
 * **Measured 2026-09-04 by RUNNING THE DAEMON — `plot-registryd.mjs --once`
 * against this repository's three registered agents, host reachable, machine at
 * load ~38.** Five runs: 2662, 3568, 2831, 4581, 3839 ms. **Mean 3496 ms.**
 *
 * **The first number recorded here was 976 ms and it was wrong, which is why
 * this one comes from the daemon rather than from a simulation of it.**
 * `scripts/measure-tick.mjs` timed the host call, the git calls and the disk
 * reads — every reading the plan named — and omitted the plan-store walk the
 * annotation gate needs. Run for real, that walk made a tick cost **10.0-11.5 s**,
 * because `readPlans` reads 172 files and the first daemon asked it once per
 * agent. Reading it once per tick is what brought the tick to the figure above.
 *
 * The lesson is the plan's own: a number nobody ran is a claim. The script is
 * kept because its BREAKDOWN is still the useful part — host 56-62%, git the
 * rest, disk 20 ms of it — but the total belongs to the daemon.
 *
 * **What it costs per agent is not the whole story.** One term is per tick (the
 * plan walk, the machine sample) and one is per agent (the host call, the git
 * reads). At three agents the two are comparable; on a larger fleet the
 * per-agent term dominates, and {@link TICK_INTERVAL_MS} is argued from it.
 */
export const TICK_COST_MS = 3_496;

/** What one tick of the daemon reported. */
export interface TickReport {
  /** When the tick started, epoch milliseconds. */
  startedAt: number;
  /** What it cost, in milliseconds. */
  costMs: number;
  /** How many agents the registry held. */
  agents: number;
  /** What it decided about the agents it supervises. */
  decision: Decision<SuperviseDetail>;
  /**
   * What stopped this tick before it could decide, or `''` when it finished.
   *
   * A tick that could not complete carries the reason here and an EMPTY
   * decision — no writes, no verdicts, nothing half-decided. The next tick
   * re-reads from disk and continues; see {@link tick}.
   */
  incomplete: string;
  /**
   * What it decided about the queue, or null where no queue world was given.
   *
   * **NULL IS *NOBODY ASKED*, NOT *THE QUEUE WAS EMPTY*.** A caller running the
   * supervision half alone gets null; an empty queue gets a decision with no
   * writes. Collapsing them would make a daemon that cannot read the plans
   * indistinguishable from one reading an estate with nothing to hand over.
   */
  handOver: Decision<AssignDetail> | null;
  /**
   * Every registered worktree this tick read, with whether a manifest names it.
   *
   * Absent where the world reads no worktrees or the tick did not complete.
   * The fresh-agent step reads its candidates from here rather than listing
   * the worktrees a second time.
   */
  trees?: readonly RegisteredTreeReadings[];
  /**
   * What the account spent and what this tick spent, or null/absent where
   * nobody read the spend record. Filled by the looping daemon after a tick
   * completes; {@link tick} itself leaves it unset.
   */
  spend?: TickSpend | null;
  /**
   * The earliest wall time a deadline rule can change its answer, from
   * `nextDeadline`. Filled by the looping daemon; absent where nobody asked,
   * `null` where the estate holds no deadline.
   */
  nextDeadline?: NextDeadline | null;
  /**
   * The earliest wall time a rule this tick applied to its own readings changes
   * its answer: a question's next rung, a worker's `Worker bound`, an
   * unheld claim's age and a launch's grace. `null` where none is held; absent
   * where the tick did not complete.
   */
  deadline?: NextDeadline | null;
}

/**
 * What the host account is spending, beside what this supervisor spends.
 *
 * Reported and never acted on: the tick interval does not read it.
 */
export interface TickSpend {
  /**
   * The account's observed rate from the budget record (`plot-host.sh
   * spend-rate`), requests per hour. Null when the record gave no rate: an
   * unreadable record, a missing script, or a window with no span. Null is no
   * evidence, and it never prints as zero.
   */
  accountPerHour: number | null;
  /**
   * This supervisor's rate at each loop's own host calls, keyed by loop name
   * (`tick`, `scan`, `pr-reader`, `issue-reader`) — the calls that loop made,
   * repeated once per its own interval for an hour. One figure per loop,
   * never summed into a single number: the loops run on independent
   * cadences, and a fleetd whose scan alone burns hundreds of requests an
   * hour must not be able to hide behind a calm tick-only figure (#2815).
   * `pr-reader` counts every call made through the PR reader's host slot,
   * which on `github-actions` includes the default-branch CI reads.
   */
  perLoop: Record<string, number>;
}

/**
 * What the tick needs to decide a desk's question escalation — every reading
 * `questionEscalation` takes, supplied as values rather than read inside the
 * domain, matching every other rule in this package.
 */
export interface EscalationWorld {
  /** The desk's marker, or `null` where it holds none. */
  marker(worktree: string): Promise<MarkerReading | null>;
  /** The configured escalation ages, in milliseconds, ascending. */
  ages(): Promise<readonly number[]>;
  /** The rungs already recorded for this desk path and this marker's modification time. */
  recordedRungs(worktree: string, askedAt: string): Promise<ReadonlySet<Rung>>;
  /** The answer record's outcome for this desk and this marker's `askedAt`, or `null` where none exists. */
  recordedOutcome(worktree: string, askedAt: string): Promise<string | null>;
  /**
   * Whether the host merged a PR for this branch.
   *
   * A merged desk's marker is stale by construction — the work it asked about
   * already landed — so a desk this answers `true` for is skipped before its
   * rung is computed. `''` asks nothing and answers `false`: a desk with no
   * branch has no PR to have merged.
   */
  merged(branch: string): Promise<boolean>;
  /** The clock, for the age computation; `Date.now` when omitted. */
  now?(): number;
}

/**
 * What the tick needs to decide which slices have gone idle — every reading
 * {@link sliceIdle} takes, supplied as values rather than read inside the
 * domain, matching every other rule in this package.
 *
 * **NAMED `Reader`, NOT `World`, BECAUSE THE DOMAIN ALREADY OWNS
 * `SliceIdleWorld`.** `rules/slice-idle.ts` exports a same-named interface
 * holding the synchronous VALUES `sliceIdle` reads; this one holds the async
 * GETTERS this file assembles those values from. `EscalationWorld` avoids the
 * same collision because `questionEscalation`'s own reading type is called
 * `QuestionReading` rather than `*World` — there was no second name free here.
 */
export interface SliceIdleReader {
  /** Every open slice PR to judge, with its run-log lines and marker state. */
  readings(): Promise<readonly SliceIdleReading[]>;
  /** When the current fleetd process started, epoch milliseconds. */
  fleetdStartedAt(): Promise<number>;
  /** The configured `Slice idle after` bound, in milliseconds; `null` disables the rule. */
  boundMs(): Promise<number | null>;
  /** Every idle-notify episode already recorded. */
  recordedEpisodes(): Promise<ReadonlySet<string>>;
  /** The clock, for the age computation; `Date.now` when omitted. */
  now?(): number;
}

/**
 * What the tick needs to decide whether fleetd should answer a desk's own
 * question — every reading {@link unblockerDue} takes, supplied as values
 * rather than read inside the domain, matching every other world in this
 * file.
 */
export interface UnblockWorld {
  /** The desk's marker, or `null` where it holds none. */
  marker(worktree: string): Promise<MarkerReading | null>;
  /** Whether the desk's agent can still be trusted to act. */
  deskDead(worktree: string): Promise<DeskDeadAnswer>;
  /** Whether an unblocker run is already live on this desk. */
  liveFixer(worktree: string): Promise<boolean>;
  /** The outcomes already recorded for this desk's `(worktree, askedAt)` key; `null` where the record did not read. */
  recordedOutcomes(worktree: string, askedAt: string): Promise<readonly string[] | null>;
  /** How many `started` rows this desk's whole answer record already holds, any question; `null` where the record did not read. */
  startedCount(worktree: string): Promise<number | null>;
  /** The `Correction budget` config value — the most `started` rows a desk may ever reach. */
  answerCap(): Promise<number>;
}

/** What a daemon needs to run one tick. */
export interface TickOptions {
  /** The registry's manifests, re-read at the start of every tick. */
  registry(): Promise<readonly AgentEntry[]>;
  /** What to read the estate through. */
  world: SupervisorWorld;
  /**
   * What to read the QUEUE through, or absent to run supervision alone.
   *
   * A second world rather than more members on the first, because the two ask
   * about different things: the supervisor reads what each registered agent
   * LEFT BEHIND, and the queue reads what the plans have WAITING. A tick that
   * cannot reach the plans still supervises every desk.
   */
  queue?: QueueWorld;
  /** How many agents one tick may act on; 0 for no bound. */
  max?: number;
  /**
   * How large the fleet may grow, what the machine says, and the desks this
   * tick is willing to cut — or absent to decide nothing about the fleet's size.
   *
   * **READ ONCE PER TICK, LIKE EVERY OTHER READING.** A cap that changed
   * between the queue read and the decision would let one tick match against a
   * fleet it then sized differently.
   *
   * **ASKED, NOT HELD.** It is a function rather than a value so a tick reads
   * the operator's current cap and the machine's current load; a value captured
   * at daemon start would make a control the board writes take effect only on
   * restart.
   */
  fleet?(): Promise<FleetCap>;
  /**
   * What to read a desk's question escalation through, or absent to decide
   * nothing about it.
   *
   * **A THIRD WORLD, FOR THE SAME REASON `queue` IS A SECOND ONE.** The
   * supervisor reads what each agent LEFT BEHIND and the queue reads what the
   * plans have WAITING; this reads what a desk's MARKER says and how old it
   * is — a third question, about a population `supervise` does not decide
   * from (`left` included).
   */
  escalation?: EscalationWorld;
  /**
   * What to read which slices have gone idle through, or absent to decide
   * nothing about it.
   *
   * **A FOURTH WORLD, FOR THE SAME REASON `escalation` IS A THIRD ONE.** This
   * reads a slice PR's own open-slice population and its run-log lines — a
   * fourth question, independent of what any agent LEFT BEHIND, what the
   * plans have WAITING, or a desk's marker age.
   */
  idle?: SliceIdleReader;
  /**
   * What to read whether fleetd should answer a desk's own question through,
   * or absent to decide nothing about it.
   *
   * **A FIFTH WORLD, FOR THE SAME REASON `idle` IS A FOURTH ONE.** This reads
   * an untagged marker, the desk's liveness, whether a fixer already runs
   * there, and the record — a fifth question, independent of the other four.
   */
  unblock?: UnblockWorld;
  /** The `Worker bound` in milliseconds, or absent to hold no worker deadline. */
  workerBoundMs?(): Promise<number>;
  /** The clock, so a test can hold one. */
  now?(): number;
}

/**
 * Runs ONE tick: re-read the registry, decide, and report.
 *
 * **IT PERFORMS NOTHING.** The decision it returns names every write and makes
 * none, which is the same property every other workflow in this repo has and is
 * what lets a daemon be dry-run against the live estate with no risk at all.
 * The caller applies the writes.
 *
 * **It holds nothing between calls, and that was measured rather than argued.**
 * The registry is re-read at the top of every tick and the previous tick's
 * decision is not consulted. Verified 2026-09-04 against this estate: a looping
 * daemon was `kill -9`ed two seconds into a 3.4 s tick — its log shows the tick
 * never finished — and the next whole tick reached the identical decision,
 * `agents=3 left=3 reap=0 correct=0 person=0 defer=0`. No state file was
 * written, because none is needed.
 *
 * **A TICK THAT CANNOT COMPLETE REPORTS AND DOES NOT THROW.** Every reading is
 * a call to a machine that can refuse — a registry directory removed mid-pass,
 * a git that will not fork, a host adapter that rejects rather than answering
 * `!ok`. Before this, any one of them escaped `tick` and ended the loop in
 * `run`, so the OS supervisor's restart was the ONLY recovery from a reading
 * that would have succeeded a minute later.
 *
 * So the failure becomes a value: {@link TickReport.incomplete} names what
 * stopped it, the decision is empty, and the loop takes its next tick. There is
 * **no journal, no lock file and no resume path**, because there is nothing to
 * resume — the next tick re-reads the registry and the desks from disk, which
 * is what it does after a `kill -9` too. Recovery and normal operation are the
 * same code path, and that is the whole reason the statelessness is worth
 * keeping.
 *
 * @param options - what to read, and the bound.
 * @returns what this tick read and what it decided, or why it could not.
 */
export const tick = async (options: TickOptions): Promise<TickReport> => {
  const now = options.now ?? Date.now;
  const startedAt = now();
  try {
    const entries = await options.registry();
    const readings = await readTick(entries, options.world);
    const supervised = supervise(readings, { max: options.max ?? 0 });

    // THE ESCALATION PASS RUNS AFTER `supervise`, FOR EVERY DESK IT READ —
    // `left` included. THE MARKER IS THE READING, NOT THE LOOP: a live free
    // loop, a dead loop and an ended loop all reach this pass the same way,
    // because `supervise`'s own verdict says nothing about a question's age.
    // Placing this inside the `needs-a-person` arm would miss exactly the
    // 2026-10-05 case — a live loop that went free after asking.
    const questions =
      options.escalation === undefined
        ? null
        : await escalationWrites(escalationDesks(supervised.detail.agents, readings.trees ?? []), options.escalation);
    const escalated = questions === null ? supervised : { ...supervised, writes: [...supervised.writes, ...questions.writes] };

    // THE IDLE PASS RUNS BESIDE THE ESCALATION PASS, OVER A DIFFERENT
    // POPULATION. It judges open slice PRs rather than registered desks, so it
    // takes its own world rather than reusing `escalationDesks`' reading of
    // `supervised.detail.agents`.
    const idled =
      options.idle === undefined
        ? escalated
        : { ...escalated, writes: [...escalated.writes, ...(await idleNotifyWrites(options.idle))] };

    // THE UNBLOCK PASS RUNS BESIDE ESCALATION AND IDLE, OVER THE SAME DESK
    // POPULATION ESCALATION READS. It decides nothing the other two decide —
    // an untagged marker on a waiting desk with no fixer and no record — and
    // it SPAWNS NOTHING: the write only names the desk, and a separate
    // applier reaches the record port and the `AgentRun` connector.
    const decision =
      options.unblock === undefined
        ? idled
        : { ...idled, writes: [...idled.writes, ...(await unblockWrites(
            escalationDesks(supervised.detail.agents, readings.trees ?? []),
            options.unblock,
          ))] };

    // THE HAND-OVER RUNS AFTER SUPERVISION, WITHIN ONE TICK, and the order is
    // load-bearing: supervision is what frees an agent, by reaping a finished
    // desk or by marking a spent one for a person. Matching first would hand
    // work against a fleet reading taken before this tick's own corrections.
    //
    // BOTH HALVES READ THE SAME REGISTRY LIST. A second read between them would
    // let one tick supervise one set of agents and hand work to another.
    //
    // THE FLEET CAP IS ASKED HERE AND NOWHERE ELSE IN THE TICK, so the size
    // decision reads the same estate the match did. A tick with no `fleet`
    // starts nothing and reports `scaling: null` — *nobody asked*, which is
    // what an operator running the supervision half alone gets.
    //
    // THE CAP IS ASKED ONLY WHEN THE QUEUE HOLDS A STARTABLE SLICE. The pass
    // runs once without it; `assign` is pure, so a second pass over the same
    // readings with the cap costs nothing but the cap's own reading — and that
    // reading includes the machine's five forks. A tick whose queue holds no
    // slice waiting for an agent starts nothing and measures nothing, and
    // reports `scaling: null`, as it does when nobody asked.
    let handOver: Decision<AssignDetail> | null = null;
    let queueDeadline: NextDeadline | null = null;
    if (options.queue !== undefined) {
      const queueReadings = await readQueue(entries, options.queue);
      queueDeadline = queueReadings.deadline ?? null;
      const max = options.max ?? 0;
      handOver = assign(queueReadings, { max });
      if (options.fleet !== undefined && startableSlices(handOver.detail.held) > 0) {
        handOver = assign(queueReadings, { max, fleet: await options.fleet() });
      }
    }

    // A WORKER PAST `Worker bound` FROM ITS START reads `dead` where its token is held by a stray holder.
    const workerStartedAt = entries.map((entry) => Date.parse(entry.startedAt)).filter((at) => !Number.isNaN(at));
    const workerDeadline =
      options.workerBoundMs === undefined || workerStartedAt.length === 0
        ? null
        : nextDeadline({ workerStartedAt }, { workerBoundMs: await options.workerBoundMs() }, now());

    return {
      startedAt,
      costMs: now() - startedAt,
      agents: entries.length,
      decision,
      handOver,
      ...(readings.trees === undefined ? {} : { trees: readings.trees }),
      incomplete: '',
      deadline: earliestDeadline([questions?.deadline, workerDeadline, queueDeadline]),
    };
  } catch (error) {
    // THE AGENT COUNT IS ZERO RATHER THAN A GUESS. A tick that failed reading
    // the registry never learnt the count, and one that failed after it would
    // report a number no verdict was reached about — which reads like a tick
    // that decided to leave every agent alone.
    //
    // AND `handOver` IS NULL, WHICH ITS OWN CONTRACT ALREADY SPELLS: null is
    // *nobody asked*. A tick that threw never reached the queue, so it did not
    // ask — an empty decision here would claim it looked and found nothing.
    return {
      startedAt,
      costMs: now() - startedAt,
      agents: 0,
      decision: emptyDecision(),
      handOver: null,
      incomplete: reasonFor(error),
    };
  }
};

/** A desk the escalation pass reads a marker from. */
interface EscalationDesk {
  worktree: string;
  branch: string;
}

/**
 * Every desk the escalation pass reads: each desk `supervise` read, then
 * each manifest-less desk {@link freshAgentCandidateTrees} names that no
 * registry entry already covers.
 *
 * The second group is where the fresh-agent step writes its
 * `PLOT-BLOCKED.md` markers; without it `Notify command` never fires for them.
 *
 * @param agents - every desk `supervise` decided about, in registry order.
 * @param trees - every worktree this tick read.
 * @returns the desks, registry desks first, each worktree once.
 */
export const escalationDesks = (
  agents: readonly EscalationDesk[],
  trees: readonly RegisteredTreeReadings[],
): readonly EscalationDesk[] => {
  const seen = new Set(agents.map((agent) => agent.worktree));
  const unregistered = freshAgentCandidateTrees(trees)
    .filter((tree) => !seen.has(tree.path))
    .map((tree) => ({ worktree: tree.path, branch: tree.branch }));
  return [...agents, ...unregistered];
};

/** What the escalation pass decided: its writes, and when a question it read reaches its next rung. */
interface EscalationPass {
  writes: readonly NotifyWrite[];
  deadline: NextDeadline | null;
}

/**
 * One `notify` write per desk whose question reached a new rung, for every
 * desk {@link escalationDesks} names, and the earliest next rung of a question
 * this pass read and did not skip.
 *
 * **THE DOMAIN TAKES READINGS AS VALUES.** This is where the marker, the
 * config and the TSV are read; `questionEscalation` itself imports no port and
 * awaits nothing. A `listed` rung produces no write: that rung is the board's
 * own, and the `Notifier` port is never reached for it.
 *
 * @param agents - every desk to read, from {@link escalationDesks}.
 * @param world - what to read the marker, the config and the record through.
 * @returns one `notify` write per desk whose rung is new, and the next rung's
 *   deadline; a desk whose answer record reads `started` gets neither —
 *   fleetd is already working it.
 */
const escalationWrites = async (
  agents: readonly EscalationDesk[],
  world: EscalationWorld,
): Promise<EscalationPass> => {
  const now = world.now ?? Date.now;
  const ages = await world.ages();
  const writes: NotifyWrite[] = [];
  const askedAt: number[] = [];
  for (const agent of agents) {
    const marker = await world.marker(agent.worktree);
    if (marker === null) continue;
    // A MERGED DESK'S MARKER IS STALE BY CONSTRUCTION — the work it asked
    // about already landed. Read AFTER the marker, so a desk with no question
    // costs no host call at all, and read from the tick's own merge memo
    // (`EscalationWorld.merged`'s caller), never a second unmemoized one.
    if (await world.merged(agent.branch)) continue;
    const recordedRungs = await world.recordedRungs(agent.worktree, marker.askedAt);
    const recordedOutcome = await world.recordedOutcome(agent.worktree, marker.askedAt);
    const ageMs = now() - new Date(marker.askedAt).getTime();
    const result = questionEscalation({ marker, ageMs, ages, recordedRungs, recordedOutcome });
    if (recordedOutcome !== 'started') askedAt.push(new Date(marker.askedAt).getTime());
    if (!result.isNew || result.rung === null || result.rung === 'listed') continue;
    writes.push({
      kind: 'notify',
      worktree: agent.worktree,
      askedAt: marker.askedAt,
      rung: result.rung,
      message: escalationMessage(agent.branch, marker.firstLine, result.rung, ageMs),
    });
  }
  return {
    writes,
    deadline: nextDeadline({ questionAskedAt: askedAt.filter((at) => !Number.isNaN(at)) }, { questionEscalationMs: ages }, now()),
  };
};

/**
 * One `unblock` write per desk {@link unblockerDue} says fleetd should
 * answer — every desk {@link escalationDesks} names, the same population
 * the escalation pass reads.
 *
 * **THE DOMAIN TAKES READINGS AS VALUES**, same as {@link escalationWrites}:
 * every getter on `world` is awaited here before `unblockerDue` is called,
 * and the rule itself imports no port and awaits nothing.
 *
 * **THIS PASS SPAWNS NOTHING.** A desk `unblockerDue` says `start: true` for
 * gets one write naming the worktree, the branch and the marker's own
 * `askedAt` — no answer, no question copy. The applier re-reads the marker
 * before acting, so this write carries nothing that could go stale between
 * the tick that found it and the applier that acts on it.
 *
 * **AT MOST ONE RUN WRITE, ACROSS THE WHOLE FLEET.** `liveFixer` already
 * answers *is an unblocker running on this desk*, and a `started` row with no
 * terminal follow-up is exactly the desk where that process has not yet
 * ended — so checking it over every candidate, not just the one being
 * decided, is the fleet-wide *is any unblocker running anywhere* signal, with
 * no new reading. A live run anywhere stops this pass from emitting any RUN
 * write at all; otherwise every desk `unblockerDue` admits with `start: true`
 * is a candidate, and only the one whose marker is OLDEST gets a write — the
 * others wait for a later tick, once this run's record row makes them
 * `liveFixer`-true or terminal.
 *
 * **AN `answer-cap` REFUSAL STILL WRITES, AND IS NEVER LIMITED TO ONE.**
 * Unlike every other `unblockerDue` refusal, `answer-cap` spawns nothing — it
 * only records `escalated answer-cap` — so it competes for neither the
 * one-run-in-flight gate nor the oldest-marker pick: every desk refused
 * `answer-cap` this tick gets its own tagged write, applied alongside, or
 * instead of, the one admitted run.
 *
 * @param agents - every desk to read, from {@link escalationDesks}.
 * @param world - what to read the marker, the desk's liveness, the live
 *   fixer, the record and the answer cap through.
 * @returns every `answer-cap` write this tick found, plus zero or one `unblock`
 *   run write — the oldest-marker desk due for an answer, or none when a run
 *   is already live anywhere in the fleet.
 */
const unblockWrites = async (
  agents: readonly EscalationDesk[],
  world: UnblockWorld,
): Promise<readonly UnblockWrite[]> => {
  const answerCap = await world.answerCap();
  const capped: UnblockWrite[] = [];
  const candidates: { worktree: string; branch: string; askedAt: string }[] = [];
  let liveRunSeen = false;
  for (const agent of agents) {
    const marker = await world.marker(agent.worktree);
    if (marker === null) continue;
    const liveFixer = await world.liveFixer(agent.worktree);
    if (liveFixer) liveRunSeen = true;
    const deskDeadAnswer = await world.deskDead(agent.worktree);
    const recordedOutcomes = await world.recordedOutcomes(agent.worktree, marker.askedAt);
    const startedCount = await world.startedCount(agent.worktree);
    const result = unblockerDue({ marker, deskDead: deskDeadAnswer, liveFixer, recordedOutcomes, startedCount, answerCap });
    if (result.start) {
      candidates.push({ worktree: agent.worktree, branch: agent.branch, askedAt: marker.askedAt });
    } else if (result.why === 'answer-cap') {
      capped.push({ kind: 'unblock', worktree: agent.worktree, branch: agent.branch, askedAt: marker.askedAt, refused: 'answer-cap' });
    }
  }
  if (liveRunSeen || candidates.length === 0) return capped;
  const oldest = candidates.reduce((a, b) => (a.askedAt <= b.askedAt ? a : b));
  return [...capped, { kind: 'unblock', worktree: oldest.worktree, branch: oldest.branch, askedAt: oldest.askedAt }];
};

/**
 * The message a `notify` write sends — the branch, the question and how long
 * it has waited, one line a person can act on without opening the board.
 *
 * @param branch - the branch the desk holds.
 * @param question - the marker's first line.
 * @param rung - the rung reached.
 * @param ageMs - how old the marker is.
 * @returns the message text.
 */
const escalationMessage = (branch: string, question: string, rung: Rung, ageMs: number): string => {
  const minutes = Math.round(ageMs / 60_000);
  return `plot: ${branch} has been waiting on you for ${minutes}m (${rung}) — ${question}`;
};

/**
 * One `idle-notify` write per slice {@link sliceIdle} marks idle with a new
 * episode.
 *
 * **THE DOMAIN TAKES READINGS AS VALUES.** Every getter on `reader` is
 * awaited here, once, before `sliceIdle` itself is called a single time —
 * the rule still imports no port and awaits nothing.
 *
 * @param reader - what to read the open slice PRs, fleetd's start, the bound
 *   and the recorded episodes through.
 * @returns one `idle-notify` write per slice whose idle episode is new.
 */
const idleNotifyWrites = async (reader: SliceIdleReader): Promise<readonly IdleNotifyWrite[]> => {
  const [slices, fleetdStartedAt, boundMs, recordedEpisodes] = await Promise.all([
    reader.readings(),
    reader.fleetdStartedAt(),
    reader.boundMs(),
    reader.recordedEpisodes(),
  ]);
  const verdicts = sliceIdle({
    slices,
    fleetdStartedAt,
    boundMs,
    recordedEpisodes,
    ...(reader.now === undefined ? {} : { now: reader.now }),
  });
  return verdicts
    .filter((verdict) => verdict.idle && verdict.isNew)
    .map((verdict) => ({
      kind: 'idle-notify',
      branch: verdict.branch,
      episodeStart: verdict.episodeStart,
      message: idleMessage(verdict.branch),
    }));
};

/**
 * The message an `idle-notify` write sends — the branch and nothing else a
 * person must look up before deciding whether to act.
 *
 * @param branch - the slice's branch.
 * @returns the message text.
 */
const idleMessage = (branch: string): string =>
  `plot: ${branch} has gone idle — no dispatch, correction or fresh-agent step has moved it`;

/**
 * The decision an incomplete tick carries: no writes, no verdicts.
 *
 * Built here rather than taken from a partial `supervise` run, because a
 * partial run's verdicts were reached on readings the tick could not finish
 * taking. An empty decision says *nothing was decided*, which is true; a
 * truncated one would say *these agents were judged*, which is not.
 *
 * @returns a decision naming no write and no agent.
 */
const emptyDecision = (): Decision<SuperviseDetail> => ({
  outcome: 'decided',
  workflow: 'supervise',
  writes: [],
  detail: {
    agents: [],
    left: [],
    reaping: [],
    correcting: [],
    needingAPerson: [],
    deferred: [],
    unclaimed: [],
  },
});

/**
 * What to call the thing that stopped a tick.
 *
 * One line, because it goes into a log a person scans rather than a report they
 * open. A thrown non-Error is stringified rather than dropped: a rejection with
 * a string in it is still the reason.
 *
 * @param error - whatever was thrown.
 * @returns the reason, on one line and never empty.
 */
const reasonFor = (error: unknown): string => {
  const text = error instanceof Error ? error.message : String(error);
  const line = text.split('\n')[0]?.trim() ?? '';
  return line === '' ? 'the reading failed and said nothing' : line;
};

/**
 * One line of report per tick, for a log a person reads.
 *
 * Written as counts rather than as a list: a tick over a quiet estate is the
 * common case and a line naming five zeros is what makes an unquiet one
 * visible. The branches themselves are in the decision.
 *
 * **An incomplete tick gets a DIFFERENT line, not a line of zeros.** The counts
 * of a tick that decided nothing and the counts of a tick that could not decide
 * are identical, and they mean opposite things: one is a quiet estate, the
 * other is a supervisor that is not supervising. The word `incomplete` and the
 * reason are what a person greps for, and what says the next tick is the
 * recovery.
 *
 * @param report - what the tick decided, or why it could not.
 * @returns the line, without its newline.
 */
export const tickLine = (report: TickReport): string => {
  if (report.incomplete !== '') {
    return [
      'plot-fleetd tick incomplete',
      `reason=${JSON.stringify(report.incomplete)}`,
      `cost=${report.costMs}ms`,
      'next=re-reads',
    ].join(' ');
  }
  const detail = report.decision.detail;
  const fields = [
    `plot-fleetd tick agents=${report.agents}`,
    `left=${detail.left.length}`,
    `reap=${detail.reaping.length}`,
    `correct=${detail.correcting.length}`,
    `person=${detail.needingAPerson.length}`,
    `defer=${detail.deferred.length}`,
  ];

  // THE QUEUE'S FIELDS ARE OMITTED WHEN NOBODY ASKED, rather than printed as
  // zeros. `held=0 handed=0` on a tick that never read the plans says the
  // estate has nothing waiting, which is a claim this tick did not measure.
  if (report.handOver !== null) {
    const queue = report.handOver.detail;
    fields.push(
      `handed=${queue.assignments.length}`,
      // `held=`, NOT `queued=`. It counts slices that were REFUSED, each with
      // a reason; a reader of `queued=480` concludes 480 slices are waiting
      // their turn, when it means 480 nothing would take. That misreading cost
      // an afternoon on 2026-09-06, and every slice dispatched that day was
      // assigned by hand because of it.
      `held=${queue.held.length}`,
      `idle=${queue.idle.length}`,
    );
    // THE HOLDS ARE COUNTED ON THE SUMMARY LINE, because this line is what a
    // person reads on a running daemon and what the log carries. EVERY key
    // prints every time a queue was read, so a zero is a measurement — the
    // difference between *nothing was ready* and *something is wrong*, which
    // `handed=0` alone could never say. The keys are `QUEUE_HOLDS`' own, so a
    // hold added there prints here without being named twice.
    const counts = holdCounts(queue.held);
    for (const hold of QUEUE_HOLDS) fields.push(`${hold}=${counts[hold]}`);
    // HOW FULLY THE HOST ANSWERED *WHICH BRANCHES MERGED*, which is the cause
    // behind every `merge-unknown=` and `prior-unknown=` above it. Under HTTP
    // 429 the supervisor held 36 slices and this line named no refusal, so the
    // rate limit was found by reading a Bitbucket dashboard (#1094).
    //
    // IT IS CONSTANT WHERE A QUEUE WAS READ, `whole` included, so a missing key
    // is a version difference rather than a silence — the rule the hold counts
    // follow. `unaskable` is a listing that failed and `partial` one that
    // answered and left a refusal behind: a partial set's rows may be
    // incomplete, an unaskable set has none.
    //
    // TESTED LOOSELY, BECAUSE RENDERING MUST BE TOTAL. The field is declared
    // non-optional, and a report assembled by hand can still omit it — a log
    // writer that throws takes down the tick that was reporting the problem.
    //
    // A WHOLE READ NAMES ITS PATH, and a plain one its reason, so the line says
    // which read bought the answer: `whole(delta)`, `whole(aged)`,
    // `whole(store)` or `whole(plain(<reason>))`. `store=`, `since=` and `req=`
    // follow on every tick that read a merged set; `since=` only where a delta
    // was asked. A hand-built report that omits them prints the old form.
    if (queue.mergedSet != null) {
      const { state, kind, path, plainReason, storeComplete, since, requests } = queue.mergedSet;
      const pathWord = path === 'plain' ? (plainReason === undefined ? null : `plain(${plainReason})`) : (path ?? null);
      const cause = state === 'whole' && pathWord !== null ? pathWord : kind;
      fields.push(`merged-set=${cause === null ? state : `${state}(${cause})`}`);
      if (storeComplete !== undefined)
        fields.push(`store=${storeComplete === 'none' ? 'none' : storeComplete ? 'complete' : 'incomplete'}`);
      if (typeof since === 'string') fields.push(`since=${since}`);
      if (typeof requests === 'number') fields.push(`req=${requests}`);
    }
    // `started=` IS OMITTED WHEN NOBODY ASKED TO SCALE, the same rule the three
    // fields above follow: `started=0` on a tick that never read a cap claims
    // the fleet was already the size it should be, which is a claim this tick
    // did not measure.
    if (queue.scaling !== null) fields.push(`started=${queue.scaling.start}`);
    // `orphaned-claims=` IS OMITTED WHEN NOBODY ASKED, the same rule every
    // queue field above follows: it answers a DIFFERENT question from every
    // hold above it — those are about branches still IN the queue, and a claim
    // ref is a branch `planQueue`'s own `claimed.has` test already took OUT of
    // it. Zero is a measurement once asked.
    //
    // TESTED LOOSELY, LIKE `mergedSet` ABOVE: the field is declared
    // non-optional, and a report assembled by hand can still omit it.
    if (queue.orphanedClaims != null) fields.push(`orphaned-claims=${queue.orphanedClaims.length}`);
  }

  // `unclaimed=` IS OMITTED AT ZERO, and it is the one field here that is. The
  // others print a zero because a zero is a measurement about agents the tick
  // supervised; this counts a population that SHOULD be empty, so on a healthy
  // estate the honest line is silence. A daemon printing `unclaimed=0` sixty
  // times an hour is a field a person stops reading, and the finding exists to
  // be noticed the once it is not zero.
  if (detail.unclaimed.length > 0) fields.push(`unclaimed=${detail.unclaimed.length}`);

  fields.push(`cost=${report.costMs}ms`);

  // THE SPEND FIELDS COME AFTER `cost=`, so every field an earlier tick printed
  // keeps its place and a log stays comparable across the change. They are
  // omitted where nobody read the spend record, the rule the queue fields
  // follow. `account=unread` is not `account=0/hr`: an unreadable record says
  // nothing about the account, and a zero would claim it is idle.
  //
  // `account=` is a different fact from `merge-unknown=`. The hold says the host
  // did not answer this tick; the rate says how much the account is spending.
  if (report.spend) {
    const { accountPerHour, perLoop } = report.spend;
    fields.push(accountPerHour === null ? 'account=unread' : `account=${Math.round(accountPerHour)}/hr`);
    for (const [loop, perHour] of Object.entries(perLoop)) fields.push(`${loop}=${Math.round(perHour)}/hr`);
  }
  // `next-deadline=` IS OMITTED WHERE NOBODY ASKED, and reads `none` where the
  // estate holds no deadline: the rule that owns the earliest one and the wall
  // time it changes its answer, ISO 8601 in UTC.
  if (report.nextDeadline !== undefined) {
    fields.push(
      report.nextDeadline === null
        ? 'next-deadline=none'
        : `next-deadline=${report.nextDeadline.rule}@${new Date(report.nextDeadline.at).toISOString()}`,
    );
  }
  return fields.join(' ');
};

/**
 * The unclaimed worktrees, named one per line for a person to act on.
 *
 * **SEPARATE FROM {@link tickLine} BECAUSE IT IS A DIFFERENT KIND OF OUTPUT.**
 * That line is one row per tick, counts only, written every minute; this is a
 * list a person reads once and then does something about. Folding paths into
 * the summary line would put twelve absolute paths into a log row nobody can
 * scan.
 *
 * **NOTHING IS PRINTED WHEN NOTHING IS CARRIED**, which is the plan's own
 * done-when: an estate where every worktree is dispatched reports zero, and the
 * shape a quiet estate takes here is no output at all.
 *
 * **EVERY LINE IS A SENTENCE OR A COMMAND, NEVER AN ACTION.** The clean ones
 * carry the `git worktree remove` a person types; the dirty ones carry no
 * command at all, and that absence is the finding — the supervisor cannot know
 * why a directory holds uncommitted work, so it says what it measured and
 * stops. It is the reaper's own refusal, applied to a population the reaper
 * never sees.
 *
 * @param report - what the tick decided.
 * @returns the report's lines, without their newlines; empty when nothing is
 *   unclaimed.
 */
export const unclaimedLines = (report: TickReport): string[] => {
  const findings = report.decision.detail.unclaimed;
  if (findings.length === 0) return [];
  return [
    `plot-fleetd ${unclaimedNotice(findings)}`,
    ...findings.map((finding) => {
      const held = finding.branch === '' ? 'detached' : finding.branch;
      const dirt =
        finding.disposition === 'read-it'
          ? ` — ${finding.dirtyCount} uncommitted, read it before removing it`
          : '';
      const command = finding.command === '' ? '' : ` — ${finding.command}`;
      return `  ${finding.path} (${held})${dirt}${command}`;
    }),
  ];
};

/**
 * A desk whose worker ended, no manifest names it, and some plan claims its
 * branch — the ONE population {@link endingAction} can answer about for a
 * fresh-session ending, and the one neither `supervise` nor {@link unclaimedTrees} sees.
 *
 * **WHY NEITHER EXISTING READING NAMES THIS DESK.** `supervise` reads the
 * REGISTRY, and the exit trap that runs on every ending already removed this
 * desk's manifest — so it is not in the registry's list at all. `isUnclaimedTree`
 * reads every registered worktree and excludes any whose branch a plan names,
 * precisely because a plan-named branch is somebody's work even with no
 * manifest — which is exactly this desk's shape. Both readings are right for
 * the population they describe; this is a third population neither one was
 * built to see.
 *
 * **THE JOIN IS: unregistered, plan-named, not the main checkout.** That is
 * `RegisteredTreeReadings` itself, minus `isUnclaimedTree`'s own filter —
 * `!registered && !isMain && planNamed` rather than `!planNamed`.
 */
export const freshAgentCandidateTrees = (
  trees: readonly RegisteredTreeReadings[],
): readonly RegisteredTreeReadings[] =>
  trees.filter((tree) => !tree.isMain && !tree.registered && tree.planNamed);

/** What one tick read of one fresh-agent candidate desk, before deciding. */
export interface FreshAgentCandidateReadings {
  /** The plan that names the branch, as its file name without `.md`; `''` where unread. */
  plan: string;
  /** The branch the desk holds. */
  branch: string;
  /** The desk, absolute. */
  worktree: string;
  /** The desk's own ending reason, or `null` where none was written or it could not be read. */
  ending: EndingReason | null;
  /**
   * The assignment a take-up refused because the desk held unlanded work, as
   * the ending recorded it; `''` for every other ending, and for an
   * after-prompt `holding-work` ending.
   */
  refusedAssignment: string;
  /** `PLOT-CORRECTION.md`'s text, verbatim; `''` where it could not be read. */
  correctionsText: string;
  /** The failing run's URL and conclusion, parsed from the ending's own `detail`. */
  runUrl: string;
  conclusion: string;
  /** The ending's own `detail`, verbatim — what {@link needsPersonMarker} reads for `checks-unanswered`. */
  detail: string;
  /** How many fresh sessions this slice already had. */
  priorFreshSessions: number;
  /**
   * Whether the desk already carries a `PLOT-BLOCKED*` marker.
   *
   * **THE MARKER, NOT THE DECLARATION.** `questionEscalation` reads the
   * marker file, and the marker file is what a repeat write must not
   * overwrite — a declaration saying `blocked` answers a different question
   * (`supervise`'s own `isBlocked`, for a desk a manifest still names) and a
   * desk here has none. Reading the declaration for this field would miss a
   * marker written with no declaration, and the no-overwrite guard this
   * reading feeds would then double-write it.
   */
  escalated: boolean;
  /** When the ending file was written, ISO-8601; `''` where it could not be read. */
  endingAt: string;
  /**
   * Whether `.plot/state/ending-asks.tsv` already holds this plan, branch and
   * `endingAt`; `false` where the record or the ending time could not be read.
   */
  endingAsked: boolean;
  /**
   * Whether the host merged a PR for the branch. Asked only for an ending in
   * `NEEDS_PERSON_ENDINGS` or a `bound`/`unreadable`/`quiet` ending that no
   * ask names yet; `'unanswerable'` for every other desk and wherever the
   * host gave no answer.
   */
  prMerged: PrMergedReading;
  /**
   * Every dirty path `Trees.dirtyPaths` read for this desk, or `null` where
   * the read failed. Read for every candidate, though only an after-prompt
   * `holding-work` decision's composed answer uses it — the same way every
   * other field here is a reading taken once per candidate rather than only
   * where the verdict is known to need it.
   */
  heldFiles: readonly string[] | null;
  /**
   * Whether the desk's checkout holds a commit no remote-tracking ref holds.
   * Asked only for an after-prompt `holding-work` ending no person was asked
   * about, whose PR merged and whose tree is clean — the one case
   * {@link endingAction} reads it for; `'unanswerable'` for every other desk.
   */
  unpushedCommits: UnpushedReading;
  /**
   * Whether the branch holds a commit beyond its claim. Asked only for a
   * `bound`/`unreadable`/`quiet` ending no person was asked about, which is
   * the one case in this population {@link endingAction} reads it for;
   * `'unanswerable'` for every other desk.
   */
  commitBeyondClaim: CommitReading;
  /**
   * Whether an open PR still carries the branch. Asked only for a
   * `bound`/`unreadable`/`quiet` ending no person was asked about, the same reasoning as
   * {@link FreshAgentCandidateReadings.commitBeyondClaim}; `'unanswerable'`
   * for every other desk.
   */
  prOpen: PrOpenReading;
  /** Whether a person or an amendment run holds the branch; `true` where the hold could not be read. */
  editHeld: boolean;
  /**
   * Whether a dirty path changed after the ending file was written, from
   * {@link editedAfterEndingReading}. Read for an after-prompt or take-up
   * `holding-work` and a `bound`/`unreadable`/`quiet` ending; `false` for
   * every other desk, where {@link endingAction} does not read it.
   */
  editedAfterEnding: boolean | 'unanswerable';
  /**
   * Whether the desk's own records say this ending closed a free wait rather
   * than a slice (#1917) — {@link freeWaitEnded}'s own signature, or a sealed
   * `ok` declaration left by the slice this desk held before the wait began.
   * Read for every desk from two file reads already on this path; always a
   * plain boolean here, never `'unanswerable'`, because both signals this
   * composes are themselves plain booleans.
   */
  freeWait: boolean;
}

/** `PLOT-CORRECTION.md`'s filename — the desk's own account of every attempt. */
const CORRECTION_FILENAME = 'PLOT-CORRECTION.md';

/**
 * Pulls the failing run's URL and conclusion out of an ending's `detail`.
 *
 * The shell writes the detail for a spent budget as "the build failed on each
 * of N corrections; the last was: <the monitor's evidence>", and the monitor's
 * evidence is "the run at <url> for <sha> concluded <conclusion>"
 * (`build_says_failed`, `plot-worker-loop.sh:1693`). This parses that sentence.
 * A change to the monitor's wording makes it answer empty strings.
 *
 * @param detail - the ending's `detail` field, verbatim.
 * @returns the run's URL and what it concluded, or `''` for either where the
 *   sentence does not hold them.
 */
export const runFromEndingDetail = (detail: string): { runUrl: string; conclusion: string } => {
  const url = /the run at (\S+) for/.exec(detail)?.[1] ?? '';
  const conclusion = /concluded (.+)$/.exec(detail)?.[1]?.trim() ?? '';
  return { runUrl: url, conclusion };
};

/** `.plot-worker.exit`'s filename — the exit code the worker's wrapper records. */
export const EXIT_FILENAME = '.plot-worker.exit';

/** One ending {@link killedWorkerEndings} found a desk owes. */
export interface KilledWorkerEnding {
  /** The desk, absolute. */
  worktree: string;
  /** The ending the tick writes to the desk. */
  ending: Ending;
}

/** The reads {@link killedWorkerEndings} takes beyond a desk's files: the dead-desk, git and host asks of the exit-0 arm. */
export interface KilledWorkerReads {
  /** {@link deskDead}'s answer for a desk. */
  deskDead: (worktree: string) => Promise<DeskDeadAnswer>;
  /** Whether a desk's branch holds a commit beyond its claim; keyed by worktree. */
  commitBeyondClaim: (worktree: string) => Promise<CommitReading>;
  /** The host's pull request for a branch in any state: `null` for none, a failed result where the host gave no answer. */
  prState: (branch: string) => Promise<PortResult<Pr | null>>;
  /**
   * Launches whose branch the host answered with a pull request, keyed by
   * {@link launchKey}. The caller keeps it across ticks; the arm adds a key
   * on an OPEN, MERGED or CLOSED answer and never on a failed one.
   */
  hasPr: Set<string>;
}

/** The key a launch is remembered by: the desk and the verbatim text of its `.plot-worker.pid`. */
export const launchKey = (worktree: string, pidText: string): string => `${worktree}\t${pidText.trim()}`;

/**
 * The endings this tick writes for candidate desks whose worker wrote none,
 * from {@link killedWorkerEnding}.
 *
 * Reads each desk's ending file, exit record and launch record, and asks
 * `loopAlive` only for a desk whose ending file is absent. For an exit of 0
 * or no exit record, it asks `deskDead`, `commitBeyondClaim` and `prState`
 * in that order, only for a desk that passed every earlier reading, and
 * stops at the first reading that composes nothing. A desk without a launch
 * record triggers none of the three asks, and neither does a launch the host
 * already answered with a pull request.
 *
 * @param candidates - the desks {@link freshAgentCandidateTrees} named.
 * @param deskFile - reads one file from a desk, or null where it is not there.
 * @param loopAlive - whether a live loop holds the desk.
 * @param reads - the dead-desk, git and host asks.
 * @returns one entry per desk that owes an ending, in the order given.
 */
export const killedWorkerEndings = async (
  candidates: readonly RegisteredTreeReadings[],
  deskFile: (worktree: string, name: string) => string | null,
  loopAlive: (worktree: string) => boolean,
  reads: KilledWorkerReads,
): Promise<readonly KilledWorkerEnding[]> => {
  const owed: KilledWorkerEnding[] = [];
  for (const tree of candidates) {
    const reading = readEnding(deskFile(tree.path, ENDING_FILENAME));
    if (reading.read !== 'absent') continue;
    const exit = deskFile(tree.path, EXIT_FILENAME);
    const base = { ending: reading, exit, loopAlive: loopAlive(tree.path), branch: tree.branch };
    const code = exit === null ? null : exit.trim();
    const cleanArm = code === null || code === '0';
    let deadDesk: DeadDeskReadings | undefined;
    if (cleanArm && !base.loopAlive && base.branch !== '') {
      deadDesk = await readDeadDesk(tree, deskFile(tree.path, PID_FILENAME), reads);
      if (deadDesk === undefined) continue;
    }
    const ending = killedWorkerEnding({ ...base, deadDesk });
    if (ending !== null) owed.push({ worktree: tree.path, ending });
  }
  return owed;
};

/** `.plot-worker.pid`'s filename — the launch record only a fleet launch writes. */
const PID_FILENAME = '.plot-worker.pid';

/**
 * Takes the exit-0 arm's readings in order, or `undefined` once one composes nothing.
 *
 * @param tree - the candidate desk.
 * @param pidText - the desk's `.plot-worker.pid`, or null where absent.
 * @param reads - the dead-desk, git and host asks.
 */
const readDeadDesk = async (
  tree: RegisteredTreeReadings,
  pidText: string | null,
  reads: KilledWorkerReads,
): Promise<DeadDeskReadings | undefined> => {
  if (pidText === null || !/^\s*[1-9][0-9]*\s*$/.test(pidText)) return undefined;
  const key = launchKey(tree.path, pidText);
  if (reads.hasPr.has(key)) return undefined;
  const dead = await reads.deskDead(tree.path);
  if (!dead.dead) return undefined;
  const commitBeyondClaim = await reads.commitBeyondClaim(tree.path);
  if (commitBeyondClaim !== 'yes') return undefined;
  const state = await reads.prState(tree.branch);
  if (!state.ok) return undefined;
  if (state.value !== null) {
    reads.hasPr.add(key);
    return undefined;
  }
  return { launchPid: pidText, dead, commitBeyondClaim, pr: 'none' };
};

/**
 * Whether `Trees.dirtyPaths`' own reading shows a dirty tree.
 *
 * `null` (the read failed) takes the same arm as a populated list — the
 * destructive answer, `release-claim`, must never follow a failed read.
 *
 * @param heldFiles - every dirty path read for the desk, or `null` where the
 *   read failed.
 * @returns `'yes'` for a populated list or a failed read, `'no'` for an empty one.
 */
export const dirtyTreeReading = (heldFiles: readonly string[] | null): CommitReading =>
  heldFiles === null || heldFiles.length > 0 ? 'yes' : 'no';

/** The reads {@link readFreshAgentCandidates} takes to decide whether an ending was already put to a person. */
export interface FreshAgentAskReads {
  /** The ending file's modification time, ISO-8601, or `null` where it could not be read. */
  endingAt: (worktree: string) => Promise<string | null>;
  /** The `.plot/state/ending-asks.tsv` store. */
  record: Pick<EndingAskRecordStore, 'asked'>;
  /** Whether the host merged a PR for the branch; `'unanswerable'` where it gave no answer. */
  prMerged: (branch: string) => Promise<PrMergedReading>;
  /** Whether a branch holds a commit beyond its claim; keyed by worktree. */
  commitBeyondClaim: (worktree: string) => Promise<CommitReading>;
  /** Whether an open PR still carries a branch; `'unanswerable'` where the host could not be asked. */
  prOpen: (branch: string) => Promise<PrOpenReading>;
  /**
   * Whether a merged branch's checkout holds a commit neither a remote nor a
   * merged PR head holds; `'unanswerable'` where git or the host could not be asked.
   */
  unpushedCommits: (worktree: string, branch: string) => Promise<UnpushedReading>;
  /** Whether a person or an amendment run holds the branch; `true` where the hold could not be read. */
  editHeld: (branch: string) => Promise<boolean>;
  /**
   * When one dirty path of the desk last changed, in epoch milliseconds.
   * A deleted path reads through its nearest existing parent directory below
   * the desk root; `'no-time'` where that parent is the desk root itself,
   * and `'unreadable'` where a stat failed for a reason other than a missing
   * path.
   *
   * @param worktree - the desk.
   * @param path - one entry `Trees.dirtyPaths` listed for the desk.
   */
  pathChangedAt: (worktree: string, path: string) => Promise<PathChangedAt>;
}

/** When a dirty path changed, from {@link FreshAgentAskReads.pathChangedAt}. */
export type PathChangedAt = number | 'no-time' | 'unreadable';

/**
 * Whether a dirty path changed after the ending file was written.
 *
 * @param endingAt - the ending file's modification time, ISO-8601, or
 *   `null` where it could not be read.
 * @param changedAt - one reading per dirty path the desk listed.
 * @returns `true` where any path changed later than `endingAt`;
 *   `'unanswerable'` where none did and a path read `'unreadable'`, or where
 *   a path was listed and `endingAt` is unread or unparseable; `false`
 *   otherwise, including for no listed path.
 */
export const editedAfterEndingReading = (
  endingAt: string | null,
  changedAt: readonly PathChangedAt[],
): boolean | 'unanswerable' => {
  if (changedAt.length === 0) return false;
  const ending = endingAt === null ? Number.NaN : Date.parse(endingAt);
  if (Number.isNaN(ending)) return 'unanswerable';
  // `endingAt` carries whole milliseconds, so a path's time is compared at the same precision.
  if (changedAt.some((at) => typeof at === 'number' && Math.floor(at) > ending)) return true;
  return changedAt.includes('unreadable') ? 'unanswerable' : false;
};

/**
 * Reads what one tick needs about every fresh-agent candidate desk.
 *
 * Takes one read of the ending and the correction file from each desk, one
 * read of the record per candidate, and one marker read. For a desk with an
 * ending it also reads the ending file's time and the ask record, and for an
 * outright `needs-a-person` ending no ask names yet, the host's merge answer.
 * The candidate list holds only desks whose worker ended with its manifest
 * gone.
 *
 * @param candidates - the desks {@link freshAgentCandidateTrees} named.
 * @param deskFile - reads one file from a desk, or null where it is not there.
 * @param freshAgents - the `.plot/state/fresh-agents.tsv` store.
 * @param heldFiles - reads a desk's dirty paths, or null where the read failed.
 * @param hasMarker - whether the desk already carries a `PLOT-BLOCKED*` marker.
 * @param asks - the ending's time, the ask record, and the host's merge answer.
 * @returns one reading per candidate, in the order given.
 */
export const readFreshAgentCandidates = async (
  candidates: readonly RegisteredTreeReadings[],
  deskFile: (worktree: string, name: string) => string | null,
  freshAgents: Pick<FreshAgentRecordStore, 'rowsFor'>,
  heldFiles: (worktree: string) => Promise<readonly string[] | null>,
  hasMarker: (worktree: string) => Promise<boolean>,
  asks: FreshAgentAskReads,
): Promise<readonly FreshAgentCandidateReadings[]> => {
  const out: FreshAgentCandidateReadings[] = [];
  for (const tree of candidates) {
    const endingReading = readEnding(deskFile(tree.path, ENDING_FILENAME));
    // A WORKTREE'S ENDING NAMES A BRANCH, AND IT MAY NOT BE THIS ONE: a prior
    // worker's ending can outlive the branch it was written for if a
    // different branch is checked out at the same path before the reaper
    // runs. `endingAsksFreshStart` (ending-action.ts) already guards this for
    // the operator-triggered continue path; this read needs the same guard.
    const endingForThisBranch = endingReading.read === 'ended' && endingReading.ending.branch === tree.branch;
    const ending = endingForThisBranch ? endingReading.ending.reason : null;
    const detail = endingForThisBranch ? endingReading.ending.detail : '';
    const { runUrl, conclusion } = runFromEndingDetail(detail);
    const plan = tree.plan ?? '';
    const rows = await freshAgents.rowsFor(plan, tree.branch);
    const endingAt = ending === null ? null : await asks.endingAt(tree.path);
    const asked = endingAt === null ? null : await asks.record.asked(plan, tree.branch, endingAt);
    // AN UNREADABLE RECORD IS "NOT ASKED": a repeat ask is a no-overwrite
    // marker write, and a missed one leaves a stopped slice with nobody told.
    const endingAsked = asked !== null && asked.ok && asked.value;
    // THE HOST IS ASKED ONLY WHERE ITS ANSWER CAN CHANGE THE VERDICT.
    // `endingAction` reads `prMerged` for the five outright reasons and for
    // `bound`/`unreadable`/`quiet`; an ending already asked about answers
    // `leave` whatever the host says.
    const prMerged: PrMergedReading =
      (endingAsksPersonOutright(ending) || isBoundEnding(ending) || ending === 'holding-work') && !endingAsked
        ? await asks.prMerged(tree.branch)
        : 'unanswerable';
    const held = await heldFiles(tree.path);
    // ASK ONLY WHERE THE ANSWER DECIDES: `endingAction` reads
    // `editedAfterEnding` on the `holding-work` row and the bound row. A failed
    // listing names no path, so it compares none.
    const editedAfterEnding =
      (ending === 'holding-work' || isBoundEnding(ending)) && held !== null
        ? editedAfterEndingReading(
            endingAt,
            await Promise.all(held.map((path) => asks.pathChangedAt(tree.path, path))),
          )
        : false;
    // ASK ONLY WHERE THE ANSWER DECIDES: `endingAction` reads `unpushedCommits`
    // on the `holding-work` row where the PR merged and the tree is clean.
    const unpushedCommits: UnpushedReading =
      ending === 'holding-work' && !endingAsked && prMerged === 'merged' && dirtyTreeReading(held) === 'no'
        ? await asks.unpushedCommits(tree.path, tree.branch)
        : 'unanswerable';
    const escalated = await hasMarker(tree.path);
    // #1917 — a free wait's `unreadable` ending carries no slice at all;
    // what it holds beyond its claim belongs to the slice the desk held
    // BEFORE the wait began. Two readings already on this path settle it:
    // the ending/exit pair `freeWaitEnded` reads, and a sealed `ok`
    // declaration `seal` leaves for a slice that finished cleanly.
    const freeWait =
      freeWaitEnded(endingReading, deskFile(tree.path, EXIT_FILENAME)) ||
      isComplete(readDeclaration(deskFile(tree.path, DECLARATION_FILENAME)));
    // `endingAction` reads these two only on the bound row past its free-wait,
    // merged and marker arms. Every other desk reads `'unanswerable'` without
    // a git or host call: a dead desk whose PR merged asked `pr-state` on
    // every tick until 2026-11-19.
    const workDecides = !endingAsked && boundWorkDecides({ ending, freeWait, prMerged, blockedMarker: escalated });
    out.push({
      plan,
      branch: tree.branch,
      worktree: tree.path,
      ending,
      refusedAssignment: endingForThisBranch ? endingReading.ending.refusedAssignment : '',
      correctionsText: deskFile(tree.path, CORRECTION_FILENAME) ?? '',
      runUrl,
      conclusion,
      detail,
      // An unanswerable store reads as zero rows: absence can start one
      // session too many and never strands a slice at a person.
      priorFreshSessions: rows.ok ? rows.value.length : 0,
      escalated,
      endingAt: endingAt ?? '',
      endingAsked,
      prMerged,
      heldFiles: held,
      unpushedCommits,
      commitBeyondClaim: workDecides ? await asks.commitBeyondClaim(tree.path) : 'unanswerable',
      prOpen: workDecides ? await asks.prOpen(tree.branch) : 'unanswerable',
      freeWait,
      editHeld: await asks.editHeld(tree.branch),
      editedAfterEnding,
    });
  }
  return out;
};

/** What this tick decided about one fresh-agent candidate. */
export interface FreshAgentDecision {
  plan: string;
  branch: string;
  worktree: string;
  verdict: EndingActionVerdict;
  /** The fresh session's composed answer; `''` where the verdict is not `start-fresh`. */
  answer: string;
  /** The failing run's URL, for the record; `''` where none was read. */
  runUrl: string;
  /**
   * Whether this tick writes the desk's `PLOT-BLOCKED.md` marker.
   *
   * True for `needs-a-person` where the desk does not already carry one, so
   * the next tick does not repeat the write.
   */
  escalate: boolean;
  /**
   * The marker's text for a `needs-a-person` verdict, from `needsPersonMarker`;
   * `''` for every other verdict, and where the composer threw.
   */
  markerText: string;
  /** The ending file's time, ISO-8601, for the ask record; `''` where unread. */
  endingAt: string;
  /**
   * The branch whose claim this tick releases through
   * {@link FreshAgentPorts.release}: the desk's own branch for a
   * `bound`/`unreadable`/`quiet` `release-claim`, `''` for every other decision. A
   * take-up `holding-work` `release-claim` carries `''` here, because
   * {@link applyNothingDoneDecisions} releases that one.
   */
  releaseBranch: string;
}

/**
 * The marker text for one desk, or `''` where the composer throws.
 *
 * Per desk, so one ending with no wording does not stop the decisions for
 * every other desk in the tick.
 */
export const markerTextFor = (reading: FreshAgentCandidateReadings): string => {
  if (reading.ending === null) return '';
  try {
    return needsPersonMarker(reading.ending, reading.branch, reading.detail);
  } catch {
    return '';
  }
};

/** The `leave` decision for an edit-held desk: no answer, no marker, no release. */
const heldDecision = (reading: FreshAgentCandidateReadings): FreshAgentDecision => ({
  plan: reading.plan,
  branch: reading.branch,
  worktree: reading.worktree,
  verdict: 'leave',
  answer: '',
  runUrl: reading.runUrl,
  escalate: false,
  markerText: '',
  endingAt: reading.endingAt,
  releaseBranch: '',
});

/**
 * Decides every fresh-agent candidate this tick read.
 *
 * Takes readings and returns a verdict per desk. It touches no file and no
 * process; {@link applyFreshAgentDecisions} applies the verdicts.
 *
 * **ONE RULE, ONE SHARED COUNT, AT MOST ONE ANSWER.** `endingAction` answers
 * `start-fresh` or `needs-a-person` for `corrections-spent`, `turn-limit`,
 * `bound`/`unreadable`/`quiet`, and an after-prompt `holding-work` ending
 * alike, reading the same `priorFreshSessions` count for all of them — so a
 * slice that already spent its one fresh session on one ending gets
 * `needs-a-person` from another rather than a second fresh session. A
 * candidate is `!registered` by construction (see
 * {@link freshAgentCandidateTrees}), so every reading carries
 * `hasManifest: false`; `commitBeyondClaim`/`prOpen` are filler
 * (`'unanswerable'`, per {@link readFreshAgentCandidates}) for every ending
 * but `bound`/`unreadable`/`quiet`, since none of the others reads the
 * branch's work — and `'unanswerable'` there is harmless because only that
 * row reads either field at all. For `bound`/`unreadable`/`quiet` themselves
 * all three readings — `commitBeyondClaim`, `prOpen`, and `dirtyTree` (via
 * {@link dirtyTreeReading} of `heldFiles`) — are real, never filler, because
 * that row can answer `release-claim` on "nothing beyond the claim" and a
 * desk full of unlanded work must never be read as empty here. The desk's
 * `PLOT-BLOCKED` marker reaches the rule as `blockedMarker`.
 *
 * **THIS STEP RELEASES A STRANDED DESK'S CLAIM.** A `bound`/`unreadable`/`quiet`
 * `release-claim` carries the desk's branch as
 * {@link FreshAgentDecision.releaseBranch}, because only this step reads the
 * real `dirtyTree`; {@link nothingDoneDecisions} answers `leave` for the same
 * desk.
 *
 * An edit-held desk answers `leave` before `endingAction` is asked: no fresh
 * session, no marker and no claim release.
 *
 * @param candidates - what {@link readFreshAgentCandidates} read.
 * @param budget - the repository's `Correction budget`, for the composed answer.
 * @returns one decision per candidate, in the order given.
 */
export const freshAgentDecisions = (
  candidates: readonly FreshAgentCandidateReadings[],
  budget: number,
): readonly FreshAgentDecision[] =>
  candidates.map((reading) => {
    const bound = isBoundEnding(reading.ending);
    if (reading.editHeld) return heldDecision(reading);
    const verdict = endingAction({
      ending: reading.ending,
      branch: reading.branch,
      refusedAssignment: reading.refusedAssignment,
      hasManifest: false,
      priorFreshSessions: reading.priorFreshSessions,
      commitBeyondClaim: bound ? reading.commitBeyondClaim : 'no',
      prOpen: bound ? reading.prOpen : false,
      dirtyTree: bound || reading.ending === 'holding-work' ? dirtyTreeReading(reading.heldFiles) : 'no',
      unpushedCommits: reading.unpushedCommits,
      prMerged: reading.prMerged,
      endingAsked: reading.endingAsked,
      blockedMarker: reading.escalated,
      freeWait: bound ? reading.freeWait : false,
      editedAfterEnding: reading.editedAfterEnding,
    });
    // THE COMPOSED ANSWER FOLLOWS WHICH ENDING FIRED, NOT JUST THE VERDICT.
    // `freshAgentAnswer`'s whole text is about a spent correction budget,
    // `holdingWorkAnswer`'s is about uncommitted work from a refused prompt,
    // and `boundAnswer`'s is about an interrupted session — reusing one for an
    // ending that never had that problem would misdescribe the session.
    const answer =
      verdict !== 'start-fresh'
        ? ''
        : bound
          ? boundAnswer(reading.branch, reading.heldFiles)
          : reading.ending === 'turn-limit'
            ? freshAgentTurnLimitAnswer(reading.branch)
            : reading.ending === 'holding-work'
              ? holdingWorkAnswer(reading.branch, reading.heldFiles)
              : freshAgentAnswer({
                  branch: reading.branch,
                  budget,
                  correctionsText: reading.correctionsText,
                  runUrl: reading.runUrl,
                  conclusion: reading.conclusion,
                });
    const markerText = verdict === 'needs-a-person' ? markerTextFor(reading) : '';
    return {
      plan: reading.plan,
      branch: reading.branch,
      worktree: reading.worktree,
      verdict,
      answer,
      runUrl: reading.runUrl,
      escalate: verdict === 'needs-a-person' && !reading.escalated,
      markerText,
      endingAt: reading.endingAt,
      releaseBranch: bound && verdict === 'release-claim' ? reading.branch : '',
    };
  });

/** What the fresh-agent step applied for one desk. */
export interface FreshAgentApplied {
  branch: string;
  outcome:
    | 'started'
    | 'refused'
    | 'start-failed'
    | 'threw'
    | 'escalated'
    | 'escalation-failed'
    | 'released';
  /** One line saying why, or what started. */
  detail: string;
  /** For `escalated`: the question key and text the escalation was recorded for. */
  escalation?: { askedAt: string; question: string };
}

/** What {@link applyFreshAgentDecisions} acts through. */
export interface FreshAgentPorts {
  /** The `.plot/state/fresh-agents.tsv` store. */
  record: Pick<FreshAgentRecordStore, 'append'>;
  /** Writes the `PLOT-BLOCKED.md` marker. */
  desk: Pick<Desk, 'writeBlockedMarker'>;
  /** The `.plot/state/ending-asks.tsv` store, appended once per ending put to a person. */
  asks: Pick<EndingAskRecordStore, 'append'>;
  /** The run log, appended once per fresh session actually started. */
  runLog: Pick<RunLog, 'append'>;
  /**
   * Starts the fresh session through the continue workflow.
   *
   * `beforeStart` runs after the workflow accepts the desk and before it
   * changes anything; returning false stops the start.
   */
  start: (input: {
    branch: string;
    worktree: string;
    answer: string;
    beforeStart: () => Promise<boolean>;
  }) => Promise<DeskContinuation>;
  /** The clock, for the record's timestamp. */
  now: () => Date;
  /**
   * Decides and, where releasable, releases one branch's claim — the same
   * {@link ClaimRelease} path {@link applyNothingDoneDecisions} reaches.
   */
  release: (branch: string) => Promise<{ released: boolean; detail: string }>;
}

/**
 * Applies the fresh-agent decisions of one tick.
 *
 * **`start-fresh` WRITES THE RECORD ROW, THEN STARTS.** The row is appended
 * after the continue workflow accepted the desk and before it spawned, so a
 * tick that throws after the write has one row and the next tick reads
 * `needs-a-person` instead of starting a second session. A refusal by the
 * workflow (for example `no-manifest`) happens before the row is written, so
 * a refused desk records nothing.
 *
 * **`needs-a-person` WRITES A `PLOT-BLOCKED.md` MARKER ONCE, AND RECORDS THE
 * ASK.** The decision carries `escalate: false` once the marker exists. The
 * ask row is appended where the marker was written or already existed, so
 * the next tick answers `leave` for this ending after a person's answer
 * removes the marker. A marker that could not be written records no ask.
 *
 * **`release-claim` RELEASES ONLY A NAMED {@link FreshAgentDecision.releaseBranch}.**
 * The release reports `released`, or `refused` with the release's own
 * detail; a refusal is not retried.
 *
 * **ONE DESK THROWING DOES NOT STOP THE OTHERS.** The throw is reported as
 * `threw`.
 *
 * @param decisions - what {@link freshAgentDecisions} decided.
 * @param ports - what each decision acts through.
 * @returns one entry per desk acted on or refused, in decision order; desks
 *   with nothing to do have no entry.
 */
export const applyFreshAgentDecisions = async (
  decisions: readonly FreshAgentDecision[],
  ports: FreshAgentPorts,
): Promise<readonly FreshAgentApplied[]> => {
  const out: FreshAgentApplied[] = [];
  for (const decision of decisions) {
    try {
      if (decision.verdict === 'start-fresh') {
        const started = await ports.start({
          branch: decision.branch,
          worktree: decision.worktree,
          answer: decision.answer,
          beforeStart: async () =>
            (
              await ports.record.append({
                plan: decision.plan,
                branch: decision.branch,
                worktree: decision.worktree,
                at: ports.now().toISOString(),
                runUrl: decision.runUrl,
              })
            ).ok,
        });
        if (started.kind === 'started') {
          void ports.runLog.append({
            plan: decision.plan,
            branch: decision.branch,
            pr: '',
            head: '',
            step: 'fresh-agent',
            outcome: 'moved',
            at: ports.now().toISOString(),
          });
          out.push({
            branch: decision.branch,
            outcome: 'started',
            detail: `fresh session started, pid ${started.pid}`,
          });
        } else if (started.kind === 'refused') {
          out.push({
            branch: decision.branch,
            outcome: 'refused',
            detail: `continue refused (${started.reason}): ${started.detail}`,
          });
        } else {
          out.push({ branch: decision.branch, outcome: 'start-failed', detail: started.error });
        }
      } else if (decision.verdict === 'needs-a-person') {
        const applied = await askAPerson(decision, ports);
        if (applied !== null) out.push(applied);
      } else if (decision.verdict === 'release-claim' && decision.releaseBranch !== '') {
        const result = await ports.release(decision.releaseBranch);
        out.push({
          branch: decision.releaseBranch,
          outcome: result.released ? 'released' : 'refused',
          detail: result.detail,
        });
      }
    } catch (error) {
      out.push({
        branch: decision.branch,
        outcome: 'threw',
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return out;
};

/**
 * Writes the marker for one `needs-a-person` decision where none exists, then
 * records the ask.
 *
 * @param decision - a decision whose verdict is `needs-a-person`.
 * @param ports - the desk and the ask record.
 * @returns the outcome to report, or `null` where the marker already existed
 *   and the ask was recorded.
 */
const askAPerson = async (
  decision: FreshAgentDecision,
  ports: Pick<FreshAgentPorts, 'desk' | 'asks' | 'now'>,
): Promise<FreshAgentApplied | null> => {
  const failure = (detail: string): FreshAgentApplied => ({ branch: decision.branch, outcome: 'escalation-failed', detail });
  let wrote = false;
  if (decision.escalate) {
    if (decision.markerText === '') return failure('no marker text composes for this ending');
    if (!(await ports.desk.writeBlockedMarker(decision.worktree, decision.markerText, 'fleetd')).ok) {
      return failure('the PLOT-BLOCKED.md marker could not be written');
    }
    wrote = true;
  }
  if (decision.endingAt !== '') {
    const recorded = await ports.asks.append({
      plan: decision.plan,
      branch: decision.branch,
      endingAt: decision.endingAt,
      at: ports.now().toISOString(),
    });
    if (!recorded.ok) return failure('the ask could not be recorded in ending-asks.tsv; the next tick asks again');
  }
  return wrote
    ? { branch: decision.branch, outcome: 'escalated', detail: 'wrote a PLOT-BLOCKED.md marker asking a person to decide' }
    : null;
};

/**
 * One log line per applied fresh-agent outcome.
 *
 * @param applied - what {@link applyFreshAgentDecisions} returned.
 * @returns the lines without newlines, each saying whether it belongs on the
 *   error stream.
 */
export const freshAgentLines = (
  applied: readonly FreshAgentApplied[],
): readonly { line: string; error: boolean }[] =>
  applied.map((entry) => ({
    line: `plot-fleetd fresh-agent ${entry.branch}: ${entry.outcome} — ${entry.detail}`,
    error: entry.outcome !== 'started' && entry.outcome !== 'escalated' && entry.outcome !== 'released',
  }));

/** What the unblock step applied for one desk. */
export interface UnblockApplied {
  branch: string;
  outcome: 'started' | 'escalated' | 'refused' | 'failed';
  /** One line saying why, or what started. */
  detail: string;
  /** For `escalated`: the question key and text the escalation row was recorded for. */
  escalation?: { askedAt: string; question: string };
}

/** What {@link applyUnblockDecisions} acts through. */
export interface UnblockPorts {
  /** The `.plot/state/answers.tsv` store. */
  record: Pick<AnswerRecordStore, 'append'>;
  /**
   * Runs the `unblocker` role against the desk's own question and returns its
   * raw output text, unparsed.
   *
   * Everything the role run needs — the prompt, the model, `roleAgent` and
   * where `agentsFile`/`settingsFile` live on disk — is the adapter's own
   * concern; this port asks only for the worktree, the branch and the
   * question, and gets back the run's raw text or a failure. The caller
   * parses the text with {@link unblockOutcome} — the adapter reads, the
   * domain parses.
   */
  run: (input: { worktree: string; branch: string; question: string }) => Promise<{ ok: true; output: string } | { ok: false; detail: string }>;
  /**
   * Applies the run's answer through `continueOnDesk`.
   *
   * `beforeStart` runs after the workflow accepts the desk and before it
   * changes anything; returning false stops the start — the same gate
   * {@link FreshAgentPorts.start} uses, so a tick that throws after the
   * record row never answers the same question twice.
   */
  start: (input: {
    branch: string;
    worktree: string;
    answer: string;
    expectedAskedAt: string;
    beforeStart: () => Promise<boolean>;
  }) => Promise<DeskContinuation>;
  /** The question's first line, read fresh rather than trusted from the write. */
  question: (worktree: string) => Promise<string>;
  /** The clock, for the record's timestamp. */
  now: () => Date;
}

/**
 * Applies the unblock decisions of one tick: for every {@link UnblockWrite},
 * runs the `unblocker` role on the desk's own question, parses its output
 * with {@link unblockOutcome}, and hands an `answer` to `continueOnDesk` or
 * records an `escalate` without ever calling it.
 *
 * **EVERY APPLY ENDS IN EXACTLY ONE RECORDED ROW, AND `started` IS NEVER THE
 * LAST ONE OF A FINISHED APPLY.** The outcome table:
 * - `answer` + `continue` started → row `started`.
 * - `escalate` → row `escalated <reason>`, `continue` is never called.
 * - unparseable output → row `refused unparseable-run`.
 * - `continue` refused → row `refused <reason>`, written after `started`
 *   (the same row `continueOnDesk`'s own `beforeStart` already wrote).
 * - the run or the start threw, or the run itself failed → row
 *   `failed <detail>`.
 *
 * **THE RUN HAPPENS BEFORE ANY RECORD ROW**, unlike the fresh-agent step's
 * `beforeStart` (which only ever writes a row, never spawns). An `answer`'s
 * `started` row is written inside `start`'s own `beforeStart` — after
 * `continueOnDesk` has re-read the marker and accepted the desk, and before
 * it changes anything — so a tick that throws between the run and the write
 * answers nothing twice: `unblockerDue` already refuses `live-fixer` and
 * `already-recorded` on the next tick's read.
 *
 * **A FAILED RUN STILL RECORDS, UNLIKE BEFORE.** A `failed` row bounds the
 * retry: `unblockerDue`'s `already-recorded` refusal means a failed attempt is
 * not retried automatically, the same way a fresh-agent `needs-a-person`
 * episode is not re-escalated once recorded.
 *
 * **A WRITE TAGGED `refused: 'answer-cap'` NEVER RUNS.** The desk already
 * spent its `Correction budget`; this reads the question fresh for the
 * record row and appends `escalated answer-cap` for the write's own key
 * directly, with no `run` or `start` call.
 *
 * **`expectedAskedAt` IS PINNED TO THE WRITE'S OWN `askedAt`.** A marker that
 * moved between the tick that found it and this applier's run is caught by
 * `continueOnDesk`'s own `question-moved` refusal, never silently answered
 * against a newer question.
 *
 * **ONE DESK THROWING DOES NOT STOP THE OTHERS.** The throw is reported as
 * `failed`.
 *
 * @param writes - the `unblock` writes a tick decided.
 * @param ports - what each write acts through.
 * @returns one entry per write, in order.
 */
export const applyUnblockDecisions = async (
  writes: readonly UnblockWrite[],
  ports: UnblockPorts,
): Promise<readonly UnblockApplied[]> => {
  const out: UnblockApplied[] = [];
  for (const write of writes) {
    if (write.refused === 'answer-cap') {
      const capped = await ports.question(write.worktree);
      await ports.record.append({
        worktree: write.worktree,
        askedAt: write.askedAt,
        question: capped,
        answer: '',
        author: 'unblocker',
        outcome: 'escalated answer-cap',
      });
      out.push({
        branch: write.branch,
        outcome: 'escalated',
        detail: 'answer-cap',
        escalation: { askedAt: write.askedAt, question: capped },
      });
      continue;
    }
    try {
      const question = await ports.question(write.worktree);
      const ran = await ports.run({ worktree: write.worktree, branch: write.branch, question });
      if (!ran.ok) {
        await ports.record.append({
          worktree: write.worktree,
          askedAt: write.askedAt,
          question,
          answer: '',
          author: 'unblocker',
          outcome: `failed ${ran.detail}`,
        });
        out.push({ branch: write.branch, outcome: 'failed', detail: ran.detail });
        continue;
      }
      const parsed = unblockOutcome(ran.output);
      if (parsed.kind === 'refused') {
        await ports.record.append({
          worktree: write.worktree,
          askedAt: write.askedAt,
          question,
          answer: ran.output,
          author: 'unblocker',
          outcome: `refused ${parsed.why}`,
        });
        out.push({ branch: write.branch, outcome: 'refused', detail: parsed.why });
        continue;
      }
      if (parsed.kind === 'escalate') {
        await ports.record.append({
          worktree: write.worktree,
          askedAt: write.askedAt,
          question,
          answer: ran.output,
          author: 'unblocker',
          outcome: `escalated ${parsed.reason}`,
        });
        out.push({
          branch: write.branch,
          outcome: 'escalated',
          detail: parsed.reason,
          escalation: { askedAt: write.askedAt, question },
        });
        continue;
      }
      const started = await ports.start({
        branch: write.branch,
        worktree: write.worktree,
        answer: parsed.text,
        expectedAskedAt: write.askedAt,
        beforeStart: async () =>
          (
            await ports.record.append({
              worktree: write.worktree,
              askedAt: write.askedAt,
              question,
              answer: parsed.text,
              author: 'unblocker',
              outcome: 'started',
            })
          ).ok,
      });
      if (started.kind === 'started') {
        out.push({ branch: write.branch, outcome: 'started', detail: `unblocker answered, pid ${started.pid}` });
      } else if (started.kind === 'refused') {
        await ports.record.append({
          worktree: write.worktree,
          askedAt: write.askedAt,
          question,
          answer: parsed.text,
          author: 'unblocker',
          outcome: `refused ${started.reason}`,
        });
        out.push({
          branch: write.branch,
          outcome: 'refused',
          detail: `continue refused (${started.reason}): ${started.detail}`,
        });
      } else {
        await ports.record.append({
          worktree: write.worktree,
          askedAt: write.askedAt,
          question,
          answer: parsed.text,
          author: 'unblocker',
          outcome: `failed ${started.error}`,
        });
        out.push({ branch: write.branch, outcome: 'failed', detail: started.error });
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      try {
        await ports.record.append({
          worktree: write.worktree,
          askedAt: write.askedAt,
          question: '',
          answer: '',
          author: 'unblocker',
          outcome: `failed ${detail}`,
        });
      } catch {
        // The append itself threw; the row is missed, and the next tick's
        // `unblockerDue` finds the same untagged marker and tries again.
      }
      out.push({ branch: write.branch, outcome: 'failed', detail });
    }
  }
  return out;
};

/**
 * One log line per applied unblock outcome.
 *
 * @param applied - what {@link applyUnblockDecisions} returned.
 * @returns the lines without newlines, each saying whether it belongs on the
 *   error stream.
 */
export const unblockLines = (
  applied: readonly UnblockApplied[],
): readonly { line: string; error: boolean }[] =>
  applied.map((entry) => ({
    line: `plot-fleetd unblock ${entry.branch}: ${entry.outcome} — ${entry.detail}`,
    error: entry.outcome !== 'started',
  }));

/** Applies a tick's unblock writes off the tick loop, one batch at a time. */
export interface UnblockApplier {
  /** Whether a batch started by {@link UnblockApplier.apply} has not ended yet. */
  live: () => boolean;
  /**
   * Starts {@link applyUnblockDecisions} over `writes` and returns without
   * waiting for it.
   *
   * @returns `true` where a batch started; `false` where `writes` is empty or
   *   a batch is still live, and nothing started.
   */
  apply: (writes: readonly UnblockWrite[]) => boolean;
  /** Resolves when the live batch ends; resolves at once where none is live. */
  settled: () => Promise<void>;
}

/**
 * Builds the {@link UnblockApplier} fleetd's tick loop hands its `unblock`
 * writes to.
 *
 * The tick does not await the batch, so a role run does not delay the next
 * tick. At most one batch is live: while one is, {@link UnblockApplier.apply}
 * starts nothing and drops the tick's writes, and the next tick decides them
 * again. The tick's `liveFixer` reading is {@link UnblockApplier.live}, so a
 * tick that runs while a batch is live emits no run write.
 *
 * @param ports - what each write acts through.
 * @param report - receives each batch's applied outcomes when it ends.
 * @param fail - receives the error when a batch or `report` throws.
 * @returns the applier.
 */
export const unblockApplier = (
  ports: UnblockPorts,
  report: (applied: readonly UnblockApplied[]) => void,
  fail: (error: unknown) => void,
): UnblockApplier => {
  let inFlight: Promise<void> | null = null;
  return {
    live: () => inFlight !== null,
    apply: (writes) => {
      if (inFlight !== null || writes.length === 0) return false;
      inFlight = applyUnblockDecisions(writes, ports)
        .then(report)
        .catch(fail)
        .finally(() => {
          inFlight = null;
        });
      return true;
    },
    settled: () => inFlight ?? Promise.resolve(),
  };
};

/**
 * A desk whose worker ended with no manifest left — the population
 * {@link endingAction} answers about. The same join {@link freshAgentCandidateTrees}
 * already takes, because a `nothing-done` ending and a `corrections-spent` one
 * are both found on a desk no manifest names and some plan still claims.
 *
 * **NOT NARROWED TO `nothing-done` HERE.** The filter stays the population —
 * unregistered, plan-named, not the main checkout — and {@link endingAction}
 * is what reads the ending and answers `leave` for every other reason. Narrowing
 * here would duplicate that answer in two places.
 *
 * @param trees - every registered tree this tick read.
 * @returns the candidates, in the order given.
 */
export const nothingDoneCandidateTrees = (
  trees: readonly RegisteredTreeReadings[],
): readonly RegisteredTreeReadings[] =>
  trees.filter((tree) => !tree.isMain && !tree.registered && tree.planNamed);

/** What one tick read of one `nothing-done` candidate desk, before deciding. */
export interface NothingDoneCandidateReadings {
  /** The plan that names the branch, as its file name without `.md`; `''` where unread. */
  plan: string;
  /** The branch the desk holds. */
  branch: string;
  /** The desk, absolute. */
  worktree: string;
  /** The desk's own ending reason, or `null` where none was written or it could not be read. */
  ending: EndingReason | null;
  /** The assignment a take-up refused, as the ending recorded it; `''` where it recorded none. */
  refusedAssignment: string;
}

/**
 * Reads what one tick needs about every `nothing-done` candidate desk.
 *
 * Takes one read of the ending from each desk — the same shape
 * {@link readFreshAgentCandidates} takes, narrowed to the one field
 * {@link endingAction} reads that {@link readFreshAgentCandidates} does not
 * already carry under another name.
 *
 * @param candidates - the desks {@link nothingDoneCandidateTrees} named.
 * @param deskFile - reads one file from a desk, or null where it is not there.
 * @returns one reading per candidate, in the order given.
 */
export const readNothingDoneCandidates = (
  candidates: readonly RegisteredTreeReadings[],
  deskFile: (worktree: string, name: string) => string | null,
): readonly NothingDoneCandidateReadings[] =>
  candidates.map((tree) => {
    const endingReading = readEnding(deskFile(tree.path, ENDING_FILENAME));
    return {
      plan: tree.plan ?? '',
      branch: tree.branch,
      worktree: tree.path,
      ending: endingReading.read === 'ended' ? endingReading.ending.reason : null,
      refusedAssignment: endingReading.read === 'ended' ? endingReading.ending.refusedAssignment : '',
    };
  });

/**
 * Whether an open PR carries a branch, read from the host's answer.
 *
 * @param state - the host's PR state for the branch: `null` where no PR
 *   exists, or a failed answer where the host could not be asked.
 * @returns `true` for an open PR, `false` where the host answered with no
 *   open PR, and `'unanswerable'` where it gave no answer — a failed read is
 *   never "no PR open".
 */
export const prOpenReading = (state: PortResult<Pr | null>): PrOpenReading =>
  state.ok ? state.value !== null && state.value.state === 'OPEN' : 'unanswerable';

/**
 * Whether the host merged a PR for a branch, read from its answer.
 *
 * @param answer - the host's `prMerged` answer for the branch.
 * @returns `'merged'` or `'not-merged'` where the host said so, and
 *   `'unanswerable'` for a failed call or an `unknown` answer — a failed read
 *   is never "merged".
 */
export const prMergedReading = (answer: PortResult<MergedAnswer>): PrMergedReading =>
  !answer.ok || answer.value === 'unknown' ? 'unanswerable' : answer.value;

/** What this tick decided about one `nothing-done` candidate. */
export interface NothingDoneDecision {
  /**
   * The branch a `release-claim` verdict releases — {@link endingReleaseBranch}'s
   * answer, which for a take-up `holding-work` is the refused assignment and
   * not the desk's own branch.
   */
  branch: string;
  worktree: string;
  verdict: ReturnType<typeof endingAction>;
  /** Set where `release-claim` rests on claim-only local evidence because the host could not be asked. */
  localEvidence?: true;
}

/**
 * Decides every `nothing-done` candidate this tick read.
 *
 * Takes readings and returns a verdict per desk. It touches no file and no
 * process; {@link applyNothingDoneDecisions} applies the verdicts.
 *
 * **A SECOND, INDEPENDENT `Trees.commitBeyondClaim` CALL, NOT THE LOOP'S
 * OWN READING.** The loop's reading lives inside the worker process that
 * already exited; this tick reads the same desk again from the registry
 * daemon, after that process is gone. Both ask through
 * `Trees.commitBeyondClaim`, so the two readings are one implementation asked
 * twice.
 *
 * **`bound`/`unreadable`/`quiet` NEVER REACH `endingAction` HERE.** This step
 * and {@link freshAgentDecisions} read the same desk population
 * (`nothingDoneCandidateTrees`/`freshAgentCandidateTrees` share one filter),
 * and `endingAction`'s `bound`/`unreadable`/`quiet` row can answer
 * `release-claim` on "nothing beyond the claim" — a verdict this step could
 * only reach with a filler `dirtyTree`, never the real one. The fresh-agent
 * step owns the real `dirtyTree` reading (from `heldFiles`) and releases the
 * claim itself, and this step's own verdict for such a candidate is always
 * `leave`, so one desk still gets one verdict this tick: the fresh-agent
 * step's.
 *
 * @param candidates - what {@link readNothingDoneCandidates} read.
 * @param commitBeyondClaim - reads whether a desk's branch holds a commit
 *   beyond its claim, keyed by worktree. Called only for a `nothing-done`
 *   candidate — the one ending whose verdict reads the answer.
 * @param prOpen - reads whether an open PR still carries a branch, keyed by
 *   branch; `'unanswerable'` where the host could not be asked. Called only
 *   for a `nothing-done` candidate whose `commitBeyondClaim` answered `'no'`.
 * @param priorFreshSessions - how many fresh sessions this slice already had,
 *   keyed by plan and branch — the same store {@link readFreshAgentCandidates}
 *   reads, so the allowance is shared whichever pipeline asks first.
 * @returns one decision per candidate, in the order given.
 */
export const nothingDoneDecisions = async (
  candidates: readonly NothingDoneCandidateReadings[],
  commitBeyondClaim: (worktree: string) => Promise<CommitReading>,
  prOpen: (branch: string) => Promise<PrOpenReading>,
  priorFreshSessions: (plan: string, branch: string) => Promise<number>,
): Promise<readonly NothingDoneDecision[]> => {
  const out: NothingDoneDecision[] = [];
  for (const reading of candidates) {
    if (isBoundEnding(reading.ending)) {
      out.push({ branch: reading.branch, worktree: reading.worktree, verdict: 'leave' });
      continue;
    }
    // ASK ONLY WHERE THE ANSWER DECIDES: `endingAction` reads
    // `commitBeyondClaim` and `prOpen` on exactly one row, ending
    // `nothing-done` (`ending-action.ts:345-347`) — every other ending returns
    // before it. So `commitBeyondClaim` is asked only for `nothing-done`, and
    // `prOpen` only where that answer was `'no'`; every other candidate gets
    // the filler `'unanswerable'`, which takes the same arm as `'yes'`/`true`
    // and so never changes the verdict.
    const isNothingDone = reading.ending === 'nothing-done';
    const commit = isNothingDone ? await commitBeyondClaim(reading.worktree) : ('unanswerable' as const);
    const open = isNothingDone && commit === 'no' ? await prOpen(reading.branch) : ('unanswerable' as const);
    const readings = {
      ending: reading.ending,
      branch: reading.branch,
      refusedAssignment: reading.refusedAssignment,
      // A CANDIDATE IS `!registered` BY CONSTRUCTION (see
      // `nothingDoneCandidateTrees`), so every reading carries
      // `hasManifest: false` — the same reasoning `freshAgentDecisions` already
      // states for its own candidates.
      hasManifest: false,
      priorFreshSessions: await priorFreshSessions(reading.plan, reading.branch),
      commitBeyondClaim: commit,
      prOpen: open,
      // NOT READ HERE: both feed only a `needs-a-person` answer, and this step
      // applies `release-claim` alone. The fresh-agent step reads them.
      prMerged: 'unanswerable' as const,
      // `bound`/`unreadable`/`quiet` are filtered out above, so `dirtyTree`
      // and `blockedMarker` are never read by the remaining endings — filler,
      // matching `commitBeyondClaim` and `prOpen`'s own filler pattern for
      // endings that don't need them.
      dirtyTree: 'no' as const,
      // NOT READ HERE: only a merged, clean `holding-work` desk reads it, and
      // the fresh-agent step reads that desk. Filler, like `prMerged`.
      unpushedCommits: 'unanswerable' as const,
      endingAsked: false,
      blockedMarker: false,
      // `bound`/`unreadable`/`quiet` are filtered out above, so the row that
      // reads `freeWait` never fires here either — filler, same reasoning.
      freeWait: false,
      // NOT READ HERE: only the `holding-work` row past its take-up arm and
      // the bound row read it, and this step applies `release-claim` alone.
      editedAfterEnding: false,
    };
    const verdict = endingAction(readings);
    if (verdict === 'leave' && claimOnlyOnLocalEvidence(readings)) {
      out.push({ branch: reading.branch, worktree: reading.worktree, verdict: 'release-claim', localEvidence: true });
      continue;
    }
    out.push({ branch: endingReleaseBranch(readings), worktree: reading.worktree, verdict });
  }
  return out;
};

/** What the `nothing-done` step applied for one desk. */
export interface NothingDoneApplied {
  branch: string;
  outcome: 'released' | 'refused' | 'release-failed' | 'threw';
  /** One line saying why, or what happened. */
  detail: string;
}

/**
 * Releases the claim for every decision that answered `release-claim`.
 *
 * **THE SUPERVISOR RELEASES THE CLAIM; THE LOOP NAMES ONLY WHAT TO DO.** This
 * is the one caller in this file that reaches a port rather than deciding —
 * `release` is {@link ClaimRelease.release}, reached through
 * {@link gatherReadingsAndRelease}'s own readings-gather-then-decide sequence
 * so this tick and the board's `/api/release-claim` route reach one decision
 * about releasability rather than two.
 *
 * **A REFUSAL IS NEVER RETRIED OR BYPASSED.** `releaseClaim` (the domain
 * decision `release` wraps) refuses for four shell-enforced reasons — a live
 * worker pid, a file-changing remote commit, unpushed or dirty desk work, a
 * `PLOT-BLOCKED` marker — and a refusal here is reported exactly like every
 * other refusal this tick already leaves for a person or the next pass; it is
 * not acted around.
 *
 * **ONE DESK THROWING DOES NOT STOP THE OTHERS**, the same property
 * {@link applyFreshAgentDecisions} has.
 *
 * @param decisions - what {@link nothingDoneDecisions} decided.
 * @param release - releases one branch's claim; `gatherReadingsAndRelease`'s
 *   shape, narrowed to what this step calls.
 * @returns one entry per desk whose decision was `release-claim`, in decision
 *   order; desks decided `leave` have no entry.
 */
export const applyNothingDoneDecisions = async (
  decisions: readonly NothingDoneDecision[],
  release: (branch: string, localEvidence?: true) => Promise<{ released: boolean; detail: string }>,
): Promise<readonly NothingDoneApplied[]> => {
  const out: NothingDoneApplied[] = [];
  for (const decision of decisions) {
    if (decision.verdict !== 'release-claim') continue;
    try {
      const result = await release(decision.branch, decision.localEvidence);
      out.push({
        branch: decision.branch,
        outcome: result.released ? 'released' : 'refused',
        detail: result.detail,
      });
    } catch (error) {
      out.push({
        branch: decision.branch,
        outcome: 'threw',
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return out;
};

/**
 * One log line per applied `nothing-done` outcome.
 *
 * @param applied - what {@link applyNothingDoneDecisions} returned.
 * @returns the lines without newlines, each saying whether it belongs on the
 *   error stream.
 */
export const nothingDoneLines = (
  applied: readonly NothingDoneApplied[],
): readonly { line: string; error: boolean }[] =>
  applied.map((entry) => ({
    line: `plot-fleetd nothing-done ${entry.branch}: ${entry.outcome} — ${entry.detail}`,
    error: entry.outcome !== 'released',
  }));
