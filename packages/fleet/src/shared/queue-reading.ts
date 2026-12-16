import {
  behindUnknownLanding,
  launchedUnregisteredCount,
  planQueue,
  settled,
  type LaunchedEntry,
  type QueuedBranch,
  type PlanOrderedSlice,
  type QueueAgent,
  type MergedSetState,
  type MergedSetPath,
  type MergedSetPlainReason,
  type QueueReadings,
  type QueuedSlice,
} from '@plot-pm/domain/rules/queue';
import { FINISHED_PHASES } from '@plot-pm/domain/rules/eligible';
import { foreignMergedBranches } from '@plot-pm/domain/rules/foreign-pr-store';
import type { LandedAnswer } from '@plot-pm/domain/rules/landed';
import {
  VIEWS_PER_PASS,
  blockingBranches,
  indexMergedHeads,
  knownPrFor,
  reusedSliceBranches,
  landedSource,
} from '@plot-pm/domain/rules/known-pr';
import { claimTip, orphanedClaims, ORPHANED_CLAIM_AGE_MS, type ClaimReading } from '@plot-pm/domain/rules/claim';
import { nextDeadline } from '@plot-pm/domain/rules/next-deadline';
import { deadClaims, type DeadClaimReading } from '@plot-pm/domain/rules/dead-claim';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import { sliceBaseRef, type BasedPlan, type SliceBase } from '@plot-pm/domain/rules/slice-base';
import type { PlanRecord, PlanRecordSlice, PortResult } from '@plot-pm/domain';
import type { SliceRefusal } from '@plot-pm/domain/ports/refused-slices';
import type { CommitSubject, RemoteHeadAnswer } from '@plot-pm/domain/ports/refs';

import type { AgentEntry } from './registry.ts';

/**
 * What the queue is read through, so a test can hand it an estate.
 *
 * Every member is a question the fleet scan and the dispatch gate already ask.
 * **Nothing here is a new source** — which is the whole of the queue being
 * derived: an eligible slice with a brief and no claim IS queued, so reading
 * the queue means re-asking three questions whose answers already exist rather
 * than opening a file that records them.
 *
 * Everything is a READ. There is no way to spawn, claim or write through this
 * interface, so a bug here reports the wrong queue and can destroy nothing.
 */
export interface QueueWorld {
  /** How many verify runs are going; absent for none. They hold an agent slot. */
  verifying?(): number;
  /** How many spec runs are going; absent for none. They hold an agent slot, exactly as a verify run does. */
  specRunning?(): number;
  /**
   * How long a launch with NO recorded pid yet still counts as an agent on
   * its way up, in milliseconds — a short grace against the wrapper's own
   * fork-and-stamp delay (#2409), never `Worker bound`'s working day (#2486).
   * Absent falls back to {@link DEFAULT_LAUNCH_GRACE_MS}.
   */
  launchGraceMs?(): number;
  /**
   * How long a launch WITH a recorded, live pid still counts as an agent,
   * measured from its own `startedAt`, in milliseconds — a reused pid left in
   * an old manifest must age out rather than counting forever (#2486). Absent
   * falls back to {@link DEFAULT_PID_LIVENESS_BOUND_MS}.
   */
  pidLivenessBoundMs?(): number;
  /**
   * Whether a pid is alive — a reading, never the real process table read
   * directly: {@link readQueue} never defaults this to {@link pidAlive}
   * itself, so a test that omits it fails rather than silently reading this
   * machine's own processes.
   */
  alive(pid: string): boolean;
  /** Every plan on the default branch, as the plan store parses them. */
  plans(): Promise<readonly PlanRecord[]>;
  /**
   * The plans only a sprint branch holds, each with that branch as its base,
   * as `sprintPlanReads` and `chooseSprintPlans` select them. Absent for none.
   */
  sprintPlans?(): Promise<readonly BasedPlan[]>;
  /**
   * A plan's home and slice base, as `readSliceBase` reads them from the plan
   * file on its home. Asked once per pass for each plan that is not finished.
   * Absent answers `based` with the plan's `home` (else its `base`) as the
   * home and its `base` as the base.
   *
   * @param plan - the plan, with the branch it was read from.
   */
  sliceBase?(plan: BasedPlan): Promise<SliceBase>;
  /** The remote branches that exist — a ref IS a claim. */
  claimedBranches(): Promise<ReadonlySet<string>>;
  /**
   * Whether a usable brief sits on the ref the agent will read.
   *
   * @param branch - the slice's branch.
   * @param home - the plan's home without `origin/`; `''` for the default
   *   branch. The ref read is `briefRefOf`'s: `origin/<home>` for a plan a
   *   sprint branch holds, else the state ref where it holds the brief, else
   *   `origin/<default>`.
   */
  briefPresent(branch: string, home: string): Promise<boolean>;
  /**
   * The `<ref>:<path>` the last {@link briefPresent} call for this branch and
   * home read; absent where the world does not name it.
   */
  briefAt?(branch: string, home: string): Promise<string>;
  /** Whether the branch this agent holds has landed. */
  sliceHasMerged(branch: string): Promise<boolean>;
  /**
   * Every branch the host has merged a PR for, in ONE call.
   *
   * **THE BUNDLE IS THE POINT.** It answers *did this land* for a branch with
   * no ref — the only way to tell finished work from unstarted work once
   * merging has deleted the ref. Asked per branch it cost 426 calls and took a
   * tick from 25 s to 357 s (measured 2026-09-06); asked once it costs one.
   *
   * An unreachable host answers with an empty set and `whole: false`, so
   * nothing is promoted on silence; a partial answer keeps its rows and is not
   * whole either.
   */
  mergedBranches(): Promise<MergedListing>;
  /**
   * Whether the default branch's newest settled CI reading is red.
   *
   * Read from the file fleetd writes, never from the host. Optional: a world
   * that does not answer holds nothing.
   */
  defaultBranchRed?(): Promise<boolean>;
  /**
   * The PR index's rows, read from disk and never from the host.
   *
   * Asked once per pass. A merged row settles its branch for no call, whether
   * or not the listing answered whole; where the listing was not whole, any
   * row names the number {@link QueueWorld.viewLanded} asks by. Empty where
   * there is no index.
   */
  prIndexRows(): Promise<readonly PrIndexRow[]>;
  /**
   * This repository as `owner/repo`, read from the origin URL, or null where
   * unread. A slice line placing its branch elsewhere is never queued (#3805).
   * Absent reads null: every `owner/repo` placement then reads foreign, the
   * walk's own rule (`sliceForeignRepo`).
   */
  thisRepo?(): Promise<string | null>;
  /**
   * The planning repository as `owner/repo` where the plans come from a
   * declared `Plan source`, or `undefined` where they are this repository's
   * own. A slice line that places no repository is then never queued.
   */
  homeRepo?(): Promise<string | undefined>;
  /**
   * The foreign PRs the foreign PR store holds as merged, keyed
   * `owner/repo#N` (`foreignStoreMerged`) — the file the walk reads, never the
   * host. A foreign branch whose arrow names one counts settled for its wave.
   * Absent for none.
   */
  foreignMerged?(): Promise<ReadonlySet<string>>;
  /**
   * Whether the PR with this number merged, asked by number rather than listed.
   *
   * A listing and a lookup by number are separate requests on the host, and
   * one answered under a rate limit while the other refused (#1140). A lookup
   * that does not answer reads `unknown`.
   */
  viewLanded(number: number): Promise<LandedAnswer>;
  /**
   * Whether the host merged any PR for a QUEUED branch.
   *
   * **A DIFFERENT SUBJECT FROM {@link QueueWorld.sliceHasMerged}, WHICH IS WHY
   * IT IS A SECOND MEMBER.** That one asks about the branch an agent is
   * holding and answers a boolean, because `free.ts` reads it as *this agent
   * is done*. This one asks about work nobody holds, and its three-valued
   * answer is the point: a host that could not be asked must hold the slice
   * rather than offer it.
   */
  queuedHasLanded(branch: string): Promise<LandedAnswer>;
  /**
   * The refless branches a merge subject on the default branch proves landed,
   * per plan.
   *
   * Local git readings only, and no host call. A branch is proven for a plan
   * only where its merge is not contained in the commit that added the plan
   * file, so a reused name merged before the plan existed proves nothing.
   *
   * @param plans - the plans to answer for.
   * @param claimed - branch names to leave out; each one keeps its own host
   *   question.
   * @returns each plan's file to the branches proven for it, or `null` where
   *   the readings could not be taken.
   */
  subjectProven(
    plans: readonly PlanRecord[],
    claimed: ReadonlySet<string>,
  ): Promise<ReadonlyMap<string, ReadonlySet<string>> | null>;
  /** Whether a worker process is alive in this desk. */
  workerAlive(worktree: string): Promise<boolean>;
  /** Whether the desk carries a `PLOT-BLOCKED*` marker. */
  blocked(worktree: string): Promise<boolean>;
  /**
   * Whether an agent was handed this branch and wrote a marker rather than
   * working it.
   *
   * **A BRANCH, NOT A WORKTREE.** By the time the supervisor looks, the desk
   * that held the refusal may carry no manifest naming the branch at all — of
   * 250 desks measured 2026-10-03 behind one refused slice, the manifests had
   * already been cleared. {@link QueueWorld.blocked} answers for a desk an
   * agent is REGISTERED to; this answers for a branch no agent may still be
   * registered to, which is the queue's own question.
   *
   * Latches to false the moment the underlying record clears — the marker is
   * gone, or the record naming the branch is removed — so a daemon reads the
   * current refusal each pass rather than one it remembers.
   */
  refused(branch: string): Promise<boolean>;
  /**
   * Who refused the branch, why and when, asked only where {@link refused}
   * answered true. `null` where the record names nothing.
   */
  refusal?(branch: string): Promise<SliceRefusal | null>;
  /**
   * Whether a branch's remote-tracking ref exists.
   *
   * Asked only for a branch a plan names that the merged listing did not
   * settle — a local read, no host call.
   */
  remoteHead(branch: string): Promise<RemoteHeadAnswer>;
  /**
   * The commits a branch's ref holds ahead of the default branch, newest
   * first, for {@link claimTip}.
   *
   * **ASKED ONLY FOR A REF-BEARING, UNMERGED BRANCH A PLAN NAMES.** A `git log`
   * per ref across every remote ref this estate holds is the 14x cost
   * {@link readQueue}'s own comment on `mergedBranches` records for the
   * per-branch host call; this bound is what keeps the git-side reading from
   * repeating it.
   *
   * @param range - `<base ref>..origin/<branch>`, where the base ref is
   *   `origin/<default>` or a sprint plan's `origin/<sprint branch>`.
   */
  commitSubjects(range: string): Promise<PortResult<readonly CommitSubject[]>>;
  /** The tick's own clock reading, epoch milliseconds — a parameter so a test can pin it. */
  now(): number;
  /** The repository's default branch, for the range {@link commitSubjects} reads. */
  defaultBranch(): Promise<string>;
}

/**
 * What a hand-over is checked against, immediately before it is made.
 *
 * **ASKED ONLY FOR A BRANCH ABOUT TO BE HANDED OVER**, so at most the tick's
 * free agents pay for it — `startAgents` asks this world once per
 * `agent-assign` write, not once per queued slice.
 */
export interface HandOverWorld {
  /** The branch's remote ref, asked again at hand-over time. */
  remoteHead(branch: string): Promise<'present' | 'absent' | 'unknown'>;
  /** Whether the branch's work landed, asked again at hand-over time. */
  queuedHasLanded(branch: string): Promise<LandedAnswer>;
  /** The current time, epoch milliseconds — a parameter so a test can pin it. */
  now(): number;
}

/** The merged listing: the heads it named, and whether it answered whole. */
export interface MergedListing {
  /** Every head a merged PR names, from the rows that arrived. */
  merged: ReadonlySet<string>;
  /** Whether the listing answered in full; false on a failure or a partial answer. */
  whole: boolean;
  /**
   * The refusal's kind where the listing did not answer whole, else `null` —
   * or `delta` where it DID answer whole, by narrowing the host call against
   * the PR index rather than paying for the unconditional page.
   *
   * **IT TRAVELS WITH THE LISTING BECAUSE ONLY THE CALLER THAT ASKED CAN READ
   * IT.** `host.lastRefusal()` is the connector's most recent refusal, and a
   * later reading would name a different request's. The caller takes it beside
   * the answer, and {@link QueueReadings.mergedSet} carries it to the tick line.
   *
   * `delta` is not a refusal — it travels the same way for the same reason:
   * only `mergedBranches` knows which read path bought a whole answer, and the
   * tick line is the only other reader. `aged` travels the same way: a whole
   * plain listing asked because the last one was an hour old or older. So does
   * `store`: the store's MERGED rows answered with no host call.
   */
  kind: 'throttled' | 'secondary' | 'auth' | 'failed' | 'delta' | 'aged' | 'store' | null;
  /**
   * Whether the listing request itself failed, as against answering with a
   * refusal left behind.
   *
   * `whole: false` cannot separate the two, and the tick line names them apart:
   * a `partial` listing holds rows that may be incomplete, an `unaskable` one
   * holds none.
   */
  failed: boolean;
  /**
   * The read path that produced the answer: `delta`, `aged`, `store` or
   * `plain`. A failed aged listing that the same read answered with a delta
   * names `delta`. {@link MergedSetState.path} carries it to the tick line.
   */
  path: MergedSetPath;
  /** Why the read asked the plain listing; present only where `path` is `plain`. */
  plainReason?: MergedSetPlainReason;
  /** The store's `complete` flag as the read found it, or `none` where no store read. */
  storeComplete: boolean | 'none';
  /** The `--since` stamp of the delta the read asked; absent where it asked no delta. */
  since?: string;
  /** The host calls this read made, the difference of its `HostTally` across the read. */
  requests: number;
}

export type { QueuedBranch };

/**
 * Derives the queue from one plan — the board's call into the domain's fold.
 *
 * **THE DECISION IS `planQueue`'s.** The slice order, the merged-only
 * `settled` rule, the slug and the `waits:` hold live in
 * `packages/domain/src/rules/queue.ts` as a pure function.
 *
 * **IT ANSWERS NONE OF THE ASKED READINGS**, which is what `QueuedBranch`'s
 * `Omit` names: the brief, the landing and the refusal are questions for the
 * machine, the host and a worker's own record, and this function reads one
 * plan record.
 * `readQueue` asks them, under the bound documented there.
 *
 * @param plan - the plan, as the plan store parsed it.
 * @param claimed - the remote branches that exist.
 * @param merged - the branches the merged listing (and its fallback) named.
 * @param listingWhole - whether the merged listing answered in full.
 * @param base - the branch the plan was read from, without `origin/`; `''`
 *   for the default branch.
 * @param thisRepo - this repository as `owner/repo`, null where unread, or
 *   undefined to read no slice line as foreign.
 * @param homeRepo - the planning repository where the plan comes from a
 *   `Plan source`; absent for this repository's own plans.
 * @returns one entry per branch this plan has queued, in plan order.
 */
export const queueOfPlan = (
  plan: PlanRecord,
  claimed: ReadonlySet<string>,
  merged: ReadonlySet<string> = new Set<string>(),
  listingWhole = true,
  base = '',
  thisRepo?: string | null,
  homeRepo?: string,
): readonly QueuedBranch[] => planQueue(plan, claimed, merged, listingWhole, base, thisRepo, homeRepo);

/**
 * Reads the queue and the fleet, for one matching pass.
 *
 * **IT KEEPS NOTHING.** Every reading is re-taken, so a daemon restarted
 * mid-pass loses one pass's readings and no assignment — there is nothing to
 * lose, because the queue is a function of the plans, the refs and the briefs.
 *
 * The brief is asked only of a slice that could otherwise be handed over. It
 * is a `git cat-file` per branch, and asking it of a slice already held by its
 * plan's phase would pay for an answer nothing reads.
 *
 * **THE HOST IS ASKED UNDER THE SAME BOUND, AND HERE IT IS THE POINT RATHER
 * THAN A SAVING.** The brief is a local `git cat-file`; the landing question is
 * a call to the one reading with an account and a rate limit behind it. This
 * estate had **454 queued slices** on the tick that found the defect, and a
 * daemon asking the host about every one of them each minute would spend its
 * whole budget on branches three other words were already holding. So the
 * question goes to every claimable, briefed slice of a plan not in a finished
 * phase that the merged listing and the number lookup did not answer. The
 * slice may still be held by an earlier slice, a `waits:` line or a refusal
 * read after it. fleetd's merge memo bounds the cost: it holds a `not-merged`
 * or unanswered reading for 10 minutes and a `merged` one at any age, so an
 * unchanged branch costs one host call per 10 minutes rather than one per tick.
 *
 * **A SLICE NOBODY ASKED ABOUT READS `not-landed`, AND THAT IS SAFE HERE WHILE
 * `unknown` WOULD NOT BE.** It is unasked rather than unanswered: the slice is
 * already held by its plan, its ordering or a missing brief, so no hand-over
 * can follow it and the word only decides which reason gets printed.
 * `unknown` is reserved for a host that was ASKED and did not answer — the one
 * case where silence must withhold work.
 *
 * @param entries - the registry's manifests, as `readAgentRegistry` reports them.
 * @param world - what to read the estate through.
 * @returns the queue and the fleet, as one pass measured them.
 */
export const readQueue = async (
  entries: readonly AgentEntry[],
  world: QueueWorld,
): Promise<QueueReadings> => {
  const [mainPlans, sprintPlans, claimed] = await Promise.all([
    world.plans(),
    world.sprintPlans ? world.sprintPlans() : Promise.resolve([] as readonly BasedPlan[]),
    world.claimedBranches(),
  ]);
  // A SPRINT-ONLY PLAN IS QUEUED FROM ITS OWN BRANCH. Its slices carry that
  // branch as their base, so the brief gate and the desk read it there.
  const read: readonly BasedPlan[] = [...mainPlans.map((record) => ({ record, base: '' })), ...sprintPlans];
  // EACH UNFINISHED PLAN'S DECLARED BASE IS READ ONCE PER PASS, from the plan
  // file on its home. A finished plan queues nothing and keeps the base it was
  // read from.
  const resolved: (SliceBase | null)[] = [];
  for (const plan of read) resolved.push(await sliceBaseFor(plan, world));
  const based: readonly BasedPlan[] = read.map((plan, at) => {
    const answer = resolved[at];
    if (answer === null || answer === undefined) return plan;
    return { record: plan.record, home: answer.home, base: answer.kind === 'based' ? answer.base : answer.home };
  });
  const plans = based.map((each) => each.record);

  // WHICH REFLESS BRANCHES ALREADY MERGED, ASKED IN ONE CALL FOR THE WHOLE PASS.
  //
  // The host is the only thing that can separate *unstarted* from *landed*,
  // since merging deletes the ref and both end up refless.
  //
  // **IT IS ONE BUNDLED CALL, NEVER ONE PER BRANCH**, and that was measured
  // rather than assumed. A first version asked `prMerged` per branch: correct,
  // and it took the tick from 25 s to **357 s** across 426 branches on 136
  // multi-slice plans — a 14x bill on the one reading with an account and a
  // rate limit behind it, paid every 60 s. `mergedBranches` asks the host for
  // its merged PRs once and joins by head branch, which is what
  // `plot-fleet-scan.sh` has always done for the same question.
  //
  // SILENCE LEAVES THE SLICE BLOCKED. A failed reading yields an empty set, so
  // every branch stays outstanding and the slices behind it stay held.
  // Promoting on silence would hand an agent a slice whose predecessor may
  // still be running — the opposite of the reaper's direction, and stated here
  // because the two are easy to confuse.
  //
  // A LISTING THAT IS NOT WHOLE IS NOT THE LAST WORD. A known PR number is
  // asked by number, a request that answered on Bitbucket while the listing
  // returned HTTP 429 (#1140). `landedWithoutListing` bounds those lookups.
  //
  // A WHOLE LISTING NAMES THE HOST'S NEWEST MERGED PRs, UP TO ITS LIMIT — 500
  // on GitHub, 50 on Bitbucket (`registryd-main.ts`'s `mergedBranches`,
  // chosen by `host.backend()` so Bitbucket's own paged walk stays inside its
  // 3-request-per-refresh budget). A branch merged further back than the
  // limit is missing from an answer that is whole. The index's MERGED rows
  // join the set on every pass: a merged PR cannot revert, and the index
  // never says *not merged*, so a missing row settles nothing. On 2026-10-10
  // three slices and both their prerequisites sat more than 800 merges back
  // and were held on `waits` (#1454).
  const listing = await world.mergedBranches();
  const rows = await world.prIndexRows();
  // A FOREIGN SLICE IS NEVER QUEUED, AND ITS MERGE IS THE WALK'S (#3805): the
  // foreign PR store's merged keys settle it for its wave, as on the board.
  const thisRepo = world.thisRepo ? await world.thisRepo() : null;
  const homeRepo = world.homeRepo ? await world.homeRepo() : undefined;
  const foreignMerged = world.foreignMerged ? await world.foreignMerged() : new Set<string>();
  const merged = new Set([...listing.merged, ...indexMergedHeads(rows), ...foreignMergedBranches(plans, thisRepo, foreignMerged, homeRepo)]);
  const provenFor = await subjectProofOf(plans, claimed, merged, world);
  const answered = listing.whole
    ? new Map<string, LandedAnswer>()
    : await landedWithoutListing(plans, merged, provenFor, rows, world);
  // A REUSED NAME WITH A MERGED ANSWER HOLDS ITS SLICE: the merge may be the
  // other plan's, so the branch stays outstanding for its own plan and is held
  // as `branch-name-reused` with no host call.
  const reused = new Set(reusedSliceBranches(plans).map((r) => `${r.plan}\t${r.branch}`));

  // EVERY AGENT'S STATE IS READ ONCE, HERE, so the `assigned` map below and the
  // `agents` list built further down never ask `workerAlive`/`blocked` twice
  // for the same entry — a second read could answer differently and make the
  // hold and the agent list disagree about one desk.
  const states = await Promise.all(entries.map((entry) => stateOf(entry, world)));

  // WHICH BRANCHES A LIVE MANIFEST ALREADY NAMES, keyed by agent id. Built from
  // the registry's own manifests rather than from a ref, because a dispatch
  // writes the manifest before its claim push lands — the gap `whyNotReady`'s
  // `assigned` hold exists to close. ONLY `running` OR `waiting` COUNTS: a dead
  // agent's manifest is not an assignment, #1039's negative control.
  const assigned = new Map<string, string>();
  entries.forEach((entry, at) => {
    if (entry.branch === '') return;
    const state = states[at];
    if (state === 'running' || state === 'waiting') assigned.set(entry.branch, entry.session);
  });

  const slices: QueuedSlice[] = [];
  for (const [at, { record: plan, base, home = base }] of based.entries()) {
    const baseUnreadable = resolved[at]?.kind === 'held';
    // A FINISHED PLAN QUEUES NOTHING. Phase is one fact about the whole plan, so
    // the plan is skipped before any of its branches is read: no brief, no
    // landing, no entry for `whyNotReady` to hold on `waits` or `not-claimable`.
    // An unreadable or unrecognised phase is not finished and falls through.
    if (FINISHED_PHASES.includes(plan.phase)) continue;
    // THE PLAN'S SLICES ARE COLLECTED BEFORE ANY IS MARKED, because the mark is
    // a statement about the plan rather than about one branch: whether a slice
    // is held behind an unanswered landing cannot be known until every earlier
    // slice of the SAME plan has its answer. `behindUnknownLanding` is asked
    // once per plan and decides; nothing here does.
    const ofPlan: QueuedSlice[] = [];
    const ordered: PlanOrderedSlice[] = [];
    const ownMerged = new Set([...merged, ...provenFor(plan)]);
    const held = new Set([...ownMerged].filter((branch) => reused.has(`${plan.file}\t${branch}`)));
    for (const branch of held) ownMerged.delete(branch);
    for (const entry of queueOfPlan(
      plan,
      claimed,
      ownMerged,
      listing.whole,
      base,
      thisRepo,
      homeRepo,
    )) {
      const briefPresent = entry.claimable ? await world.briefPresent(entry.branch, home) : false;
      // THE HOLD NAMES WHERE IT LOOKED. Asked only of a claimable slice with no
      // brief, the one case the `no-brief` hold prints.
      const briefAt = entry.claimable && !briefPresent && world.briefAt !== undefined
        ? await world.briefAt(entry.branch, home)
        : undefined;
      const nameReused = held.has(entry.branch);
      const landed: LandedAnswer = nameReused
        ? 'unknown'
        // A BRANCH THE NUMBER LOOKUP ALREADY ANSWERED IS NOT ASKED AGAIN. Every
        // other branch goes to the per-branch question, as it did before the
        // listing could fail.
        : entry.claimable && briefPresent
          ? answered.get(entry.branch) ?? (await world.queuedHasLanded(entry.branch))
          : 'not-landed';
      // ASKED ONLY OF A CLAIMABLE SLICE, the same bound `whyNotReady` tests it
      // under: an unclaimable slice reads `not-claimable` regardless, and asking
      // would pay for an answer nothing reads.
      const refused = entry.claimable ? await world.refused(entry.branch) : false;
      const refusal = refused && world.refusal !== undefined ? await world.refusal(entry.branch) : null;
      const assignedTo = assigned.get(entry.branch) ?? '';
      const { slice, ...queued } = entry;
      ofPlan.push({
        ...queued,
        home,
        baseUnreadable,
        briefPresent,
        ...(briefAt !== undefined ? { briefAt } : {}),
        landed,
        ...(nameReused ? { nameReused } : {}),
        priorUnknown: false,
        refused,
        assignedTo,
        ...(refusal !== null ? { refusal } : {}),
      });
      // A held slice is outstanding, not unanswered: a later slice of the plan
      // reads `not-claimable` behind it rather than `prior-unknown`.
      ordered.push({ branch: entry.branch, slice, claimable: entry.claimable, landed: nameReused ? 'not-landed' : landed });
    }

    const behind = new Set(behindUnknownLanding(ordered));
    for (const slice of ofPlan) {
      slices.push(behind.has(slice.branch) ? { ...slice, priorUnknown: true } : slice);
    }
  }

  const agents: QueueAgent[] = [];
  for (const [at, entry] of entries.entries()) {
    agents.push({
      session: entry.session,
      worktree: entry.worktree,
      reading: {
        state: states[at],
        branch: entry.branch,
        sliceHasMerged: entry.branch === '' ? false : await world.sliceHasMerged(entry.branch),
      },
    });
  }

  const { orphaned, dead, claimedAt } = await claimReadingsOf(based, merged, assigned, world);
  const launchGraceMs = world.launchGraceMs ? world.launchGraceMs() : DEFAULT_LAUNCH_GRACE_MS;
  const launchPidBoundMs = world.pidLivenessBoundMs ? world.pidLivenessBoundMs() : DEFAULT_PID_LIVENESS_BOUND_MS;
  const launched = entries.map((entry, at): LaunchedEntry => ({ state: states[at], pid: entry.pid, startedAt: entry.startedAt }));
  const launchStarts = (withPid: boolean): readonly number[] =>
    launched
      .filter((entry) => entry.state === 'none' && (entry.pid !== '') === withPid && (!withPid || world.alive(entry.pid)))
      .map((entry) => Date.parse(entry.startedAt))
      .filter((at) => Number.isFinite(at));

  // THE LISTING'S STATE TRAVELS WITH THE SLICES IT EXPLAINS. Every `unknown`
  // landing and every slice held behind one came from this answer, and the tick
  // line prints it so a reader is not left to infer a host outage from a count.
  return {
    slices,
    agents,
    mergedSet: mergedSetOf(listing),
    orphanedClaims: orphaned,
    deadClaims: dead,
    defaultBranchRed: world.defaultBranchRed ? await world.defaultBranchRed() : false,
    verifying: world.verifying ? world.verifying() : 0,
    specRunning: world.specRunning ? world.specRunning() : 0,
    launchedUnregistered: launchedUnregisteredCount(launched, launchGraceMs, launchPidBoundMs, world.alive, world.now()),
    deadline: nextDeadline(
      { claimedAt, launchedAt: launchStarts(false), launchedPidAt: launchStarts(true) },
      { claimStaleMs: ORPHANED_CLAIM_AGE_MS, launchGraceMs, launchPidBoundMs },
      world.now(),
    ),
  };
};

/**
 * One plan's home and slice base for this pass.
 *
 * @param plan - the plan, with the branch it was read from.
 * @param world - what to read the estate through.
 * @returns `null` for a finished plan, which queues nothing; the world's
 *   `sliceBase` answer where it has one; else `based` with the plan's `home`
 *   (or its `base`) and its `base`.
 */
const sliceBaseFor = async (plan: BasedPlan, world: QueueWorld): Promise<SliceBase | null> => {
  if (FINISHED_PHASES.includes(plan.record.phase)) return null;
  if (world.sliceBase !== undefined) return world.sliceBase(plan);
  return { kind: 'based', home: plan.home ?? plan.base, base: plan.base };
};

/**
 * Which plan-named branches carry a claim ref nobody is working and nobody is
 * coming back for — two readings of the same per-branch pass.
 *
 * **ASKED ONLY FOR A REF-BEARING, UNMERGED BRANCH A PLAN NAMES**, and never a
 * deferred one — the plan gave that branch up, so a claim ref left on it is
 * not work waiting for anybody. The readings are the domain's own, through
 * {@link claimTip}, {@link orphanedClaims} and {@link deadClaims}; this only
 * joins the plans, the merged set and the `assigned` map this pass already
 * read against the two remaining git calls per branch.
 *
 * **`orphanedClaims` AND `deadClaims` NAME THE SAME BRANCHES.** Both read
 * the same ref, commits and holder, and both apply
 * {@link import('@plot-pm/domain/rules/claim').ORPHANED_CLAIM_AGE_MS}, so a
 * claim inside a dispatch's claim-then-manifest window is named by neither.
 * `deadClaims` answers in `claimAnswer`'s vocabulary; `orphanedClaims` is the
 * list the tick prints.
 *
 * The range is read against each plan's own base, `sliceBaseRef`, so a sprint
 * slice's claim is read against its sprint branch.
 *
 * @param plans - every plan on the estate, each with its base.
 * @param merged - the branches the merged listing (and its fallback) named.
 * @param assigned - branch to agent id, from a live manifest.
 * @param world - what to read the estate through.
 * @returns the branches each rule names, in plan order.
 */
const claimReadingsOf = async (
  plans: readonly BasedPlan[],
  merged: ReadonlySet<string>,
  assigned: ReadonlyMap<string, string>,
  world: QueueWorld,
): Promise<{ orphaned: readonly string[]; dead: readonly string[]; claimedAt: readonly number[] }> => {
  const defaultRef = `origin/${await world.defaultBranch()}`;
  const tickStartedAt = world.now();
  const readings: ClaimReading[] = [];
  const deadCandidates: DeadClaimReading[] = [];
  const seen = new Set<string>();
  for (const { record: plan, base } of plans) {
    for (const slice of plan.slices as readonly PlanRecordSlice[]) {
      for (const line of slice.branches) {
        if (line.deferred || merged.has(line.branch) || seen.has(line.branch)) continue;
        seen.add(line.branch);
        const ref = await world.remoteHead(line.branch);
        // A GIT CALL ONLY WHERE THE REF ITSELF SAYS SO. `commitSubjects` against
        // a branch with no ref is a failed `git log` call for nothing read, and
        // `claimTip` never reads it where `ref` already answers.
        const commits =
          ref === 'present'
            ? await world.commitSubjects(`${sliceBaseRef(base, defaultRef)}..origin/${line.branch}`)
            : ({ ok: false, why: 'unaskable' } as PortResult<readonly CommitSubject[]>);
        const claim = claimTip(ref, commits);
        const newest = commits.ok ? commits.value[0] : undefined;
        const holder = assigned.get(line.branch) ?? '';
        readings.push({
          branch: line.branch,
          claim,
          newestClaimAt: newest?.at ?? 0,
          assignedTo: holder,
        });
        deadCandidates.push({
          branch: line.branch,
          readings: { ref, commits, holders: holder === '' ? [] : [holder] },
          newestClaimAt: newest?.at ?? 0,
        });
      }
    }
  }
  return {
    orphaned: orphanedClaims(readings, tickStartedAt),
    dead: deadClaims(deadCandidates, tickStartedAt),
    claimedAt: readings.filter((reading) => reading.assignedTo === '' && reading.newestClaimAt > 0).map((reading) => reading.newestClaimAt),
  };
};

/**
 * How fully the listing answered, as the tick line reports it.
 *
 * `whole` carries no kind UNLESS the listing names `delta`, `aged` or `store` — the
 * cases a whole answer still has something worth printing, because they say
 * which read path bought it rather than naming a refusal. `unaskable` is a request that
 * failed and `partial` one that answered and left a refusal, and the two are
 * kept apart because their rows differ — a partial listing's rows may be
 * incomplete, an unaskable one has none.
 *
 * A listing that is not whole and names no kind reads `failed`: something
 * refused it, and `null` would print a state with no cause.
 *
 * The read's path, plain reason, store flag, delta stamp and request count are
 * copied as they are.
 *
 * @param listing - the merged listing, as the world answered it.
 * @returns the state, the refusal's kind and the read's path and cost.
 */
const mergedSetOf = (listing: MergedListing): MergedSetState => {
  const { path, plainReason, storeComplete, since, requests } = listing;
  const read = {
    path,
    storeComplete,
    requests,
    ...(plainReason === undefined ? {} : { plainReason }),
    ...(since === undefined ? {} : { since }),
  };
  if (listing.whole)
    return { state: 'whole', kind: listing.kind === 'delta' || listing.kind === 'aged' || listing.kind === 'store' ? listing.kind : null, ...read };
  return { state: listing.failed ? 'unaskable' : 'partial', kind: listing.kind ?? 'failed', ...read };
};

/** No branch, for a plan the merge subjects prove nothing about. */
const NONE: ReadonlySet<string> = new Set<string>();

/**
 * The branches a merge subject proves for each plan, as a lookup.
 *
 * **NO PROOF UNDER THE `'*'` SENTINEL.** `claimedBranches` answers `{'*'}` when
 * the ref list could not be read, and `'*'` names no branch. A subject naming
 * an in-flight branch would then settle it, so no proof is asked for.
 *
 * Names the listing already merged are left out with the claimed ones: the
 * proof adds nothing for them, and leaving them out saves their ancestry tests.
 *
 * @param plans - every plan on the estate.
 * @param claimed - the remote branches that exist.
 * @param merged - the heads the listing named.
 * @param world - what to read the estate through.
 * @returns a lookup from a plan to the branches proven for it, empty where
 *   nothing was proven or nothing could be asked.
 */
const subjectProofOf = async (
  plans: readonly PlanRecord[],
  claimed: ReadonlySet<string>,
  merged: ReadonlySet<string>,
  world: QueueWorld,
): Promise<(plan: PlanRecord) => ReadonlySet<string>> => {
  if (claimed.has('*')) return () => NONE;
  const proven = await world.subjectProven(plans, new Set([...claimed, ...merged]));
  return (plan) => proven?.get(plan.file) ?? NONE;
};

/**
 * Answers *did this land* for the branches the queue needs, without the listing.
 *
 * **ONLY THE BRANCHES THAT DECIDE ARE ASKED.** Per plan that is the unsettled
 * branches of the first slice that is not complete ({@link blockingBranches}).
 * When every one of them landed, the next slice is asked in the same pass, so a
 * plan whose earlier slices all merged reaches its queued slice in one pass.
 *
 * **A MERGED INDEX ROW ANSWERS FOR NO CALL.** {@link readQueue} folds those
 * rows into `merged` before this walk, so their branches are settled here
 * already. A known number costs one lookup, at most {@link VIEWS_PER_PASS} per pass. A branch past the cap reads
 * `unknown`; a branch with no number is left to the per-branch question. Either
 * way it stays unsettled, so the slices behind it stay held. Nothing is
 * promoted on a lookup that did not answer.
 *
 * It writes nothing. The board's refresh is the only writer of the PR index.
 *
 * @param plans - every plan on the estate.
 * @param merged - the heads the listing and the index's merged rows named;
 *   landed branches are added to it.
 * @param provenFor - the branches a merge subject proves, per plan. A proven
 *   branch is settled for its own plan only, and is asked nothing.
 * @param rows - the PR index's rows, as this pass read them.
 * @param world - what to read the estate through.
 * @returns the answers taken by index row or by number, keyed by branch.
 */
const landedWithoutListing = async (
  plans: readonly PlanRecord[],
  merged: Set<string>,
  provenFor: (plan: PlanRecord) => ReadonlySet<string>,
  rows: readonly PrIndexRow[],
  world: QueueWorld,
): Promise<ReadonlyMap<string, LandedAnswer>> => {
  const answered = new Map<string, LandedAnswer>();
  let views = 0;
  for (const plan of plans) {
    const proven = provenFor(plan);
    // THE ORDER'S OWN RULE: merged-only, as `planQueue` reads it. A claimed
    // branch still blocks this walk exactly as it blocks the queue's order.
    const landedHere = (branch: string): boolean =>
      settled(branch, merged) || proven.has(branch);
    for (;;) {
      const needed = blockingBranches(plan, landedHere);
      let moved = needed.length > 0;
      for (const branch of needed) {
        const known = knownPrFor(rows, branch);
        const source = landedSource(false, known);
        let answer: LandedAnswer | null = null;
        if (source === 'index') answer = 'landed';
        else if (source === 'number') {
          // PAST THE CAP A KNOWN NUMBER READS `unknown`. It is not sent to the
          // per-branch question, which asks the same listing that just failed.
          answer = views < VIEWS_PER_PASS ? await world.viewLanded(known.number as number) : 'unknown';
          views += 1;
        }
        if (answer !== null) answered.set(branch, answer);
        if (answer === 'landed') merged.add(branch);
        else moved = false;
      }
      if (!moved) break;
    }
  }
  return answered;
};

/**
 * The one process word {@link isAgentFree} tests, plus the one desk word that
 * withholds it.
 *
 * **`running` AND `waiting` ARE THE ONLY TWO THAT MATTER HERE**, and the rule
 * says why: it tests `state !== 'running'` and nothing else, so every other
 * process word is already refused by not being `running`. `waiting` is spelled
 * out because it is the one case where a LIVE process must not be handed work
 * — the agent is blocked on a person, holds a machine slot, and can take
 * nothing. `whyNotFree` prints it, so a reader gets *blocked on a person*
 * rather than *holds feature/x*.
 *
 * @param entry - the agent's manifest.
 * @param world - what to read the estate through.
 * @returns `running`, `waiting`, or `none`.
 */
const stateOf = async (entry: AgentEntry, world: QueueWorld): Promise<string> => {
  if (!(await world.workerAlive(entry.worktree))) return 'none';
  return (await world.blocked(entry.worktree)) ? 'waiting' : 'running';
};

/**
 * How long a launch with no recorded pid yet still counts, where a world
 * answers none — generous against the wrapper's fork-and-stamp delay (tens of
 * milliseconds, measured) and the daemon's own 60 s tick, far short of
 * `Worker bound`'s working day.
 */
const DEFAULT_LAUNCH_GRACE_MS = 30_000;

/**
 * How long a launch WITH a recorded, live pid still counts, where a world
 * answers none — its own `## Plot Config` key rather than `Worker bound`,
 * because the two answer different questions (#2486): one bounds a hung
 * agent's own run, this one bounds how long a stamped pid may age in a
 * manifest before it stops reading as a running agent.
 */
const DEFAULT_PID_LIVENESS_BOUND_MS = 8 * 60 * 60 * 1000;
