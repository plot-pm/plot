import fs from 'node:fs';
import { branchFromPulse, pulseBranchReading, type Caller, type ContinueRefusal, type FleetReading } from '@plot-pm/domain';
import { hostShell, prIndexFile } from '@plot-pm/domain/adapters';
import { processesFiles } from '@plot-pm/domain/adapters/processes/processes-files';
import { indexMergedPr } from '@plot-pm/domain/rules/known-pr';
import { editHeldOnBranch } from '@plot-pm/domain/rules/edit-hold';
import type { ProcessReading } from '@plot-pm/domain/ports/processes';
import { isOpenDraft, restartWorker, type BranchPrReading } from '@plot-pm/domain/workflows/dispatch-verbs';
import { deskManifestFor } from './manifest-stamp.ts';
import { readDeskLoop } from './desk-loop.ts';
import { refusal } from './continue-command.ts';
import {
  continueOnDesk,
  type ContinuationOptions,
  type DeskContinuation,
  type RestartVerdict,
} from './continuation.ts';
import type { DeskMonitors } from '@plot-pm/domain';
import { deskFromOrigin, originBaseFor, type OriginBaseReading, type OriginDesk, type OriginDeskInput } from './origin-desk.ts';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { prIndexRowsOf } from './walk-index.ts';
import { stateHomeOfOpts } from './action-log.ts';
import { editHoldReader } from './edit-hold-read.ts';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { appendDeskActLine } from './person-line.ts';

/** The prompt the restarted worker reads in place of a person's answer. */
export const RESTART_ANSWER =
  'A person restarted this worker with the restart controller. Read the brief, the tree and `git log`, and carry on from where the previous run stopped.';

/**
 * The prompt a restart gives the new agent.
 *
 * @param pr - the branch's pull request reading.
 * @returns {@link RESTART_ANSWER} for a branch with no draft PR; for an open draft, that text plus the PR number and the instruction to finish its Not done list.
 */
export const restartAnswer = (pr: BranchPrReading): string =>
  isOpenDraft(pr)
    ? `${RESTART_ANSWER} The branch has a draft pull request, #${pr.number}. Read its body and finish its "Not done" list.`
    : RESTART_ANSWER;

/** What a restart asks of the world, as values; a test replaces each. */
export interface RestartReaders {
  /** The branch's pull request, or `'unanswerable'` where the host could not say. */
  pr: (branch: string) => Promise<BranchPrReading>;
  /** The PR the index settles the branch as merged by; `null` where the index does not say. */
  merged: (branch: string) => Promise<number | null>;
  /** The desk's worker, or `null` where the process table could not be read. */
  worker: (worktree: string, hasPr: boolean) => Promise<ProcessReading | null>;
  /** Whether a person or an amendment run holds the branch; absent reads as not held. */
  editHeld?: (branch: string) => Promise<boolean>;
}

/** What {@link restartBranch} needs. */
export interface RestartBranchInput {
  opts: ContinuationOptions;
  /** Reads `## Plot Config` keys; the continuation engine's own reader where absent. */
  readCfg?: (opts: ContinuationOptions, key: string, fallback: string) => string;
  /** The fleet reading the branch is looked up in; `null` where there is none. */
  pulse: FleetReading | null;
  /** Whether the scan behind `pulse` finished; absent reads as `true`. */
  pulseComplete?: boolean;
  /** The pulse of the last scan that finished; absent reads as `null`. */
  lastCompletePulse?: FleetReading | null;
  branch: string;
  /** The worktree git reports for the branch; used where the reading names none. */
  worktree?: string;
  /** Who is asking for the restart; an unattended caller restarts nothing. */
  caller: Caller;
  /** Whether the caller promised no network; such a caller's PR question is never put. */
  offline?: boolean;
  /** Starts the desk's monitor; the shell script where absent. */
  monitors?: DeskMonitors;
  /** The readings; the host and process adapters where absent. */
  readers?: RestartReaders;
  /** Cuts a desk at `origin/<branch>` where this machine holds none; {@link deskFromOrigin} where absent. */
  originDesk?: (input: OriginDeskInput) => Promise<OriginDesk>;
  /**
   * The plan naming the branch, with its slice base, for a desk this machine
   * already holds; {@link originBaseFor} where absent.
   */
  planOf?: (branch: string) => Promise<OriginBaseReading>;
  /** The run log a started run appends its `person` line to; the repository's own where absent; `null` appends none. */
  runLog?: RunLog | null;
}

/**
 * The readers over the host and process adapters.
 *
 * `offline` is honoured the way `reached_review()` in `plot-dispatch.sh`
 * honours it: a flag that promised no network skips the host call rather than
 * making one and reading its failure. That is a different reading from a host
 * call that was MADE and failed — `unanswerable`, never silently `false`.
 *
 * @param opts - the repository and its scripts directory.
 * The merged reading reads the PR index's file and makes no host call, so it
 * is read offline too. A missing, unparseable or other-version store answers
 * `null`.
 *
 * @param offline - whether to skip the host call and answer no PR.
 * @returns readers that map a failed or unaskable host to `'unanswerable'`.
 */
export const adapterReaders = (opts: ContinuationOptions, offline = false): RestartReaders => {
  const context = { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir };
  const rows = prIndexRowsOf(hostShell(context), prIndexFile({ cwd: opts.repoRoot }));
  return {
    merged: async (branch) => indexMergedPr(await rows(), branch),
    editHeld: async (branch) => {
      const reading = await editHoldReader(stateHomeOfOpts({ repoRoot: opts.repoRoot }))(branch);
      return editHeldOnBranch(reading, branch, reading !== 'unaskable' && reading.amend.kind === 'record' ? await rows() : []);
    },
    pr: async (branch) => {
      if (offline) return { reachedReview: false, draft: false, number: 0, state: '' };
      const asked = await hostShell(context).prState(branch);
      if (!asked.ok) return { reachedReview: 'unanswerable', draft: false, number: 0, state: '' };
      if (asked.value === null) return { reachedReview: false, draft: false, number: 0, state: '' };
      return { reachedReview: true, draft: asked.value.draft === true, number: asked.value.number, state: asked.value.state };
    },
    worker: async (worktree, hasPr) => {
      const asked = await processesFiles(context).workerState(worktree, hasPr);
      return asked.ok ? asked.value : null;
    },
  };
};

/** The refusals `restartWorker` can answer for a restart that got past the pulse lookup. */
const RESTART_REASONS: Readonly<Partial<Record<string, ContinueRefusal>>> = {
  unattended: 'unattended',
  'pr-unanswerable': 'pr-unanswerable',
  'reached-review': 'reached-review',
  merged: 'merged',
  'edit-held': 'edit-held',
  'loop-alive': 'loop-alive',
  'worker-alive': 'worker-alive',
  'worker-finished': 'worker-finished',
  'blocked-marker': 'blocked-marker',
};

/** The continue refusal for a `restartWorker` reason; an unlisted reason refuses as a live worker, the safe reading. */
const continueReason = (reason: string): ContinueRefusal => RESTART_REASONS[reason] ?? 'worker-alive';

/** The `PLOT-BLOCKED*` file at a worktree's root, or `''`. */
const markerFile = (worktree: string): string => {
  try {
    return fs.readdirSync(worktree).find((name) => name.startsWith('PLOT-BLOCKED')) ?? '';
  } catch {
    return '';
  }
};

/**
 * Restarts the worker of a branch whose worker is dead.
 *
 * Refuses `no-pulse` where there is no fleet reading, `pulse-partial` where an
 * unfinished scan and the last finished one both miss the branch,
 * and `unknown-branch` where a finished reading does not list it. A named
 * worktree stands in for the first two. Where no worktree on this machine holds
 * the branch, {@link deskFromOrigin} cuts one at `origin/<branch>` or refuses
 * with the reason `originResume` names, and the new manifest records the
 * slice's base. Where a worktree here holds the branch, the plan naming it is
 * read again and its slice base replaces the manifest's; an unreadable plan
 * or declared base refuses `origin-unreadable`. Then {@link continueOnDesk} holds the desk's continue lock, and under it this
 * reads the PR index's merged reading, the edit hold, the pull request, the worker and the live loop, asks `restartWorker`,
 * and starts a new worker only on its decision. A started worker appends one
 * `person` line, `restart: <branch>`, to the run log, unless `runLog` is
 * `null`; a failed append is reported on stderr and leaves the answer unchanged.
 *
 * @param input - the repository, the reading and the branch.
 * @returns what {@link continueOnDesk} answers, or a refusal naming the rule that stopped the restart.
 */
export const restartBranch = async (input: RestartBranchInput): Promise<DeskContinuation> => {
  const reading = pulseBranchReading(
    input.pulse,
    input.pulseComplete ?? true,
    input.lastCompletePulse ?? null,
    input.branch,
  );
  if (reading.kind !== 'listed' && !input.worktree) return refusal(reading.kind);
  const found =
    (reading.kind === 'listed' ? branchFromPulse(reading.pulse, input.branch) : null) ??
    { worktree: '', plan: '', wave: '', worker: 'elsewhere', pid: '' };
  const { opts, branch } = input;
  let worktree = found.worktree || input.worktree || '';
  let base: string | undefined;
  const cutHere = !worktree;
  const context = { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir };
  if (!worktree) {
    const cut = await (input.originDesk ?? deskFromOrigin)({
      opts,
      branch,
      caller: input.caller,
      offline: input.offline === true,
      readCfg: input.readCfg,
    });
    if (cut.kind !== 'cut') return cut;
    worktree = cut.worktree;
    base = cut.base;
  }
  const readers = input.readers ?? adapterReaders(opts, input.offline);
  const restart = async (): Promise<RestartVerdict> => {
    const indexMerged = await readers.merged(branch);
    const editHeld = (await readers.editHeld?.(branch)) === true;
    const pr = await readers.pr(branch);
    const worker = await readers.worker(worktree, pr.reachedReview === true && !isOpenDraft(pr));
    if (worker === null && indexMerged === null && !editHeld) {
      return { ok: false, status: 409, reason: 'worker-alive', detail: 'the process table could not be read; the worker is not known to be dead' };
    }
    const { loop } = readDeskLoop(worktree, deskManifestFor(opts.repoRoot, worktree, opts));
    const outcome = restartWorker({
      branch,
      tree: worker === null
        ? null
        : { branch, path: worktree, state: worker.state, pid: worker.pid, blockedMarker: markerFile(worktree), dirty: false },
      pr,
      indexMerged,
      editHeld,
      loop,
      caller: input.caller,
    });
    if (outcome.outcome !== 'decided') return { ok: false, status: 409, reason: continueReason(outcome.reason), detail: outcome.detail };
    if (cutHere) return { ok: true, answer: restartAnswer(pr) };
    // A LOCAL DESK'S MANIFEST MAY PREDATE `Base:`, so the base is read again
    // from the plan on its home and replaces the manifest's. A failed listing
    // or no plan keeps the manifest's base; a held declared base refuses.
    const plan = await (input.planOf ?? ((name: string) => originBaseFor(refsGit(context), context, name)))(branch);
    if (plan.kind === 'held') {
      return {
        ok: false,
        status: 409,
        reason: 'origin-unreadable',
        detail: `the plan naming ${branch} on ${plan.home === '' ? 'the default branch' : plan.home} declares a base that could not be read; no worker starts on a guessed base`,
      };
    }
    return { ok: true, answer: restartAnswer(pr), ...(plan.kind === 'named' ? { base: plan.base } : {}) };
  };
  const outcome = await continueOnDesk({
    opts,
    readCfg: input.readCfg,
    caller: input.caller,
    branch,
    worktree,
    main: input.pulse?.main ?? '',
    previousPid: found.pid,
    answer: RESTART_ANSWER,
    base,
    monitors: input.monitors,
    restart,
  });
  if (input.runLog === null) return outcome;
  return appendDeskActLine(input.runLog ?? runLogFile({ cwd: opts.repoRoot }), 'restart', branch, outcome);
};
