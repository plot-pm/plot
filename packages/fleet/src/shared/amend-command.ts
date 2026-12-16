import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { branchFromPulse, pulseBranchReading, type Caller, type DeskMonitors, type FleetReading } from '@plot-pm/domain';
import { editHoldFile, hostShell, runLogFile, treesGit } from '@plot-pm/domain/adapters';
import { fixerAttemptsFile } from '@plot-pm/domain/adapters/fixer-attempts/fixer-attempts-file';
import { workerRecordsFile } from '@plot-pm/domain/adapters/worker-records/worker-records-file';
import { EDIT_HOLD_VERSION, type EditHoldAmendRecord } from '@plot-pm/domain/entities/edit-hold';
import type { EditHoldStore } from '@plot-pm/domain/ports/edit-hold';
import { amendInstruction, amendTarget, type AmendPr } from '@plot-pm/domain/rules/amend-target';
import { fixerInFlight } from '@plot-pm/domain/rules/fixer-attempts';
import { deskManifestFor } from './manifest-stamp.ts';
import { readDeskLoop } from './desk-loop.ts';
import { refusal } from './continue-command.ts';
import { continueOnDesk, type ContinuationOptions, type DeskContinuation, type RestartVerdict } from './continuation.ts';
import { stateHomeOfOpts } from './action-log.ts';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { appendDeskActLine } from './person-line.ts';

/** What an amendment asks of the world, as values; a test replaces each. */
export interface AmendReaders {
  /** The branch's pull request as the host answers it now. */
  pr: (branch: string) => Promise<AmendPr>;
  /** Whether a fixer holds the PR now; a failed or unreadable read answers `true`. */
  fixer: (pr: number) => Promise<boolean>;
  /** The desk's uncommitted paths; `null` where they could not be listed. */
  heldFiles: (worktree: string) => Promise<readonly string[] | null>;
  /** The edit-hold files the amendment record is written to; `null` where the state home is unread. */
  store: Pick<EditHoldStore, 'readAmend' | 'writeAmend' | 'removeAmend'> | null;
  /** The started run's `ps -o lstart=` text; `''` where it could not be read. */
  pidStartedAt: (worktree: string, pid: number) => string;
}

/** What {@link amendSlice} needs. */
export interface AmendSliceInput {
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
  /** The person's instruction, bounded by the caller. */
  instruction: string;
  /** Who is asking; an unattended caller amends nothing. */
  caller: Caller;
  /** The handle recorded as the record's `by`; the login name, else `person`, where absent. */
  who?: string;
  /** Starts the desk's monitor; the shell script where absent. */
  monitors?: DeskMonitors;
  /** The readings; the host, fixer, tree and edit-hold adapters where absent. */
  readers?: AmendReaders;
  /** The clock; `Date.now` where absent. */
  now?: () => Date;
  /** Stops a pid and waits for it to be gone; {@link continueOnDesk}'s default where absent. */
  stopLoop?: Parameters<typeof continueOnDesk>[0]['stopLoop'];
  /** Spawns the worker start; {@link continueOnDesk}'s default where absent. */
  spawn?: Parameters<typeof continueOnDesk>[0]['spawn'];
  /** The run log a started run appends its `person` line to; the repository's own where absent. */
  runLog?: RunLog;
}

/** The `PLOT-BLOCKED*` file at a worktree's root, or `''`. */
const markerFile = (worktree: string): string => {
  try {
    return fs.readdirSync(worktree).find((name) => name.startsWith('PLOT-BLOCKED')) ?? '';
  } catch {
    return '';
  }
};

/** The hex SHA-256 of a text. */
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** The file's text, or `null` where it does not read. */
const readText = (file: string): string | null => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

/** The handle the record names: `who`, else the login name, else `person`. */
const holdWho = (who: string | undefined): string => {
  if (who !== undefined && who.trim() !== '') return who.trim();
  try {
    const name = os.userInfo().username;
    return name === '' ? 'person' : name;
  } catch {
    return 'person';
  }
};

/**
 * The readers over the host, the fixer-attempts store, the desk's tree and the
 * edit-hold files.
 *
 * @param opts - the repository and its scripts directory.
 * @returns readers that map a failed host read to `unanswerable`, and a failed fixer read to in flight.
 */
export const adapterAmendReaders = (opts: ContinuationOptions): AmendReaders => {
  const context = { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir };
  const home = stateHomeOfOpts({ repoRoot: opts.repoRoot });
  return {
    pr: async (branch) => {
      const asked = await hostShell(context).prState(branch);
      if (!asked.ok) return { kind: 'unanswerable' };
      const pr = asked.value;
      if (pr === null) return { kind: 'none' };
      if (pr.mergedAt !== null || pr.state === 'MERGED') return { kind: 'merged', number: pr.number };
      if (pr.state === 'CLOSED') return { kind: 'closed', number: pr.number };
      if (pr.state !== 'OPEN' || pr.headSha === undefined || pr.headSha === '') return { kind: 'unanswerable' };
      return { kind: 'open', number: pr.number, head: pr.headSha };
    },
    fixer: async (pr) => {
      const read = await fixerAttemptsFile(opts.repoRoot).read(pr);
      return !read.ok || fixerInFlight(read.value);
    },
    heldFiles: async (worktree) => {
      const listed = await treesGit(context).dirtyPaths(worktree);
      return listed.ok ? listed.value : null;
    },
    store: home === null ? null : editHoldFile(home),
    pidStartedAt: (worktree, pid) => {
      const recorded = (readText(path.join(worktree, '.plot-worker.pid.startedAt')) ?? '').replace(/\n+$/, '');
      if (recorded !== '') return recorded;
      return workerRecordsFile({
        exitFile: path.join(worktree, '.plot-worker.exit'),
        pidFile: path.join(worktree, '.plot-worker.pid'),
        pidStartedFile: path.join(worktree, '.plot-worker.pid.startedAt'),
        wrapperPidFile: path.join(worktree, '.plot-worker.wrapper.pid'),
      }).startedText(pid);
    },
  };
};

/**
 * Starts one run on a slice whose pull request is open, with a person's instruction.
 *
 * Asks {@link amendTarget} before any read: `unattended`, then the pulse
 * lookup's `no-pulse`, `pulse-partial` and `unknown-branch`, then
 * `no-worktree`. Then {@link continueOnDesk} holds the desk's continue lock in
 * `amend` mode, and under it this reads the PR, the marker, the fixer record
 * and the live loop and asks `amendTarget` again. On `amend` it composes the
 * instruction with {@link amendInstruction} over the desk's uncommitted paths.
 *
 * Before the start it writes the amendment record `{v, branch, pr, head, at, by}`;
 * after `started` it writes the record again with the run's `pid` and
 * `pidStartedAt`. On `refused` or `failed` it removes the record where it is
 * still the one this call wrote, and `.plot-worker.continue.md` where its text
 * still hashes to the text this call wrote. The person's hold record is never
 * read or written.
 *
 * A started run appends one `person` line, `amend: <branch>`, to the run log,
 * also where the answer carries a `warning`; a failed append is reported on
 * stderr and leaves the answer unchanged.
 *
 * @param input - the repository, the reading, the branch and the instruction.
 * @returns what {@link continueOnDesk} answers, or the refusal that stopped the amendment.
 */
export const amendSlice = async (input: AmendSliceInput): Promise<DeskContinuation> =>
  appendDeskActLine(input.runLog ?? runLogFile({ cwd: input.opts.repoRoot }), 'amend', input.branch, await amendOnDesk(input));

/** {@link amendSlice} without its `person` line. */
const amendOnDesk = async (input: AmendSliceInput): Promise<DeskContinuation> => {
  const { opts, branch } = input;
  const reading = pulseBranchReading(input.pulse, input.pulseComplete ?? true, input.lastCompletePulse ?? null, branch);
  const found = reading.kind === 'listed' ? branchFromPulse(reading.pulse, branch) : null;
  const lookup = reading.kind !== 'listed' ? reading.kind : found === null ? 'unknown-branch' : 'listed';
  const worktree = found?.worktree ?? '';
  const first = amendTarget({ caller: input.caller, lookup, worktree, desk: null });
  if (first.kind === 'refused') return refusal(first.reason, first.pr);

  const readers = input.readers ?? adapterAmendReaders(opts);
  const now = input.now ?? (() => new Date());
  const by = holdWho(input.who);
  let target: { pr: number; head: string } | null = null;
  let written: EditHoldAmendRecord | null = null;
  let promptHash: string | null = null;
  let promptPath = '';
  let storeFailure = '';

  const amend = async (): Promise<RestartVerdict> => {
    const pr = await readers.pr(branch);
    const blockedMarker = markerFile(worktree) !== '';
    const fixer = pr.kind === 'open' && !blockedMarker ? await readers.fixer(pr.number) : false;
    const { loop, waitsFree } = readDeskLoop(worktree, deskManifestFor(opts.repoRoot, worktree, opts));
    const decided = amendTarget({
      caller: input.caller,
      lookup,
      worktree,
      desk: { pr, blockedMarker, fixerInFlight: fixer, loop, loopWaitsFree: waitsFree },
    });
    if (decided.kind === 'refused') {
      const refused = refusal(decided.reason, decided.pr);
      return refused.kind === 'refused'
        ? { ok: false, status: refused.status, reason: refused.reason, detail: refused.detail }
        : { ok: false, status: 409, reason: decided.reason, detail: '' };
    }
    if (decided.kind !== 'amend') {
      return { ok: false, status: 409, reason: 'loop-alive', detail: 'the desk could not be read' };
    }
    target = { pr: decided.pr, head: decided.head };
    const held = await readers.heldFiles(worktree);
    return { ok: true, answer: amendInstruction(branch, decided.pr, input.instruction, held) };
  };

  const beforeStart = async (): Promise<boolean> => {
    if (target === null) return false;
    if (readers.store === null) {
      storeFailure = 'the state home could not be read, so the amendment record could not be written';
      return false;
    }
    const record: EditHoldAmendRecord = { v: EDIT_HOLD_VERSION, branch, pr: target.pr, head: target.head, at: now().toISOString(), by };
    const result = await readers.store.writeAmend(record);
    if (!result.ok) {
      storeFailure = 'the amendment record could not be written';
      return false;
    }
    written = record;
    return true;
  };

  const onPromptWritten = (file: string): void => {
    promptPath = file;
    const text = readText(file);
    promptHash = text === null ? null : sha256(text);
  };

  const cleanUp = async (): Promise<void> => {
    if (written !== null && readers.store !== null) {
      const mine = written;
      const current = await readers.store.readAmend(branch);
      if (
        current.ok &&
        current.value.kind === 'record' &&
        current.value.record.at === mine.at &&
        current.value.record.head === mine.head &&
        current.value.record.pr === mine.pr &&
        current.value.record.by === mine.by &&
        current.value.record.pid === undefined
      ) {
        await readers.store.removeAmend(branch);
      }
    }
    if (promptHash !== null && promptPath !== '') {
      const text = readText(promptPath);
      if (text !== null && sha256(text) === promptHash) {
        try {
          fs.rmSync(promptPath, { force: true });
        } catch {
          /* the refusal being reported outranks a prompt that could not be removed */
        }
      }
    }
  };

  const outcome = await continueOnDesk({
    opts,
    readCfg: input.readCfg,
    caller: input.caller,
    branch,
    worktree,
    main: input.pulse?.main ?? '',
    previousPid: found?.pid ?? '',
    answer: input.instruction,
    monitors: input.monitors,
    stopLoop: input.stopLoop,
    spawn: input.spawn,
    amend,
    beforeStart,
    onPromptWritten,
  });

  if (outcome.kind !== 'started') {
    await cleanUp();
    if (outcome.kind === 'failed' && storeFailure !== '') return { kind: 'failed', error: storeFailure };
    return outcome;
  }

  const pid = Number(outcome.pid);
  const record = written as EditHoldAmendRecord | null;
  if (record === null || readers.store === null) return outcome;
  if (!Number.isInteger(pid) || pid <= 0) {
    return { ...outcome, warning: outcome.warning ?? `the amendment run started with no readable pid; the amendment record names no pid` };
  }
  const startedAt = readers.pidStartedAt(worktree, pid);
  const stamped: EditHoldAmendRecord = { ...record, pid, ...(startedAt === '' ? {} : { pidStartedAt: startedAt }) };
  const result = await readers.store.writeAmend(stamped);
  if (!result.ok) {
    return { ...outcome, warning: outcome.warning ?? `started pid ${pid}, but the amendment record could not be written with it` };
  }
  if (startedAt === '') {
    return { ...outcome, warning: outcome.warning ?? `started pid ${pid}, but its start time could not be read; the amendment record names no pidStartedAt` };
  }
  return outcome;
};
