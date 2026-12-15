import fs from 'node:fs';
import {
  dispatchReadingFor,
  type DispatchReading,
  type DispatchReadingFor,
  type NamedBranchRefusal,
} from '@plot-pm/domain/rules/auto-dispatch';
import { dispatchReadingForPulses, type FleetReading } from '@plot-pm/domain';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { RefusedSliceRecord, SliceRefusal } from '@plot-pm/domain/ports/refused-slices';
import type { RefusedRetryMarks } from '@plot-pm/domain/ports/refused-retries';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import type { Caller, PortResult } from '@plot-pm/domain';
import { originPlanHome } from './origin-desk.ts';
import { hostShell, prIndexFile } from '@plot-pm/domain/adapters';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Host } from '@plot-pm/domain/ports/host';
import type { MergedNameRefusal, MergedNameVerdict } from '@plot-pm/domain/rules/merged-name';
import { askMergedName } from '@plot-pm/domain/workflows/merged-name';
import { prIndexRowsOf } from './walk-index.ts';
import { DISPATCH_SCRIPT, dispatchLogPath, refusalReleaseLine, scriptsOf, type ActOptions } from './action-log.ts';
export { DISPATCH_CALLER_ENV } from './action-log.ts';
import { recordActionReceipt } from './action-receipt.ts';
import { migrateAgentLogs } from './agent-log.ts';
import type { BoardConfigReader } from './board-run.ts';
import { readConfig } from './config-reader.ts';
import {
  IMPLEMENT_COMMAND_KEY,
  implementLogPath,
  heldImplementLock,
  implementLockRefusal,
  startImplement,
} from './implement-run.ts';
import { usableCommand } from './usable-command.ts';

/** A branch name a caller may pass: a git ref name with no leading `-`. Rejected rather than sanitized. */
export const BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;

/**
 * The optional `branch` of a request body.
 *
 * @param body - the parsed request body.
 * @returns `{}` where the body names no branch, `{ branch }` for a valid name, or `null` for any other value.
 */
export const bodyBranch = (body: unknown): { branch?: string } | null => {
  const branch = (body as { branch?: unknown } | null)?.branch;
  if (branch === undefined) return {};
  return typeof branch === 'string' && BRANCH_RE.test(branch) ? { branch } : null;
};

/** `--max 1`: one dispatch is ONE decision. Fanning out a plan stays with `/plot-dispatch`. */
export const MAX_PER_CLICK = '1';

/** A plan slug, as `plot-dispatch.sh` finds a plan file with it. Rejected rather than sanitized. */
export const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** How a dispatch ended once its implement run did. */
export interface DispatchEnd {
  /** Whether `plot-dispatch.sh` was started. */
  dispatched: boolean;
  /** The implement run's recorded exit code. */
  code: number;
  /** Why the dispatch was not started after a clean implement; absent otherwise. */
  error?: string;
}

/** What starting a dispatch came to. */
export type DispatchStart =
  | {
      kind: 'refused';
      status: 409;
      reason: 'no-implement-command' | 'implement-running' | 'nothing-startable' | NamedBranchRefusal | MergedNameRefusal;
      detail: string;
      /** The running implement's log; present for `implement-running`. */
      log?: string;
    }
  | { kind: 'failed'; error: string }
  | {
      kind: 'started';
      /** Where the implement run writes. */
      implementLog: string;
      /** Where the dispatch writes; written only when the implement exits 0. */
      dispatchLog: string;
      /** Settles once the implement run has ended and, on exit 0, `plot-dispatch.sh` has been started. */
      ended: Promise<DispatchEnd>;
    };

/** What {@link startDispatch} needs. */
export interface DispatchInput {
  /** Where the repository and its scripts are; `scripts` replaces the shell adapter. */
  opts: ActOptions;
  /** The plan slug, already matched against {@link SLUG_RE}. */
  slug: string;
  /** The one branch to start, already matched against {@link BRANCH_RE}; the first startable branch where absent. */
  branch?: string;
  /** Reads `## Plot Config` keys; {@link readConfig} where absent. */
  readCfg?: BoardConfigReader;
  /** What the pulse says about starting the plan at `branch`; see {@link dispatchReadingFor}. */
  startReading: (slug: string, branch?: string) => DispatchReadingFor;
  /**
   * The plan's sprint branch, which the implement prompt names as `--branch`;
   * `''` or absent for the default branch. The caller resolves it with
   * {@link dispatchHome} before the call.
   */
  home?: string;
  /**
   * Whether a slice claim may take {@link branch}, from {@link namedBranchMergedName}.
   * Read only where `branch` is named and the pulse offers it or holds it as
   * `branch-not-startable`; absent reads as `free`.
   */
  mergedName?: MergedNameVerdict;
}

/**
 * Asks whether a dispatch may claim a named branch: the PR index first, and
 * `prMerged` only where the index does not settle the branch.
 *
 * @param context - the repository and its scripts directory.
 * @param branch - the branch the caller names.
 * @param host - the host the merged question goes to; the shell adapter where absent.
 * @param indexRows - the PR index's rows; the repository's index file where absent.
 * @returns what `askMergedName` answers.
 */
export const namedBranchMergedName = async (
  context: { repoRoot: string; scriptDir: string },
  branch: string,
  host: Pick<Host, 'prMerged'> = hostShell(context),
  indexRows: () => Promise<readonly PrIndexRow[]> = prIndexRowsOf(hostShell(context), prIndexFile({ cwd: context.repoRoot })),
): Promise<MergedNameVerdict> => askMergedName(branch, await indexRows().catch(() => []), (b) => host.prMerged(b));

/**
 * The sprint branch a dispatched plan lives on: `originPlanHome` for the
 * branch the implement would brief, else for the slug.
 *
 * @param refs - the ref reader.
 * @param context - where the scripts live and which repository to parse in.
 * @param slug - the plan slug.
 * @param reading - what the pulse says about starting the plan.
 * @returns the sprint branch without `origin/`; `''` for the default branch.
 */
export const dispatchHome = (
  refs: Refs,
  context: { repoRoot: string; scriptDir: string },
  slug: string,
  reading: DispatchReadingFor,
): Promise<string> => originPlanHome(refs, context, slug, briefBranchOf(reading));

/**
 * What the pulse says about starting `slug`, at `branch` where one is named.
 *
 * @param pulse - a fleet reading, or `null` where there is none.
 * @param slug - the plan slug.
 * @param branch - the branch the caller names, or `undefined`.
 * @returns the reading; see {@link dispatchReadingFor}.
 */
export const startReadingFromPulse = (pulse: FleetReading | null, slug: string, branch?: string): DispatchReadingFor =>
  dispatchReadingFor(pulse, slug, branch);

/**
 * What the board's pulses say about starting `slug`, at `branch` where one is named.
 *
 * Reads a partial live pulse as partial: where neither it nor the last finished
 * pulse lists the plan, the reading is `pulse-partial`.
 *
 * @param live - the board's current pulse, or `null` on a cold cache.
 * @param liveComplete - whether the scan that produced `live` finished.
 * @param lastComplete - the pulse of the last scan that finished, or `null`.
 * @param slug - the plan slug.
 * @param branch - the branch the caller names, or `undefined`.
 * @param missingBriefs - the branches read to have no brief; absent reads no brief.
 * @returns the reading; see `dispatchReadingForPulses`.
 */
export const startReadingFromPulses = (
  live: FleetReading | null,
  liveComplete: boolean,
  lastComplete: FleetReading | null,
  slug: string,
  branch?: string,
  missingBriefs?: ReadonlySet<string>,
): DispatchReadingFor => dispatchReadingForPulses(live, liveComplete, lastComplete, slug, branch, missingBriefs);

/**
 * The branch an implement run briefs for a reading, or `null` for a branchless run.
 *
 * @param reading - the reading.
 * @returns the branch of a `branch` reading, else `null`.
 */
export const briefBranchOf = (reading: DispatchReadingFor): string | null =>
  reading.kind === 'branch' ? reading.branch : null;

/**
 * The refusal detail for a `held` reading: each held branch and what it waits on.
 *
 * @param reading - a `held` reading.
 * @returns one sentence per held branch, joined by `; `.
 */
export const nothingStartableDetail = (reading: Extract<DispatchReading, { kind: 'held' }>): string => {
  const parts = reading.held.map((h) => {
    const names = h.waits_on;
    const prerequisite =
      names.length === 0
        ? 'an unnamed prerequisite'
        : names.length === 1
          ? (names[0] as string)
          : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    const missing = names.length > 1 ? 'one of which has no pull request' : 'which has no pull request';
    return `${h.branch} ${h.state === 'blocked' ? `waits for ${prerequisite}, ${missing}` : `waits for ${prerequisite}`}`;
  });
  return `nothing to start: ${parts.join('; ')}`;
};

/**
 * Starts a dispatch: refuses, or runs `/plot-implement` and, only when it exits
 * 0, records the `dispatch` receipt and starts `plot-dispatch.sh`.
 *
 * The receipt is written in the exit handler, immediately before the start it
 * announces. A receipt written earlier would admit a start that the implement
 * may still refuse.
 *
 * @param input - the repository, the slug, and how to read config and the brief branch.
 * @returns a refusal with its reason, a failure to open the implement log, or the started run.
 */
export const startDispatch = (input: DispatchInput): DispatchStart => {
  const { opts, slug } = input;
  const readCfg = input.readCfg ?? readConfig;
  const implCommand = usableCommand(readCfg(opts, IMPLEMENT_COMMAND_KEY, ''));
  if (!implCommand) {
    return {
      kind: 'refused',
      status: 409,
      reason: 'no-implement-command',
      detail: `no \`${IMPLEMENT_COMMAND_KEY}\` in Plot Config — starting work requires a brief, and the brief requires the /plot-implement SKILL; add the key or run /plot-implement yourself first`,
    };
  }
  const reading = input.startReading(slug, input.branch);
  // A MERGED BRANCH NAME IS NOT CLAIMED AGAIN. It outranks
  // `branch-not-startable`, because a pulse reads a reused name as merged.
  const claimable = reading.kind === 'branch' || (reading.kind === 'branch-refused' && reading.reason === 'branch-not-startable');
  if (input.branch !== undefined && claimable && input.mergedName?.kind === 'refused') {
    return { kind: 'refused', status: 409, reason: input.mergedName.reason, detail: input.mergedName.detail };
  }
  if (reading.kind === 'branch-refused') {
    return { kind: 'refused', status: 409, reason: reading.reason, detail: reading.detail };
  }
  if (reading.kind === 'pulse-partial') {
    return { kind: 'refused', status: 409, reason: 'pulse-partial', detail: reading.detail };
  }
  if (reading.kind === 'held') {
    return { kind: 'refused', status: 409, reason: 'nothing-startable', detail: nothingStartableDetail(reading) };
  }
  const implementLog = implementLogPath(opts.repoRoot, slug);
  const holding = heldImplementLock(opts.repoRoot, slug);
  if (holding !== null) {
    const refusal = implementLockRefusal(opts.repoRoot, slug, holding);
    return {
      kind: 'refused',
      status: 409,
      reason: 'implement-running',
      detail: `${refusal.detail}; wait for it to finish before dispatching again`,
      log: refusal.log ?? implementLog,
    };
  }
  const dispatchLog = dispatchLogPath(opts.repoRoot, slug);
  let settle: (end: DispatchEnd) => void = () => {};
  const ended = new Promise<DispatchEnd>((resolve) => {
    settle = resolve;
  });
  const started = startImplement(
    opts,
    slug,
    implCommand,
    (code) => {
      if (code !== 0) {
        settle({ dispatched: false, code });
        return;
      }
      try {
        migrateAgentLogs(opts.repoRoot);
        const out = fs.openSync(dispatchLog, 'a');
        try {
          recordActionReceipt(opts.repoRoot, 'dispatch', slug);
          const only = input.branch === undefined ? [] : ['--branch', input.branch];
          scriptsOf(opts).start(DISPATCH_SCRIPT, ['--max', MAX_PER_CLICK, ...only, slug], {
            log: out,
            onError: (err) => console.error('dispatch failed to spawn:', err),
          });
        } finally {
          fs.closeSync(out);
        }
        settle({ dispatched: true, code });
      } catch (err) {
        settle({ dispatched: false, code, error: err instanceof Error ? err.message : String(err) });
        throw err;
      }
    },
    readCfg,
    briefBranchOf(reading),
    {},
    false,
    input.home ?? '',
  );
  if ('failure' in started) {
    return started.failure.running
      ? { kind: 'refused', status: 409, reason: 'implement-running', detail: started.failure.detail, log: started.failure.log ?? implementLog }
      : { kind: 'failed', error: started.failure.detail };
  }
  return { kind: 'started', implementLog, dispatchLog, ended };
};

/** What {@link releaseRefusedSlice} came to. */
export type RefusalRelease =
  /** The record held a line for the branch, and the line is gone. */
  | { kind: 'released'; refusal: SliceRefusal }
  /** The record holds no line for the branch; nothing was written. */
  | { kind: 'none' }
  /** The caller is not a person, so the line stays. */
  | { kind: 'kept'; caller: Exclude<Caller, 'person'>; refusal: SliceRefusal }
  /** The record could not be read; nothing was written. */
  | { kind: 'unread' }
  /** The record held a line and the rewrite failed; the line stays. */
  | { kind: 'failed'; refusal: SliceRefusal };

/** What {@link releaseRefusedSlice} needs. */
export interface RefusalReleaseInput {
  /** The refused-slice record. */
  record: RefusedSliceRecord;
  /** fleetd's retry marks, cleared with the hold; none cleared where absent. */
  marks?: RefusedRetryMarks;
  /** The run log the receipt goes to. */
  runLog: RunLog;
  /** The plan the branch belongs to. */
  slug: string;
  /** The branch handed over. */
  branch: string;
  /** Who dispatches; only `person` releases. */
  caller: Caller;
  /** The clock stamped on the receipt; the system clock where absent. */
  now?: () => Date;
}

/**
 * Ends a refused slice's hold for a branch a person hands over.
 *
 * Reads the branch's refusal first. Where the record holds a line and the
 * caller is `person`, removes the line through
 * {@link RefusedSliceRecord.release} and appends one `dispatch` receipt to the
 * run log naming the branch, the removed session and the caller, and clears
 * the branch's retry mark in `marks`, so a later refusal is retried once
 * again. Writes nothing for any other caller, for an absent line, or where the
 * read fails. A failed clear of the mark does not undo the release.
 * A failed receipt append does not undo the release.
 *
 * @param input - the record, the run log, the branch and the caller.
 * @returns what the release came to. Never throws.
 */
export const releaseRefusedSlice = async (input: RefusalReleaseInput): Promise<RefusalRelease> => {
  const read = await input.record.refusal(input.branch);
  if (!read.ok) return { kind: 'unread' };
  const refusal = read.value;
  if (refusal === null) return { kind: 'none' };
  if (input.caller !== 'person') return { kind: 'kept', caller: input.caller, refusal };
  const released = await input.record.release(input.branch);
  if (!released.ok) return { kind: 'failed', refusal };
  if (input.marks !== undefined) await input.marks.clear(input.branch).catch(() => undefined);
  await input.runLog
    .append(refusalReleaseLine(input.slug, input.branch, refusal.session, input.caller, (input.now?.() ?? new Date()).toISOString()))
    .catch(() => undefined);
  return { kind: 'released', refusal };
};

/**
 * The line a hand-over prints about a branch's refused-slice hold.
 *
 * @param branch - the branch handed over.
 * @param release - what {@link releaseRefusedSlice} came to.
 * @returns one line, or `''` where the record held no line for the branch.
 */
export const refusalReleaseReport = (branch: string, release: RefusalRelease): string => {
  const session = (r: SliceRefusal): string => (r.session === '' ? 'an unnamed session' : `session ${r.session}`);
  switch (release.kind) {
    case 'none':
      return '';
    case 'released':
      return `    released the refusal of ${branch} by ${session(release.refusal)}`;
    case 'kept':
      return `    kept the refusal of ${branch} by ${session(release.refusal)} — a ${release.caller} dispatch does not release it`;
    case 'failed':
      return `    could not release the refusal of ${branch} by ${session(release.refusal)} — the record could not be rewritten`;
    case 'unread':
      return `    could not read the refused-slice record for ${branch} — nothing released`;
  }
};

/**
 * The sentence that names how a refused slice's hold ends.
 *
 * Both the dry run of `plot-dispatch.sh` and fleetd's tick print it.
 *
 * @param slug - the plan slug, or a placeholder where the caller does not know it.
 * @param branch - the held branch.
 * @returns `a dispatch of this slice releases it: plot-dispatch-command.mjs <slug> --branch <branch>`.
 */
export const refusalReleaseHint = (slug: string, branch: string): string =>
  `a dispatch of this slice releases it: plot-dispatch-command.mjs ${slug} --branch ${branch}`;

/**
 * A dry run's line for one branch, with the refused-slice hold where the record holds one.
 *
 * @param line - the line the dry run prints for the branch with no hold.
 * @param slug - the plan slug.
 * @param branch - the branch.
 * @param read - the record's answer for the branch.
 * @returns `line` where the record holds no line for the branch or could not be read; else `line`
 *   followed by `, but the supervisor holds it: refused[ by <session>][ at <at>][ (<reason>)]; ` and
 *   {@link refusalReleaseHint}.
 */
export const refusalDryRunLine = (
  line: string,
  slug: string,
  branch: string,
  read: PortResult<SliceRefusal | null>,
): string => {
  if (!read.ok || read.value === null) return line;
  const { session, at, reason } = read.value;
  const who = session !== '' ? ` by ${session}` : '';
  const when = at !== '' ? ` at ${at}` : '';
  const why = reason !== '' ? ` (${reason})` : '';
  return `${line}, but the supervisor holds it: refused${who}${when}${why}; ${refusalReleaseHint(slug, branch)}`;
};
