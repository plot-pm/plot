import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkNamesOf,
  checksWaitMsOf,
  mergeIdentity,
  nextMerge,
  slicePrNext,
  type DefaultBranchReading,
  type MergePorts,
  type MergeResult,
  type MergerAppReading,
  type SlicePrNextReadings,
  type SlicePrStep,
} from '@plot-pm/domain';
import { baseBranchFile, baseRepairFile, buildShell, defaultBranchFile, prIndexFile, releaseHoldPersonFile, prHoldPersonFile, repairRecordFile } from '@plot-pm/domain/adapters';
import { mergerAppHeld, type MergerAppReader } from '@plot-pm/domain/adapters/merger-app/merger-app-held';
import { releaseHoldFile } from '@plot-pm/domain/adapters/release-hold/release-hold-file';
import { apiForReads, hostForReads } from '@plot-pm/domain/adapters/host/process-host-reads';
import { refsRemoteGit } from '@plot-pm/domain/adapters/refs/refs-remote-git';
import { sprintScopeRef } from '@plot-pm/domain/adapters/sprint-scope-ref';
import { liveReviewRuns, readReviewStarts } from '@plot-pm/domain/adapters/review-start/review-start-node';
import { advanceReleaseHold, releaseHoldModeOf, RELEASE_HOLD_PASS_MS, type ReleaseHoldMode } from '@plot-pm/domain/rules/release-hold';
import { releaseRowOf } from '@plot-pm/domain/rules/release-hold-person';
import { releaseHoldable } from '@plot-pm/domain/rules/release-prepare';
import { REVIEW_START_BUDGET, reviewStartAllowed, type ReviewStart } from '@plot-pm/domain/rules/review-run';
import type { ReleaseHoldRecord } from '@plot-pm/domain/entities/release-hold';
import type { ReleaseHoldPersonRecord } from '@plot-pm/domain/entities/release-hold-person';
import type { ReleaseHoldStore } from '@plot-pm/domain/ports/release-hold';
import { personCommentHolds } from '@plot-pm/domain/rules/person-comment';
import { type NotOpenHold, notOpenHolds } from '@plot-pm/domain/rules/merge-not-open';
import { baseBranchRed } from '@plot-pm/domain/rules/default-branch';
import { MERGEABILITY_REASK_PASSES } from '@plot-pm/domain/rules/mergeability-reask';
import { shippedPathsOf } from '@plot-pm/domain/rules/bundle-commit';
import { DEFAULT_RELEASE_DIR, syncPathSet } from '@plot-pm/domain/rules/state-sync';
import { readUnsettled } from '@plot-pm/domain/workflows/unsettled-line';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { RunLogLine } from '@plot-pm/domain/ports/run-log';
import type { RepairMergeReading } from '@plot-pm/domain/rules/repair-pr';
import { readRepair, readStack, mergeAt } from '@plot-pm/domain/workflows/merge';
import { stackLineVerdict } from '@plot-pm/domain/rules/stack-verdict';
import { planNameOf, refsOf, runLogOf, scriptsOf, stateHomeOfOpts, type ActOptions } from './action-log.ts';
import { readAutoReview, REVIEW_BOUND_MS } from './auto-review.ts';
import { readConfig } from './config-reader.ts';
import { pidAlive } from './fleet-run.ts';
import { editHoldReader, type EditHoldReader } from './edit-hold-read.ts';

/** The `## Plot Config` key that names the GitHub App a merge runs as. */
export const MERGER_APP_KEY = 'Merger app';

/** What one merge tick did. */
export interface MergeTickResult {
  /** Each open row's step, in row order. */
  readonly steps: readonly { pr: number; step: SlicePrStep }[];
  /** Set where a merge was tried. */
  readonly merged?: { pr: number; head: string; result: MergeResult };
}

/** The (PR, head) pairs whose merge the host refused, for the daemon's life. */
export type MergeRefusals = Map<number, string>;

/** One PR's conversation hold: the head commit it was refused at and the time its record covers. */
export interface ConversationHold {
  readonly head: string;
  /** The later of the refusal's `conversationAt` and the row's `updatedAt`, as an ISO time. */
  readonly at: string;
  /** Which refusal set the hold; only `human-comment-open` is a person's comment. */
  readonly reason: 'human-comment-open' | 'human-comment-unread';
}

/**
 * The PRs refused `human-comment-open` or `human-comment-unread`, for the daemon's life.
 * A PR is skipped while its head and `updatedAt` are unchanged against the hold.
 */
export type ConversationHolds = Map<number, ConversationHold>;

/**
 * The PRs refused `pr-not-open`, for the daemon's life. A PR is skipped while
 * its head and `updatedAt` are unchanged against the hold, or either time does
 * not parse, and for at most `OPEN_SWEEP_MS` after the refusal.
 */
export type NotOpenHolds = Map<number, NotOpenHold>;

/** Whether a hold still covers a row: same head commit, and the row's `updatedAt` is not newer than the hold. */
const holds = (hold: ConversationHold | undefined, head: string, row: PrIndexRow): boolean => {
  return personCommentHolds(hold, { headSha: head, updatedAt: row.updatedAt });
};

/** The later of two ISO times; the one that parses where only one does, and the row's where neither does. */
const laterOf = (a: string | undefined, b: string | undefined): string => {
  const pa = a === undefined ? Number.NaN : Date.parse(a);
  const pb = b === undefined ? Number.NaN : Date.parse(b);
  if (Number.isNaN(pa)) return Number.isNaN(pb) ? '' : new Date(pb).toISOString();
  return Number.isNaN(pb) || pa >= pb ? new Date(pa).toISOString() : new Date(pb).toISOString();
};

/**
 * Appends one `merge` record for the one PR a tick tried, naming the identity
 * it merged as (`merged as app` / `merged as host`) or the refusal
 * (`failed: <reason>`).
 *
 * @param opts - where the fleet acts.
 * @param pr - the PR number the tick tried.
 * @param branch - the row's head branch name.
 * @param head - the commit the merge was pinned to.
 * @param result - `mergeAt`'s outcome.
 * @param identity - the identity {@link mergeIdentity} named for this tick.
 * @param now - epoch milliseconds.
 */
const logMergeAttempt = async (
  opts: ActOptions,
  pr: number,
  branch: string,
  head: string,
  result: MergeResult,
  identity: 'app' | 'host',
  now: number,
): Promise<void> => {
  const outcome = result.merged ? `merged as ${identity}` : `failed: ${result.reason}`;
  const line: RunLogLine = {
    plan: await planNameOf(opts, branch),
    branch,
    pr: String(pr),
    head,
    step: 'merge',
    outcome,
    at: new Date(now).toISOString(),
  };
  await runLogOf(opts).append(line);
};

/**
 * Appends one `merge-hold` record the first time a (PR, head, reason)
 * combination holds — the same dedup shape `auto-review.ts`'s
 * `logReviewStart` uses for `review-start`.
 *
 * @param opts - where the fleet acts.
 * @param row - the row that held.
 * @param reason - the hold reason `slicePrNext` answered.
 * @param logged - the hold keys already recorded, for the daemon's life.
 * @param now - epoch milliseconds.
 */
const logMergeHold = async (
  opts: ActOptions,
  row: PrIndexRow,
  reason: string,
  logged: Set<string>,
  now: number,
): Promise<void> => {
  const key = `${row.number}:${row.head}:${reason}`;
  if (logged.has(key)) return;
  logged.add(key);
  const line: RunLogLine = {
    plan: await planNameOf(opts, row.head),
    branch: row.head,
    pr: String(row.number),
    head: row.head,
    step: 'merge-hold',
    outcome: reason,
    at: new Date(now).toISOString(),
  };
  await runLogOf(opts).append(line);
};

/**
 * Reads the repair record's merge reading once for a tick.
 *
 * Reads nothing on a default branch that is not settled red, and nothing where
 * the record names no open row. The re-ask of the red commit's runs happens
 * here once, never once per row: the reading holds for every row.
 *
 * @param rows - the open rows.
 * @param defaultBranch - the tick's default-branch reading.
 * @param ports - the merge controller's ports.
 * @returns the reading, or `undefined` where the exception has nothing to read.
 */
const repairReading = async (
  rows: readonly PrIndexRow[],
  defaultBranch: DefaultBranchReading | null,
  ports: MergePorts,
): Promise<RepairMergeReading | undefined> => {
  const settled = defaultBranch?.settled;
  if (defaultBranch === null || settled === undefined || settled.state !== 'red' || ports.repair === undefined) return undefined;
  const record = await ports.repair.read();
  if (!record.ok || record.value === null) return undefined;
  const { repairPr, revertPr } = record.value;
  const named = rows.find((r) => r.number === repairPr || r.number === revertPr);
  if (named === undefined) return undefined;
  return readRepair(ports, defaultBranch.branch, settled, named.number);
};

/**
 * Reads the repair record's merge reading of each red sprint base, once for a tick.
 *
 * Reads a base's record only where its reading is red and fresh
 * ({@link baseBranchRed}), and re-asks the red commit's runs only where the
 * record names an open row into that base, once per base.
 *
 * @param rows - the open rows.
 * @param baseReadings - the tick's reading of each non-default base, by name.
 * @param ports - the merge controller's ports.
 * @param now - epoch milliseconds of the tick.
 * @returns the reading of each base the exception has something to read for.
 */
const baseRepairReadings = async (
  rows: readonly PrIndexRow[],
  baseReadings: ReadonlyMap<string, DefaultBranchReading | null> | undefined,
  ports: MergePorts,
  now: number,
): Promise<ReadonlyMap<string, RepairMergeReading>> => {
  const out = new Map<string, RepairMergeReading>();
  if (ports.baseRepair === undefined || baseReadings === undefined) return out;
  for (const [base, reading] of baseReadings) {
    const settled = reading?.settled;
    if (reading === null || settled === undefined || !baseBranchRed(base, reading, now, ports.checksWaitMs)) continue;
    const record = await ports.baseRepair(base).read();
    if (!record.ok || record.value === null || record.value.repairPr === undefined) continue;
    const named = rows.find((r) => r.number === record.value?.repairPr && r.base === base);
    if (named === undefined) continue;
    out.set(base, await readRepair({ ...ports, repair: ports.baseRepair(base) }, reading.branch, settled, named.number, 'base'));
  }
  return out;
};

/**
 * One tick of the merge arm over the open rows.
 *
 * Asks {@link slicePrNext} for every row, drops a row whose (PR, head) the
 * host refused earlier, and lets {@link nextMerge} pick the lowest PR number.
 * Calls `mergeAt` for that one PR only; the rest wait for the next pass. The
 * controller refuses what the tick cannot see (`head-moved`, red checks, a
 * moved tip), and a refusal is not retried here. A `host-refused` outcome is
 * recorded in `refused`, and that PR at that head is not tried again. A
 * `pr-not-open` outcome is recorded in `notOpen` with the row's `updatedAt`
 * and the pass's time, and that PR is not tried again until its head or its
 * `updatedAt` moves, or `OPEN_SWEEP_MS` (1 h) has passed. A `conflicting` or
 * `host-refused` outcome hands the PR to the PR pass: the tick sets the PR's
 * count in `mergeabilityOwed` to `MERGEABILITY_REASK_PASSES` (3), so the next
 * listings re-ask its mergeability. The tick writes nothing to the index, and
 * a merge or any other refusal sets no count.
 *
 * @param rows - the open rows.
 * @param readings - the readings that do not depend on the row.
 * @param ports - the merge controller's ports.
 * @param refused - the host-refused (PR, head) pairs; the caller keeps it across passes.
 * @param conversationHolds - the PRs refused `human-comment-open` or
 *   `human-comment-unread`; the caller keeps it across passes. A held PR is
 *   skipped, and the next candidate asked in the same pass, until its head
 *   differs or its row's `updatedAt` is newer than the hold. Absent, nothing is skipped.
 * @param notOpen - the PRs refused `pr-not-open`; the caller keeps it across
 *   passes. A held PR is skipped, and the next candidate asked in the same
 *   pass, until its head differs, its row's `updatedAt` is newer than the
 *   hold, or `OPEN_SWEEP_MS` has passed since the refusal. A row with no
 *   `updatedAt`, or an unparseable one, stays held until that bound.
 *   Absent, nothing is skipped and nothing is recorded.
 * @param pidAlive - whether a review run's pid is alive.
 * @param opts - where the fleet acts; `undefined` logs nothing (unit tests that pass no `ActOptions`).
 * @param logged - the merge-hold keys already recorded, for the daemon's life.
 * @param recheck - reads the `Merger app` key again immediately before a merge
 *   as the App; a reading that no longer merges as the App starts no merge.
 *   Absent, the merge goes on the reading in `readings`.
 * @param mergeabilityOwed - the PR pass's owed mergeability re-asks by PR
 *   number; the caller owns it. Absent, a fresh map that nothing reads.
 * @returns every row's step and the merge attempt, if any.
 */
export const mergeTick = async (
  rows: readonly PrIndexRow[],
  readings: Omit<SlicePrNextReadings, 'row' | 'reviewRun' | 'reviewStarts' | 'baseReading' | 'baseRepairMerge' | 'prHold' | 'editHold' | 'stack'> & {
    /** The reading kept for each non-default base among the rows, keyed by base name. */
    baseReadings?: ReadonlyMap<string, DefaultBranchReading | null>;
    /** Reads each row's head branch's edit hold; absent reads no edit hold. */
    editHolds?: EditHoldReader;
  },
  ports: MergePorts,
  refused: MergeRefusals,
  repoRoot: string,
  pidAlive: (pid: number) => boolean,
  opts?: ActOptions,
  logged: Set<string> = new Set(),
  recheck?: () => MergerAppReading,
  conversationHolds?: ConversationHolds,
  notOpen?: NotOpenHolds,
  mergeabilityOwed: Map<number, number> = new Map(),
): Promise<MergeTickResult> => {
  const repairMerge = readings.repairMerge ?? (await repairReading(rows, readings.defaultBranch, ports));
  const live = liveReviewRuns(repoRoot, pidAlive, readings.now, REVIEW_BOUND_MS);
  const { baseReadings, editHolds, ...shared } = readings;
  const baseRepairMerges = await baseRepairReadings(rows, baseReadings, ports, readings.now);
  // A person's hold, read once per pass for every row whatever its base; a failed read holds.
  const prHolds = await Promise.all(rows.map(async (row) => {
    const read = await ports.prHold.read(row.number);
    return read.ok ? read.value : ('unaskable' as const);
  }));
  // An edit hold, read once per pass for every row's head branch; a failed read holds.
  const rowEditHolds = editHolds === undefined ? [] : await Promise.all(rows.map((row) => editHolds(row.head)));
  const stepOf = (row: PrIndexRow, i: number, stack?: SlicePrNextReadings['stack']): SlicePrStep => {
    const run = live?.find((e) => e.pr === row.number) ?? null;
    return slicePrNext({
      ...shared,
      baseReading: baseReadings?.get(row.base ?? '') ?? null,
      ...(baseRepairMerges.has(row.base ?? '') ? { baseRepairMerge: baseRepairMerges.get(row.base ?? '') } : {}),
      ...(repairMerge === undefined ? {} : { repairMerge }),
      row,
      prHold: prHolds[i] ?? 'unaskable',
      ...(editHolds === undefined ? {} : { editHold: rowEditHolds[i] ?? 'unaskable' }),
      ...(stack === undefined ? {} : { stack }),
      reviewRun: run === null ? null : { head: run.head, pid: run.pid, startedAt: run.startedAt, live: true },
      reviewStarts: null,
    });
  };
  // A PR held only for its own paths reads them and the merge-tree: 2 local git calls, no host call.
  const tip = readings.defaultBranch?.headSha;
  const lineNeedsPr = readings.unsettled !== undefined && tip !== undefined
    && stackLineVerdict(readings.unsettled, readings.pathSet ?? []).verdict === 'needs-pr';
  const rowSteps = await Promise.all(rows.map(async (row, i) => {
    const first = stepOf(row, i);
    if (!lineNeedsPr || tip === undefined || row.headSha === undefined || first.step !== 'hold' || first.reason !== 'merge-in-flight') {
      return { row, pr: row.number, step: first };
    }
    return { row, pr: row.number, step: stepOf(row, i, await readStack(ports.refs, tip, row.headSha)) };
  }));
  const steps = rowSteps.map(({ pr, step }) => ({ pr, step }));
  if (opts !== undefined) {
    await Promise.all(
      rowSteps
        .filter(({ step }) => step.step === 'hold' && step.reason.startsWith('merger-app-'))
        .map(({ row, step }) => logMergeHold(opts, row, (step as { reason: string }).reason, logged, readings.now)),
    );
  }
  const candidates = rowSteps.map(({ row, pr, step }) => {
    if (step.step !== 'merge') return { pr, step };
    if (refused.get(pr) === step.head) return { pr, step: { step: 'none', why: 'host-refused' } as SlicePrStep };
    if (holds(conversationHolds?.get(pr), step.head, row)) return { pr, step: { step: 'none', why: 'human-comment' } as SlicePrStep };
    if (notOpenHolds(notOpen?.get(pr), { headSha: step.head, updatedAt: row.updatedAt }, readings.now)) return { pr, step: { step: 'none', why: 'pr-not-open' } as SlicePrStep };
    return { pr, step };
  });
  const pick = nextMerge(candidates);
  if (pick === null) return { steps };
  // THE KEY IS READ AGAIN BEFORE A MERGE AS THE APP: the held reading may be
  // older than the key file, and the next pass holds on the fresh reading.
  if (recheck !== undefined && mergeIdentity(readings.backend, readings.mergerApp).identity === 'app') {
    if (mergeIdentity(readings.backend, recheck()).identity !== 'app') return { steps };
  }
  const result = await mergeAt(ports, pick.pr, pick.head);
  if (!result.merged && result.reason === 'host-refused') refused.set(pick.pr, pick.head);
  if (!result.merged && (result.reason === 'conflicting' || result.reason === 'host-refused')) {
    mergeabilityOwed.set(pick.pr, MERGEABILITY_REASK_PASSES);
  }
  if (!result.merged && result.reason === 'pr-not-open') {
    const row = rowSteps.find(({ pr }) => pr === pick.pr)?.row;
    notOpen?.set(pick.pr, { head: pick.head, at: row?.updatedAt ?? '', since: readings.now });
  }
  if (!result.merged && (result.reason === 'human-comment-open' || result.reason === 'human-comment-unread')) {
    const row = rowSteps.find(({ pr }) => pr === pick.pr)?.row;
    conversationHolds?.set(pick.pr, { head: pick.head, at: laterOf(result.conversationAt, row?.updatedAt), reason: result.reason });
  }
  if (opts !== undefined) {
    const branch = rowSteps.find(({ pr }) => pr === pick.pr)?.row.head ?? pick.head;
    const identity = mergeIdentity(readings.backend, readings.mergerApp).identity === 'app' ? 'app' : 'host';
    await logMergeAttempt(opts, pick.pr, branch, pick.head, result, identity, readings.now);
  }
  return { steps, merged: { ...pick, result } };
};

/**
 * The paths Plot's own commits change: the sync path set and the generated
 * board bundles `packages/board/build.ts` declares.
 *
 * @param opts - where the fleet acts.
 * @returns the set; without a readable `build.ts` it holds the sync paths only.
 */
export const plotPathSetOf = (opts: ActOptions): readonly string[] => {
  const dirs = {
    planDir: readConfig(opts, 'Plan directory', 'docs/plans/'),
    activeIndex: readConfig(opts, 'Active index', 'docs/plans/active/'),
    deliveredIndex: readConfig(opts, 'Delivered index', 'docs/plans/delivered/'),
    sprintDir: readConfig(opts, 'Sprint directory', 'docs/sprints/'),
    releaseDir: DEFAULT_RELEASE_DIR,
  };
  const build = join(opts.repoRoot, 'packages/board/build.ts');
  let shipped: readonly string[] = [];
  try {
    if (existsSync(build)) shipped = shippedPathsOf(readFileSync(build, 'utf8'));
  } catch {
    shipped = [];
  }
  return [...syncPathSet(dirs), ...shipped];
};

/** The `## Plot Config` key that turns fleetd's automatic release hold on. */
export const RELEASE_HOLD_KEY = 'Release hold';

/** What one merge pass reads to advance the automatic release hold. */
export interface ReleaseHoldPassInputs {
  readonly mode: ReleaseHoldMode;
  /** Every PR index row, OPEN or not. */
  readonly rows: readonly PrIndexRow[];
  readonly defaultBranchName: string | undefined;
  readonly autoReview: boolean;
  /** The review start records, or `null` where unread. */
  readonly starts: readonly ReviewStart[] | null;
  /** The person hold file's record, or `null`. */
  readonly person: ReleaseHoldPersonRecord | null;
  readonly now: number;
  /** `Checks wait`, the budget per release PR. */
  readonly boundMs: number;
}

/**
 * Advances fleetd's automatic release hold for one merge pass and writes the
 * record `advanceReleaseHold` answers, where it answers a new one.
 *
 * @param store - the automatic hold file.
 * @param inputs - the pass's readings.
 * @returns the record the merge arm reads: the written or unchanged record, or
 *   `null` where the read or the write failed, which holds nothing.
 */
export const releaseHoldPass = async (
  store: ReleaseHoldStore,
  inputs: ReleaseHoldPassInputs,
): Promise<ReleaseHoldRecord | null> => {
  const read = await store.read();
  if (!read.ok) return null;
  const record = read.value;
  const row =
    releaseRowOf(inputs.rows, inputs.defaultBranchName) ??
    (record === null ? undefined : inputs.rows.find((r) => r.number === record.pr)) ??
    null;
  const head = row?.headSha ?? '';
  const start = inputs.starts?.find((s) => s.pr === row?.number) ?? null;
  const next = advanceReleaseHold(
    record,
    {
      mode: inputs.mode,
      row,
      holdable: row === null ? 'not-open' : releaseHoldable(row, null, inputs.defaultBranchName),
      autoReview: inputs.autoReview,
      // An unread start record allows the start, as the review pass reads it.
      reviewStart: head === '' ? 'ok' : reviewStartAllowed(start, head, REVIEW_START_BUDGET, inputs.now),
      person: inputs.person,
      passMs: RELEASE_HOLD_PASS_MS,
    },
    inputs.now,
    inputs.boundMs,
  );
  if (next.record === record || next.record === null) return next.record;
  const wrote = await store.write(next.record);
  return wrote.ok ? next.record : null;
};

/**
 * Runs the merge tick on the daemon's loop.
 *
 * Reads the PR index, the default-branch reading, the active sprint's scope
 * and the config fresh, then calls {@link mergeTick}. Reads nothing and merges
 * nothing where there is no reading, no store or no open row. The newest
 * merged row stands in for a merge the on-disk reading has not seen yet.
 *
 * @param opts - where the fleet acts.
 * @param refused - the host-refused pairs, kept by the caller for the daemon's life.
 * @param conversationHolds - the conversation holds, kept by the caller for the daemon's life.
 * @param notOpen - the `pr-not-open` holds, kept by the caller for the daemon's life.
 * @param mergeabilityOwed - the PR pass's owed mergeability re-asks, which {@link mergeTick} hands a conflicting or host-refused PR to.
 * @param now - epoch milliseconds.
 * @param alive - whether a pid is alive.
 * @param logged - the merge-hold keys already recorded, for the daemon's life.
 * @param mergerApp - holds whether the `Merger app` key is usable, and reads it
 *   again before a merge; a reader of its own by default. A caller that runs
 *   many passes passes one reader, so the check runs once per process.
 * @returns the tick's result, or `null` where nothing was read to act on,
 *   including where the state home is unread.
 */
export const runAutoMergePass = async (
  opts: ActOptions,
  refused: MergeRefusals,
  now: number = Date.now(),
  alive: (pid: number) => boolean = pidAlive,
  logged: Set<string> = new Set(),
  mergerApp: MergerAppReader = mergerAppHeld(),
  conversationHolds?: ConversationHolds,
  notOpen?: NotOpenHolds,
  mergeabilityOwed: Map<number, number> = new Map(),
): Promise<MergeTickResult | null> => {
  const context = { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir };
  // The conversation read is in-process only: the host this process composed
  // at start answers it, and the shell host answers `unaskable`.
  const host = opts.hostAdapter ?? hostForReads(context);
  const backend = await host.backend();
  if (!backend.ok) return null;
  const store = await prIndexFile({ cwd: opts.repoRoot }).read(backend.value);
  if (!store.ok || store.value === null) return null;
  const rows = store.value.rows.filter((row) => row.state === 'OPEN');
  if (rows.length === 0) return null;
  const home = stateHomeOfOpts(opts);
  if (home === null) return null;

  const defaultBranches = defaultBranchFile(home);
  const reading = await defaultBranches.read();
  const defaultBranch: DefaultBranchReading | null = reading.ok ? reading.value : null;
  if (defaultBranch === null) return null;

  const scripts = scriptsOf(opts);
  const refs = refsOf(opts);
  const scope = await sprintScopeRef(refs, scripts, `origin/${defaultBranch.branch}`);
  const merged = store.value.rows
    .filter((row) => row.state === 'MERGED' && !row.draft && row.mergedAt !== undefined)
    .map((row) => row.mergedAt as string)
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  const checksWaitMs = checksWaitMsOf(readConfig(opts, 'Checks wait', '3600'));
  const remote = refsRemoteGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });
  const plotPaths = plotPathSetOf(opts);
  const releaseHoldPerson = releaseHoldPersonFile(home);
  const releaseRecord = await releaseHoldPerson.read();
  const personRecord = releaseRecord.ok ? releaseRecord.value : null;
  const autoReview = readAutoReview(opts).autoReview;
  // fleetd is the one writer of the automatic hold file, and decides nothing beyond `advanceReleaseHold`.
  const releaseHoldAuto = releaseHoldFile(home);
  const autoRecord = await releaseHoldPass(releaseHoldAuto, {
    mode: releaseHoldModeOf(readConfig(opts, RELEASE_HOLD_KEY, 'off')),
    rows: store.value.rows,
    defaultBranchName: defaultBranch.branch,
    autoReview,
    starts: readReviewStarts(opts.repoRoot),
    person: personRecord,
    now,
    boundMs: checksWaitMs,
  });
  const ports: MergePorts = {
    host,
    scripts,
    defaultBranch: defaultBranches,
    baseBranch: (base) => baseBranchFile(home, base),
    baseRepair: (base) => baseRepairFile(home, base),
    refs: { ...refs, remoteSha: remote.remoteSha },
    checksWaitMs,
    now: () => now,
    requireReading: true,
    caller: 'fleetd',
    repair: repairRecordFile(home),
    // A person's hold of one PR; fleetd reads it and never writes it.
    prHold: prHoldPersonFile(home),
    // The composed client reads a `<workflow>/<job>` check's jobs; the script
    // reads none, so the repair exception would fold the red commit `unknown`.
    build: await buildShell({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }, apiForReads(context)),
    checks: checkNamesOf(readConfig(opts, 'Default branch checks', '')),
    mergeChecks: checkNamesOf(readConfig(opts, 'Merge checks', '')),
    plotPaths,
    // fleetd reads the person hold and never writes it; it writes the automatic hold above.
    releaseHold: {
      record: releaseHoldPerson,
      auto: releaseHoldAuto,
      rows: async () => {
        const fresh = await prIndexFile({ cwd: opts.repoRoot }).read(backend.value);
        return fresh.ok ? { ok: true, value: fresh.value?.rows ?? [] } : fresh;
      },
    },
  };
  // Read once per tick: the line depends on the reading, not on a PR.
  const unsettled =
    defaultBranch.settled?.state === 'green'
      ? await readUnsettled(refs, defaultBranch.settled.sha, defaultBranch.headSha)
      : undefined;
  const baseReadings = new Map<string, DefaultBranchReading | null>();
  for (const base of new Set(rows.map((row) => row.base ?? ''))) {
    if (base === '' || base === defaultBranch.branch) continue;
    const read = await baseBranchFile(home, base).read();
    baseReadings.set(base, read.ok ? read.value : null);
  }
  return mergeTick(
    rows,
    {
      defaultBranchName: defaultBranch.branch,
      baseReadings,
      // A person's edit hold and an amendment run; fleetd reads both files and never writes them.
      editHolds: editHoldReader(home),
      newestMerged: merged[0] === undefined ? null : { mergedAt: merged[0] },
      pathSet: plotPaths,
      ...(unsettled === undefined ? {} : { unsettled }),
      scope,
      verdict: { read: 'absent' },
      defaultBranch,
      ...(personRecord !== null || autoRecord !== null
        ? { release: { rows: store.value.rows, record: personRecord, auto: autoRecord } }
        : {}),
      desk: { dead: false, why: 'live' },
      backend: backend.value,
      mergerApp: backend.value === 'github' ? mergerApp.held(context) : undefined,
      config: {
        autoReview,
        reviewBoundMs: 0,
        startBudget: 0,
        checksWaitMs,
      },
      now,
    },
    ports,
    refused,
    opts.repoRoot,
    alive,
    opts,
    logged,
    () => mergerApp.fresh(context),
    conversationHolds,
    notOpen,
    mergeabilityOwed,
  );
};
