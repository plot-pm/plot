import {
  decodeSliceSpend,
  isRunLine,
  type RunModelSpend,
  type SliceSpendRun,
  type SliceSpendSeal,
} from '../entities/slice-spend.ts';
import type { SliceSpendRecord } from '../ports/slice-spend.ts';
import type { AgentRunResult } from '../ports/agent-run.ts';
import type { PlanSpend } from '../rules/plan-spend.ts';
import { planSpend } from '../rules/slice-spend-record.ts';
import { tokensForBranch, type SliceTokens, type TokenCounts } from '../rules/slice-tokens.ts';
import { readSpend, type SpendRead } from '../rules/slice-spend-record.ts';

/**
 * Why a slice's spend was not recorded.
 *
 * **EVERY ONE OF THESE RECORDS NOTHING RATHER THAN A ZERO**, which is the
 * failure the whole plan is built to avoid: a recorded zero is
 * indistinguishable from a free run, and a sum over one is wrong in the
 * direction nobody checks.
 *
 * - `no-branch` — the caller named no branch. A record is ABOUT a branch, so
 *   one naming none cannot be attributed, the same refusal `seal_declaration`
 *   makes.
 * - `transcripts-unreadable` — the desk's transcript directory could not be
 *   read. Distinct from finding nothing in it.
 * - `no-turns` — the transcripts were read and this branch contributed no
 *   recognised turn. The honest absence.
 * - `run-lines-only` — every session that carried this branch's turns already
 *   has a run line in the record. An SDK-only slice gets no seal line; writing
 *   one would double-count a session's cost under two different line shapes.
 * - `write-failed` — the record could not be appended.
 */
export type SpendWriteRefusal =
  | 'no-branch'
  | 'transcripts-unreadable'
  | 'no-turns'
  | 'run-lines-only'
  | 'write-failed';

/** What {@link recordSliceSpend} did. */
export type SpendWriteOutcome =
  | { ok: true; record: SliceSpendSeal }
  | { ok: false; refusal: SpendWriteRefusal };

/** What {@link unsealedTokens} read: the sum, or why there is none. */
type UnsealedRead =
  | { ok: true; totals: SliceTokens }
  | { ok: false; refusal: 'transcripts-unreadable' | 'run-lines-only' | 'no-turns' };

/**
 * Sums one branch's desk transcripts over the sessions the record holds no run
 * line for, and writes nothing.
 *
 * @param record - the port that reads transcripts and keeps the record.
 * @param input - the desk and the branch.
 * @returns the branch's totals over those sessions; `transcripts-unreadable`
 *   where the desk's transcripts could not be read, `run-lines-only` where
 *   every session has a run line, `no-turns` where no session carried a turn
 *   on the branch.
 */
const unsealedTokens = async (
  record: SliceSpendRecord,
  input: { worktree: string; branch: string },
): Promise<UnsealedRead> => {
  const existing = await record.lines();
  const runSessions = new Set<string>();
  if (existing.ok) {
    for (const line of existing.value) {
      const decoded = decodeSliceSpend(line);
      if (decoded === null) continue;
      if (decoded.branch !== input.branch) continue;
      if (!isRunLine(decoded)) continue;
      runSessions.add(decoded.sessionId);
    }
  }

  const sessions = await record.sessions(input.worktree);
  // READ THE EXIT CODE, NOT THE EMPTINESS. An unreadable directory and an empty
  // one are different answers, and only one of them says the run was free.
  if (!sessions.ok) return { ok: false, refusal: 'transcripts-unreadable' };

  const sealable = sessions.value.filter((session) => !runSessions.has(session.sessionId));
  if (sessions.value.length > 0 && sealable.length === 0) {
    return { ok: false, refusal: 'run-lines-only' };
  }

  const totals = tokensForBranch(
    sealable.map((session) => session.lines),
    input.branch,
  );
  if (totals === null) return { ok: false, refusal: 'no-turns' };
  return { ok: true, totals };
};

/**
 * Sums one counter set into another, returning a new one.
 */
const addTokens = (a: TokenCounts, b: TokenCounts): TokenCounts => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheCreationTokens: a.cacheCreationTokens + b.cacheCreationTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
});

/** A zero of every counter. */
const zeroTokens = (): TokenCounts => ({ inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 });

/** What {@link readSliceTokens} read for one branch. */
export type SliceTokensRead =
  | { readonly kind: 'read'; readonly tokens: TokenCounts }
  | { readonly kind: 'unread'; readonly reason: string };

/**
 * Reads what one slice has spent in tokens so far: the record's derived total
 * for the branch plus the desk's transcripts the record holds no line for yet.
 * Writes nothing.
 *
 * A branch with no record line and no turn in its transcripts reads zero.
 *
 * @param record - the port that reads transcripts and keeps the record.
 * @param input - the desk and the branch.
 * @returns the summed counters; `unread`, with the reason, where the record or
 *   the desk's transcripts could not be read.
 */
export const readSliceTokens = async (
  record: SliceSpendRecord,
  input: { worktree: string; branch: string },
): Promise<SliceTokensRead> => {
  const sealed = await readSliceSpend(record, input.branch);
  if (sealed.state === 'unreadable') return { kind: 'unread', reason: 'the slice-spend record could not be read' };
  const unsealed = await unsealedTokens(record, input);
  if (!unsealed.ok && unsealed.refusal === 'transcripts-unreadable') {
    return { kind: 'unread', reason: "the desk's session transcripts could not be read" };
  }
  const base = sealed.tokens ?? zeroTokens();
  return { kind: 'read', tokens: unsealed.ok ? addTokens(base, unsealed.totals.tokens) : base };
};

/**
 * Sums a desk's transcripts for one branch and appends the record.
 *
 * **CALLED AT `seal_declaration`, WHICH IS THE ONLY MOMENT THAT KNOWS WHICH
 * BRANCH JUST FINISHED.** It runs before `--next` is asked and before any hop
 * moves `$PLOT_BRANCH`. A worker does not exit between slices — it seals,
 * clears the manifest branch, blocks in `wait_for_work`, resets the desk and
 * loops — so a sum taken at worker exit would charge every slice the worker
 * ever held to whichever branch it held last. Of the 12 largest worker
 * transcripts, 3 already span two branches.
 *
 * **COST IS NOT THE ARGUMENT FOR WRITING ONCE.** Measured over 1,966 worker
 * transcripts: largest 7.7 MiB, median 6.9 KiB, and a full four-counter sum
 * over the largest takes 90–250 ms. A cheap scan at the right moment beats an
 * expensive one at the wrong moment.
 *
 * **THE BOUND PATH RECORDS NOTHING, AND THAT IS A STATED GAP.**
 * `seal_declaration` runs on exactly one path — `run_bounded` returned 0 — so a
 * worker killed by the `Worker bound` or ended by the WorkerMonitor never
 * reaches this. For a declaration that absence is load-bearing; for a spend it
 * inverts, because a worker that burned the full bound is the most expensive
 * run there is. **A rollup over these records is therefore biased LOW in a
 * direction nobody can see from the records alone**, and a reader must be told
 * so. It is not fixed here: a write on the bound path is a second write site
 * with its own failure modes.
 *
 * **SKIPS A SESSION THE RECORD ALREADY HOLDS A RUN LINE FOR.** An SDK run
 * writes its own line per run, carrying more than this sum can see (subagents,
 * compaction) — summing its transcript again into a seal would both
 * double-count that session's cost and under-report it against the run line's
 * own figure. So this reads the record FIRST, collects every `sessionId` this
 * branch already has a run line for, and excludes those sessions before
 * summing. A `command`-only slice has none to exclude and is sealed exactly as
 * before; an SDK-only slice excludes every session and gets no seal line at
 * all (`run-lines-only`); a slice that changed runner mid-flight seals only
 * its remaining `command` sessions.
 *
 * @param record - the port that reads transcripts and keeps the record.
 * @param input - the desk that finished, the branch it held, and the time.
 * @returns the record written, or why nothing was.
 */
export const recordSliceSpend = async (
  record: SliceSpendRecord,
  input: { worktree: string; branch: string; at: string },
): Promise<SpendWriteOutcome> => {
  if (input.branch === '' || input.worktree === '') return { ok: false, refusal: 'no-branch' };

  const unsealed = await unsealedTokens(record, input);
  if (!unsealed.ok) return unsealed;
  const totals = unsealed.totals;

  const written: SliceSpendSeal = {
    branch: totals.branch,
    at: input.at,
    tokens: totals.tokens,
    turns: totals.turns,
    models: [...totals.models],
  };
  const appended = await record.append(written);
  if (!appended.ok) return { ok: false, refusal: 'write-failed' };
  return { ok: true, record: written };
};

/**
 * Why a run's line was not recorded.
 *
 * - `no-branch` — the caller named no branch; a line is ABOUT a branch, the
 *   same refusal {@link recordSliceSpend} makes.
 * - `no-cost` — the connector reported no cost for this run, or no cost for
 *   one of its models. Writing `0` in its place would read as "this run was
 *   free" to every later summer, the same failure a recorded zero causes
 *   everywhere else in this record.
 * - `write-failed` — the record could not be appended.
 */
export type RunWriteRefusal = 'no-branch' | 'no-cost' | 'write-failed';

/** What {@link recordSliceRun} did. */
export type RunWriteOutcome = { ok: true; record: SliceSpendRun } | { ok: false; refusal: RunWriteRefusal };

/**
 * Appends one SDK run's line, carrying forward the session's own cumulative
 * figures rather than summing anything.
 *
 * **CALLED BY THE RUN THAT PRODUCED THE RESULT, NEVER BY A LATER READER.** The
 * same rule {@link recordSliceSpend}'s doc states for the seal: the writer is
 * the one moment that knows which run this was, and a decision reads the
 * record afterward rather than a live session.
 *
 * **WRITES THE FIGURES VERBATIM.** `result.usageByModel` and `result.costUsd`
 * are already the session's cumulative totals (`AgentRunResult`'s own
 * contract) — this does not add, scale or otherwise recompute them. `turns` is
 * the one field that is this run's own count, not cumulative, because the SDK
 * reports no cumulative turn figure.
 *
 * Each model's `costUsd` is the connector's per-model figure
 * (`AgentRunResult.costUsdByModel`), and the line's `costUsd` is its total.
 *
 * @param record - the port that keeps the record.
 * @param input - the branch and role the run worked under, and when it ended.
 * @param result - what the run produced.
 * @returns the line written, or why nothing was.
 */
export const recordSliceRun = async (
  record: SliceSpendRecord,
  input: { branch: string; role: string; at: string },
  result: AgentRunResult,
): Promise<RunWriteOutcome> => {
  if (input.branch === '') return { ok: false, refusal: 'no-branch' };
  if (result.costUsd === null) return { ok: false, refusal: 'no-cost' };
  const models: Record<string, RunModelSpend> = {};
  for (const [model, usage] of Object.entries(result.usageByModel)) {
    const costUsd = result.costUsdByModel[model];
    if (costUsd === undefined) return { ok: false, refusal: 'no-cost' };
    models[model] = { ...usage, costUsd };
  }

  const written: SliceSpendRun = {
    kind: 'run',
    branch: input.branch,
    at: input.at,
    sessionId: result.sessionId,
    role: input.role,
    models,
    costUsd: result.costUsd,
    turns: result.turns,
  };
  const appended = await record.append(written);
  if (!appended.ok) return { ok: false, refusal: 'write-failed' };
  return { ok: true, record: written };
};

/**
 * Reads back what one branch spent, without re-deriving it.
 *
 * **THE RECORD IS WHAT EVERY LATER READER CONSULTS, AND NO REFRESH PATH OPENS A
 * `.jsonl`.** The board re-deriving per refresh would pass every correctness
 * test and reintroduce the cost the record exists to remove — a test pins that
 * this path opens no transcript.
 *
 * @param record - the port that keeps the record.
 * @param branch - the branch to ask about.
 * @returns the state, the newest record, and the history.
 */
export const readSliceSpend = async (
  record: SliceSpendRecord,
  branch: string,
): Promise<SpendRead> => {
  const lines = await record.lines();
  return readSpend(lines.ok ? lines.value : null, branch);
};

/**
 * Reads what a plan's slices cost, summed over the ones measured here.
 *
 * **THE RECORD IS READ ONCE, NOT ONCE PER SLICE.** One file holds every branch
 * the machine has measured, so composing this as N calls to
 * {@link readSliceSpend} would re-read the whole file N times. The port hands
 * back every line and {@link planSpend} partitions them.
 *
 * **IT OPENS NO TRANSCRIPT AND WRITES NOTHING.** A rollup is a read, and the
 * sum lives in a pure function that has no port to reach one with.
 *
 * @param record - the port that keeps the record.
 * @param branches - the branches the plan names, in plan order.
 * @returns the per-counter sums with `tokens` null where nothing was measured,
 *   the `absent` and `unreadable` counts, and one entry per branch.
 */
export const readPlanSpend = async (
  record: SliceSpendRecord,
  branches: readonly string[],
): Promise<PlanSpend> => {
  const lines = await record.lines();
  return planSpend(lines.ok ? lines.value : null, branches);
};
