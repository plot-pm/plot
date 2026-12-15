import { readFileSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detachedNode } from '@plot-pm/domain/adapters/detached/detached-node';
import { fleetStateVouched } from '@plot-pm/domain/adapters/fleet-state/fleet-state-file';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { refusedSlicesFile } from '@plot-pm/domain/adapters/refused-slices/refused-slices-file';
import { refusedRetriesFile } from '@plot-pm/domain/adapters/refused-retries/refused-retries-file';
import { runLogFile } from '@plot-pm/domain/adapters/run-log/run-log-file';
import { callerOf, type Caller, type DetachedProcess, type FleetReading, type RefusedRetryMarks, type RefusedSliceRecord, type RunLog, type Scripts } from '@plot-pm/domain';
import { agentLogPath } from '../../shared/agent-log.ts';
import { parseRunMarker, type BoardConfigReader } from '../../shared/board-run.ts';
import { implementLogPath, implementStatePath } from '../../shared/implement-run.ts';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import type { MergedNameVerdict } from '@plot-pm/domain/rules/merged-name';
import {
  BRANCH_RE,
  DISPATCH_CALLER_ENV,
  dispatchHome,
  namedBranchMergedName,
  refusalDryRunLine,
  refusalReleaseReport,
  releaseRefusedSlice,
  SLUG_RE,
  startReadingFromPulse,
  startDispatch,
} from '../../shared/dispatch-command.ts';

/**
 * The master agent's `dispatch` controller, with no board and no HTTP.
 *
 * ```
 * node plot-dispatch-command.mjs <slug> [--branch <branch>]
 * ```
 *
 * With `--branch`, the implement briefs that branch and `plot-dispatch.sh`
 * hands over that branch alone, and the command refuses by name where the
 * bridged pulse does not show the branch as startable for the plan
 * (`no-pulse-reading`, `branch-not-in-plan`, `branch-foreign`, `branch-not-startable`), and
 * refuses `branch-merged-before` or `unaskable` where the branch name already
 * has a merged PR or the host cannot say (`namedBranchMergedName`). Without
 * it, the first startable branch the pulse names is briefed.
 *
 * Holds what `POST /api/dispatch` decides: an `Implement command` must be
 * configured, a second dispatch of a slug whose implement still runs is
 * refused, the branch to brief comes from the bridged pulse, and
 * `plot-dispatch.sh` starts only after the implement exits 0, preceded by the
 * `dispatch` action receipt.
 *
 * The command returns once the implement has STARTED: it launches itself with
 * `--foreground` in a detached process, which holds the implement lock and
 * waits for the implement to end, and returns when the state file holds a
 * `running` marker naming that pid. A caller with a tool timeout therefore
 * never holds the implement open. Each launch writes its own launch log, named
 * by the launching process's pid, so a launch that loses the lock leaves the
 * winner's log whole.
 * {@link run} is the detached process's body: it waits for the implement and
 * its exit code reports whether the dispatch started.
 *
 * ```
 * node plot-dispatch-command.mjs --hand-over <slug> <branch> [<in-flight report>]
 * ```
 *
 * `plot-dispatch.sh`'s hand-over arm runs this mode for each branch it hands
 * over. It ends the branch's refused-slice hold where a person dispatches
 * (see {@link releaseRefusedSlice}), then prints the hand-over line and the
 * in-flight report. `PLOT_UNATTENDED=1` and `PLOT_DISPATCH_CALLER=fleetd` keep
 * the line and say so.
 *
 * ```
 * node plot-dispatch-command.mjs --refusal <slug> <branch> <line>
 * ```
 *
 * `plot-dispatch.sh --dry-run` runs this mode for each branch it would
 * dispatch. It reads the branch's refused-slice line and prints `<line>`, with
 * the hold and the release sentence where the record holds one (see
 * {@link refusalDryRunLine}). It writes nothing.
 *
 * Not listed in the controller gate's `GATED` set: this command is the caller
 * that gate admits, and it writes the receipt itself.
 */

/** The usage line. */
const USAGE = 'usage: plot-dispatch-command.mjs <plan-slug> [--branch <branch>]';

/** What the command line asks for. */
export interface DispatchArgs {
  /** The plan slug. */
  slug: string;
  /** The one branch to start; absent for the first startable branch. */
  branch?: string;
}

/**
 * Reads `<slug> [--branch <branch>]`, in either order.
 *
 * @param argv - the arguments after the script name.
 * @returns the slug and the branch, or `null` for a usage error.
 */
export const parseDispatchArgs = (argv: readonly string[]): DispatchArgs | null => {
  const rest = [...argv];
  let branch: string | undefined;
  const at = rest.indexOf('--branch');
  if (at !== -1) {
    const value = rest[at + 1];
    if (value === undefined || !BRANCH_RE.test(value)) return null;
    branch = value;
    rest.splice(at, 2);
  }
  const [slug, ...extra] = rest;
  if (slug === undefined || extra.length > 0 || !SLUG_RE.test(slug)) return null;
  return branch === undefined ? { slug } : { slug, branch };
};

/** The arguments that hand {@link DispatchArgs} to the `--foreground` process. */
const argvOf = (args: DispatchArgs): string[] =>
  args.branch === undefined ? [args.slug] : [args.slug, '--branch', args.branch];

type Printer = (s: string) => void;

/** The seams a test replaces. */
export interface DispatchCommandDeps {
  /** The `Scripts` port that starts `plot-dispatch.sh`; the shell adapter where absent. */
  scripts?: Scripts;
  /** Reads `## Plot Config` keys; the shell reader where absent. */
  readCfg?: BoardConfigReader;
  /** The fleet reading the brief branch comes from; the bridge file where absent. */
  pulse?: (repoRoot: string) => FleetReading | null;
  /** Launches the `--foreground` process; a detached copy of this script where absent. */
  launch?: (args: DispatchArgs, repoRoot: string, launchLog: string) => LaunchedChild;
  /** How long {@link runDetached} waits for the implement to start, in ms; 30 s where absent. */
  startWaitMs?: number;
  /** Names this launch's log apart from a concurrent launch's; this process's pid where absent. */
  launchId?: string;
  /** Asks whether the named branch may be claimed; {@link namedBranchMergedName} where absent. */
  mergedName?: (context: { repoRoot: string; scriptDir: string }, branch: string) => Promise<MergedNameVerdict>;
}

/** The process {@link runDetached} waits on. */
export type LaunchedChild = DetachedProcess;

/**
 * Reads the pulse the fleet bridged to disk.
 *
 * @param repoRoot - the repository root.
 * @returns the bridged reading, or `null` where there is no trustworthy one.
 */
export const bridgedPulse = (repoRoot: string): FleetReading | null => {
  const read = fleetStateVouched(repoRoot).readSync();
  return read.ok && read.value !== null ? read.value.pulse : null;
};

/**
 * Runs the dispatch command.
 *
 * @param argv - the plan slug and an optional `--branch <branch>`.
 * @param cwd - where the command runs; the repository is found from it.
 * @param scriptDir - where the helper scripts are.
 * @param deps - test seams.
 * @param write - where the report goes.
 * @param warn - where refusals go.
 * @returns the process exit code — 0 the dispatch started, 1 refused or failed, 2 bad arguments.
 */
export const run = async (
  argv: readonly string[],
  cwd: string,
  scriptDir: string,
  deps: DispatchCommandDeps = {},
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const args = parseDispatchArgs(argv);
  if (args === null) {
    warn(`plot-dispatch-command: ${USAGE}\n`);
    return 2;
  }
  const { slug } = args;
  const probe = await refsGit({ repoRoot: cwd, scriptDir }).repoRoot();
  if (!probe.ok) {
    warn("plot-dispatch-command: not a git repository — run this from inside the checkout\n");
    return 1;
  }
  const repoRoot = probe.value;
  const readPulse = deps.pulse ?? bridgedPulse;
  const startReading = (s: string, b?: string) => startReadingFromPulse(readPulse(repoRoot), s, b);
  // The plan's sprint branch, read before the synchronous start: the implement
  // prompt names it as `--branch`.
  const context = { repoRoot, scriptDir };
  const home = await dispatchHome(refsGit(context), context, slug, startReading(slug, args.branch));
  const mergedName = args.branch === undefined ? undefined : await (deps.mergedName ?? namedBranchMergedName)(context, args.branch);
  const started = startDispatch({
    opts: { repoRoot, scriptsDir: scriptDir, scripts: deps.scripts },
    slug,
    branch: args.branch,
    readCfg: deps.readCfg,
    startReading,
    home,
    mergedName,
  });
  if (started.kind === 'refused') {
    warn(`plot-dispatch-command: ${started.reason}: ${started.detail}\n`);
    return 1;
  }
  if (started.kind === 'failed') {
    warn(`plot-dispatch-command: ${started.error}\n`);
    return 1;
  }
  write(`implement started for ${slug}: ${started.implementLog}\n`);
  const end = await started.ended;
  if (!end.dispatched) {
    warn(
      end.error === undefined
        ? `plot-dispatch-command: the implement exited ${end.code} — no dispatch was started; read ${started.implementLog}\n`
        : `plot-dispatch-command: the implement succeeded and the dispatch could not start: ${end.error}\n`,
    );
    return 1;
  }
  write(`dispatch started for ${slug}: ${started.dispatchLog}\n`);
  return 0;
};

/** The flag that selects {@link runHandOver}. */
export const HAND_OVER = '--hand-over';

/** The seams {@link runHandOver} replaces in a test. */
export interface HandOverDeps {
  /** The refused-slice record; the file adapter over the repository where absent. */
  record?: RefusedSliceRecord;
  /** fleetd's retry marks; the file adapter over the repository where absent. */
  marks?: RefusedRetryMarks;
  /** The run log; the file adapter over the repository where absent. */
  runLog?: RunLog;
  /** Who dispatches; read from the environment where absent. */
  caller?: Caller;
}

/**
 * Reads who dispatches from the environment.
 *
 * @param env - the process environment.
 * @returns `fleetd` where {@link DISPATCH_CALLER_ENV} says so, else `unattended` for `PLOT_UNATTENDED=1`, else `person`.
 */
export const dispatchCallerOf = (env: Record<string, string | undefined>): Caller =>
  env[DISPATCH_CALLER_ENV] === 'fleetd' ? 'fleetd' : callerOf({ unattended: env.PLOT_UNATTENDED === '1' });

/**
 * Reports one branch's hand-over, after ending its refused-slice hold where a
 * person dispatches.
 *
 * A failed read or rewrite of the record releases nothing, is reported, and
 * does not stop the hand-over.
 *
 * @param argv - `<slug> <branch> [<in-flight report>]`.
 * @param cwd - where the command runs; the record is found from it.
 * @param deps - test seams.
 * @param write - where the report goes.
 * @param warn - where a usage error goes.
 * @returns 0 once the hand-over is reported, 2 for bad arguments.
 */
export const runHandOver = async (
  argv: readonly string[],
  cwd: string,
  deps: HandOverDeps = {},
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const [slug, branch, inFlight = '', ...extra] = argv;
  if (slug === undefined || branch === undefined || extra.length > 0 || !SLUG_RE.test(slug) || !BRANCH_RE.test(branch)) {
    warn(`plot-dispatch-command: usage: plot-dispatch-command.mjs ${HAND_OVER} <plan-slug> <branch> [<in-flight report>]\n`);
    return 2;
  }
  const release = await releaseRefusedSlice({
    record: deps.record ?? refusedSlicesFile({ cwd }),
    marks: deps.marks ?? refusedRetriesFile({ cwd }),
    runLog: deps.runLog ?? runLogFile({ cwd }),
    slug,
    branch,
    caller: deps.caller ?? dispatchCallerOf(process.env),
  });
  const report = refusalReleaseReport(branch, release);
  write(`${report === '' ? '' : `${report}\n`}handed over ${branch} → the registry\n${inFlight === '' ? '' : `${inFlight}\n`}`);
  return 0;
};

/** The flag that selects {@link runRefusal}. */
export const REFUSAL = '--refusal';

/**
 * Prints a dry run's line for one branch, with its refused-slice hold where
 * the record holds one. Reads the record and writes nothing.
 *
 * A record that cannot be read prints `<line>` alone.
 *
 * @param argv - `<slug> <branch> <line>`.
 * @param cwd - where the command runs; the record is found from it.
 * @param record - the refused-slice record; the file adapter over the repository where absent.
 * @param write - where the line goes.
 * @param warn - where a usage error goes.
 * @returns 0 once the line is printed, 2 for bad arguments.
 */
export const runRefusal = async (
  argv: readonly string[],
  cwd: string,
  record?: RefusedSliceRecord,
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const [slug, branch, line, ...extra] = argv;
  if (slug === undefined || branch === undefined || line === undefined || extra.length > 0 || !SLUG_RE.test(slug) || !BRANCH_RE.test(branch)) {
    warn(`plot-dispatch-command: usage: plot-dispatch-command.mjs ${REFUSAL} <plan-slug> <branch> <line>\n`);
    return 2;
  }
  const read = await (record ?? refusedSlicesFile({ cwd })).refusal(branch);
  write(`${refusalDryRunLine(line, slug, branch, read)}\n`);
  return 0;
};

/** The flag that makes the command wait for the implement; the detached process runs with it. */
const FOREGROUND = '--foreground';

/** Launches this script again with {@link FOREGROUND}, detached, output to `launchLog`. */
const launchSelf = (args: DispatchArgs, repoRoot: string, launchLog: string): LaunchedChild =>
  detachedNode().node(process.argv[1], [FOREGROUND, ...argvOf(args)], repoRoot, launchLog);

/**
 * Runs the dispatch command and returns once the implement has started.
 *
 * @param argv - the plan slug and an optional `--branch <branch>`.
 * @param cwd - where the command runs; the repository is found from it.
 * @param scriptDir - where the helper scripts are.
 * @param deps - test seams.
 * @param write - where the report goes.
 * @param warn - where refusals go.
 * @returns the process exit code — 0 the implement started, 1 refused, failed or not started in time, 2 bad arguments.
 */
export const runDetached = async (
  argv: readonly string[],
  cwd: string,
  scriptDir: string,
  deps: DispatchCommandDeps = {},
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const args = parseDispatchArgs(argv);
  if (args === null) {
    warn(`plot-dispatch-command: ${USAGE}\n`);
    return 2;
  }
  const { slug } = args;
  const probe = await refsGit({ repoRoot: cwd, scriptDir }).repoRoot();
  if (!probe.ok) {
    warn("plot-dispatch-command: not a git repository — run this from inside the checkout\n");
    return 1;
  }
  const repoRoot = probe.value;
  const launchLog = agentLogPath(repoRoot, 'implement', `${slug}.launch.${deps.launchId ?? process.pid}`, 'log');
  const child = (deps.launch ?? launchSelf)(args, repoRoot, launchLog);
  const statePath = implementStatePath(repoRoot, slug);
  const deadline = Date.now() + (deps.startWaitMs ?? 30_000);
  while (Date.now() < deadline) {
    let recorded = '';
    try {
      recorded = readFileSync(statePath, 'utf8').trim();
    } catch {
      /* not taken yet */
    }
    if (parseRunMarker(recorded)?.pid === child.pid) {
      write(`implement started for ${slug}: pid ${child.pid}, log ${implementLogPath(repoRoot, slug)}\n`);
      return 0;
    }
    const code = child.exitCode();
    if (code !== null) {
      let said = '';
      try {
        said = readFileSync(launchLog, 'utf8');
      } catch {
        /* the process wrote nothing */
      }
      warn(said === '' ? `plot-dispatch-command: the dispatch process exited ${code} before the implement started\n` : said);
      // Relayed above, and no later reader looks for a launch that started nothing.
      rmSync(launchLog, { force: true });
      return code === 0 ? 1 : code;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  // The child is not ended: it may still take the lock, and the pid lets the
  // caller see whether it did (`ps -p`) or end it (`kill`).
  warn(
    `plot-dispatch-command: the implement did not start within ${(deps.startWaitMs ?? 30_000) / 1000} s; ` +
      `the dispatch process (pid ${child.pid}) is still running and may still start it; read ${launchLog}\n`,
  );
  return 1;
};

// Only when RUN, never when imported. `pathToFileURL` over `realpathSync`
// because `import.meta.url` is realpath-resolved and `process.argv[1]` is not.
declare const PLOT_EMBEDDED: boolean | undefined;
if (
  typeof PLOT_EMBEDDED === 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const scriptDir =
    process.env.PLOT_SCRIPTS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const [first, ...rest] = process.argv.slice(2);
  void endEntry(
    first === FOREGROUND
      ? await run(rest, process.cwd(), scriptDir)
      : first === HAND_OVER
        ? await runHandOver(rest, process.cwd())
        : first === REFUSAL
          ? await runRefusal(rest, process.cwd())
          : await runDetached(process.argv.slice(2), process.cwd(), scriptDir),
  );
}
