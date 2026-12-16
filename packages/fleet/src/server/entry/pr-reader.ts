import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startPulse, type Clock, type RunningPulse } from '@plot-pm/domain';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { heartbeatIsFresh } from '@plot-pm/domain/rules/reader-election';
import { fleetdReadsPrs } from '@plot-pm/domain/rules/fleetd-live';
import type { FleetdHeartbeat } from '@plot-pm/domain/entities/fleetd-heartbeat';
import { buildShell, CALLER_ENV, clockSystem, hostReadsFor, IN_PROCESS_BACKENDS, shellCiOf, planStoreRef, prIndexFile, readerLockFile, refsGit, readFleetdHeartbeatSync, scriptsConfigCached, scriptsShell, stateHomeAtSync, type HostReads, type ShellContext } from '@plot-pm/domain/adapters';
import { foreignPrIndexFile } from '@plot-pm/domain/adapters/foreign-pr-index/foreign-pr-index-file';
import { HOST_TRANSPORT_ENV, hostTransportLine, shellReasonOf } from '@plot-pm/domain/rules/host-transport';
import { fleetPrs, type PrLock } from '../../shared/fleet-clock.ts';
import { freshPrState, type PrState, type PrWorld } from '../../shared/pr-refresh.ts';
import { foreignPrWorld } from '../../shared/foreign-pr-refresh.ts';
import { namedForeignPrsOf, recordedPrNumbersOf, type NamedForeignPrsPorts } from '../../shared/walk-index.ts';
import { recordedPrWorld } from '../../shared/recorded-pr-refresh.ts';
import { PR_REFRESH_MS } from '../../shared/fleet-scan.ts';
import { refreshOnChange, type DefaultBranchOutcome } from '../../shared/default-branch-refresh.ts';
import { defaultBranchWorldFor, readerMainPass, tipMovedFor } from '../../shared/default-branch-world.ts';
import { checkNamesOf, checksWaitMsOf } from '@plot-pm/domain/rules/default-branch';
import { logDir, processLog } from '../../shared/process-log.ts';
import { pidAlive } from '../../shared/fleet-run.ts';

/**
 * The machine's PR reader, with no scan, no supervision tick and no issue
 * read, which also writes `default-branch.json` and the repair record through
 * fleetd's own refresh while no fleetd heartbeat reads `live` and it holds the
 * reader lock (`readerMainPass`) — the board starts this when `electReader` says `elect` and no live
 * `fleetd` heartbeat already reads PRs for this lock.
 *
 * ```
 * node plot-pr-reader.mjs --lock-dir <abs index dir> --connector <name>
 * ```
 *
 * The board computes the lock directory and hands it over verbatim; this
 * process resolves no key of its own — it seeds `state.backend` from
 * `--connector` so `resolveBackend` short-circuits on its own cached-value
 * check rather than asking the host.
 *
 * Heartbeats as `reader.<pid>`. Exits, releasing its claim, once no live
 * board heartbeat remains under the lock, or once fleetd's heartbeat file
 * reads `live`. A board removes its heartbeat when its last event stream detaches,
 * so the reader exits on its next beat, before that beat's pass. fleetd
 * publishes one on every pass, also while this reader holds
 * the lock, and elects on the pass after this reader releases it. Also exits
 * once its repository root no longer exists, and starts no pass after that.
 */

/** The usage line. */
const USAGE = 'usage: plot-pr-reader.mjs --lock-dir <dir> --connector <name>';

/** Parsed argv, or null where it does not match the usage. */
export interface PrReaderArgs {
  /** The resolved `.plot/state/index/` directory the board computed. */
  lockDir: string;
  /** The connector name the board resolved; passed through, never re-asked. */
  connector: string;
}

/**
 * Parses `--lock-dir <dir> --connector <name>`, in either order.
 *
 * @param argv - the process arguments after the script path.
 * @returns the parsed pair, or `null` where a flag is missing or repeated.
 */
export const parseArgs = (argv: readonly string[]): PrReaderArgs | null => {
  let lockDir: string | undefined;
  let connector: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--lock-dir' && lockDir === undefined) {
      lockDir = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--connector' && connector === undefined) {
      connector = argv[i + 1];
      i += 1;
    } else {
      return null;
    }
  }
  if (lockDir === undefined || connector === undefined) return null;
  return { lockDir, connector };
};

/**
 * The directory the reader finds its helper scripts in: `PLOT_SCRIPTS_DIR`
 * where set, else the directory above this bundle's own (`board/`), which is
 * the installed skill's `scripts/` directory — never the repository the
 * reader runs in.
 *
 * @param env - the environment to read `PLOT_SCRIPTS_DIR` from.
 * @param moduleUrl - this bundle's own `import.meta.url`.
 * @returns the absolute scripts directory.
 */
export const scriptDirFor = (env: NodeJS.ProcessEnv, moduleUrl: string): string =>
  env.PLOT_SCRIPTS_DIR ?? path.resolve(path.dirname(fileURLToPath(moduleUrl)), '..');

/** How often the reader checks whether it should still be running, in ms — one PR tick. */
const EXIT_CHECK_MS = PR_REFRESH_MS;

/**
 * Whether this reader should keep running: `'fleetd'` where fleetd's own
 * heartbeat reads `live` with its `pr-reader` loop on time, `'followers'` where a fresh `board.<pid>` heartbeat
 * names a live process, and `'none'` otherwise.
 *
 * The reader's own heartbeat is published as `reader.<pid>` and is never
 * counted. The reader lock's `fleetd` entry is not read: it exists for the
 * election, and is written only on a PR beat. fleetd's heartbeat file needs no
 * pid check: it is written on a timer whatever the host backend.
 *
 * @param heartbeats - every heartbeat currently published under the lock.
 * @param fleetd - fleetd's heartbeat file as read, or null where there is none.
 * @param now - epoch milliseconds.
 * @param liveness - whether a pid names a live process; `kill(pid, 0)`
 *   through `pidAlive` by default, which reads `EPERM` as alive.
 * @returns the reading.
 */
export const stillFollowed = async (
  heartbeats: readonly { name: string; at: number }[],
  fleetd: FleetdHeartbeat | null,
  now: number,
  liveness: (pid: number) => boolean = pidAlive,
): Promise<'fleetd' | 'followers' | 'none'> => {
  if (fleetdReadsPrs(fleetd, now)) return 'fleetd';
  const fresh = heartbeats.filter((h) => heartbeatIsFresh(h.at, now));
  const boardPids = fresh
    .map((h) => /^board\.(\d+)$/.exec(h.name))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]));
  return boardPids.some((pid) => liveness(pid)) ? 'followers' : 'none';
};

/**
 * Composes the reader's GitHub reads from its connector and the `CI` key.
 *
 * @param context - where the scripts and the repository are.
 * @param backend - the connector the reader was started for.
 * @returns the composed reads.
 */
const readsFor = async (context: ShellContext, backend: string): Promise<HostReads> => {
  // NO CONFIG READ WHERE THE SHELL IS ALREADY DECIDED: a Bitbucket reader and
  // the switch start no `plot-config.sh`.
  if (shellReasonOf({ backend, ci: '', override: process.env[HOST_TRANSPORT_ENV], inProcessBackends: IN_PROCESS_BACKENDS, shellCi: shellCiOf(backend) }) !== null) {
    return hostReadsFor(context, { backend, ci: '' });
  }
  const ci = await scriptsShell(context).config('CI', '');
  return hostReadsFor(context, { backend, ci: ci.ok ? ci.value : '' });
};

/**
 * Composes the reader's default-branch refresh: fleetd's world
 * (`defaultBranchWorldFor`) and its tip key (`tipMovedFor`) under
 * `refreshOnChange`, reading `Checks wait` and `Default branch checks` once.
 *
 * @param context - where the scripts and the repository are.
 * @param reads - the composed GitHub reads.
 * @param state - the PR state whose account bound the host slot reads.
 * @param warn - receives the refresh's lines, each repeated line once.
 * @returns the refresh, or `null` where the state home is unread.
 */
const mainFor = async (
  context: ShellContext,
  reads: HostReads,
  state: PrState,
  warn: (line: string) => void,
): Promise<(() => Promise<DefaultBranchOutcome>) | null> => {
  const home = stateHomeAtSync(context.repoRoot);
  if (!('home' in home)) return null;
  const scripts = scriptsShell(context);
  const wait = await scripts.config('Checks wait', '3600');
  const checks = await scripts.config('Default branch checks', '');
  const { world } = defaultBranchWorldFor({
    context,
    home: home.home,
    build: await buildShell(context, reads.api ?? undefined),
    inProcess: reads.api !== null,
    prState: state,
    checksWaitMs: checksWaitMsOf(wait.ok ? wait.value : '3600'),
    checks: checkNamesOf(checks.ok ? checks.value : ''),
  });
  let last: string | null = null;
  return refreshOnChange(world, tipMovedFor(context), (line) => {
    if (line === last) return;
    last = line;
    warn(`${line}\n`);
  });
};

/**
 * Runs the reader: one `fleetPrs` pass per `PR_REFRESH_MS` tick, heartbeating
 * as `reader.<pid>`, exiting once {@link stillFollowed} reads `none` or
 * `fleetd`, `stopRequested` reads true, or `repoExists` reads false, and
 * releasing its claim on the
 * reader lock and removing its `reader.<pid>` heartbeat before it returns. A released claim lets a waiting fleetd elect
 * on its next pass.
 *
 * @param args - the parsed `--lock-dir`/`--connector` pair.
 * @param repoRoot - the repository root; the reader's own `cwd`.
 * @param scriptDir - where the helper scripts live; see {@link scriptDirFor}.
 * @param warn - receives a one-line reason for a pass's own failures.
 * @param liveness - whether a pid names a live process; a test replaces it.
 * @param stopRequested - reads true once a signal asks the reader to stop.
 * @param repoExists - reads whether `repoRoot` still exists; a pass after the
 *   repository is removed would only fail, and its log line would recreate
 *   the removed root's `.plot/logs/`.
 * @param clock - the clock the tick runs on; a test drives it by hand.
 * @param composeReads - composes the GitHub reads, as fleetd's do: in-process
 *   on GitHub with a token, through `plot-host.sh` otherwise.
 * @param composeMain - composes the default-branch refresh; {@link mainFor}
 *   by default. Each pass runs it after the PR read, through `readerMainPass`.
 * @returns the process exit code: always 0 — the reader leaves because no one
 *   follows it or fleetd runs, never because it failed.
 */
export const run = async (
  args: PrReaderArgs,
  repoRoot: string,
  scriptDir: string,
  warn: (line: string) => void = () => undefined,
  liveness: (pid: number) => boolean = pidAlive,
  stopRequested: () => boolean = () => false,
  repoExists: () => boolean = () => existsSync(repoRoot),
  clock: Clock = clockSystem(),
  composeReads: (context: ShellContext, backend: string) => Promise<HostReads> = readsFor,
  composeMain: (context: ShellContext, reads: HostReads, state: PrState, warn: (line: string) => void) => Promise<(() => Promise<DefaultBranchOutcome>) | null> = mainFor,
): Promise<number> => {
  const context = { repoRoot, scriptDir };
  const reads = await composeReads(context, args.connector);
  // THE TRANSPORT LINE IS WRITTEN AT START AND AGAIN ONLY WHEN THE CHOICE
  // CHANGES: a line per pass would bury the log a person reads it from.
  let lastTransport: string | null = null;
  const logTransport = (): void => {
    const line = `plot-pr-reader: ${hostTransportLine(reads.choice)}\n`;
    if (line === lastTransport) return;
    lastTransport = line;
    warn(line);
  };
  logTransport();
  const lock = readerLockFile({ home: args.lockDir });
  const heartbeatName = `reader.${process.pid}`;
  const prLock: PrLock = { lock, name: heartbeatName };
  const state: PrState = freshPrState();
  state.backend = args.connector;
  const scripts = scriptsShell(context);
  const planReadPorts: NamedForeignPrsPorts = {
    scripts: scriptsConfigCached(scripts, repoRoot),
    refs: refsGit(context),
    plans: (ref, planDir) => planStoreRef(refsGit(context), context, ref, planDir),
  };
  const world: PrWorld = {
    scripts,
    host: reads.host,
    // Both transports claim their own slot per request: `plot-host.sh` in its `gh`/`bb` wrappers.
    hostClaimsSlot: true,
    store: prIndexFile({ cwd: repoRoot }),
    // THE FOREIGN PR STORE'S ONE WRITER runs in this pass, under the reader lock, as on fleetd's.
    foreign: foreignPrWorld(foreignPrIndexFile({ cwd: repoRoot }), namedForeignPrsOf(planReadPorts)),
    // A PR A PLAN RECORDS is asked on the next beat the lock is won, as on fleetd's.
    recorded: recordedPrWorld(recordedPrNumbersOf(planReadPorts), { openSweep: true }),
  };
  const prPass = fleetPrs(world, state, prLock, warn);
  // THE DEFAULT BRANCH RIDES THE PR PASS, as on fleetd's PR beat: one writer
  // per repository, fleetd while its heartbeat reads `live`, else the reader
  // that holds the lock.
  const refreshMain = await composeMain(context, reads, state, warn);
  const mainPass = refreshMain === null
    ? null
    : readerMainPass(refreshMain, {
        fleetd: () => {
          const home = stateHomeAtSync(repoRoot);
          return 'home' in home ? readFleetdHeartbeatSync(home.home) : null;
        },
        holdsLock: async () => {
          const held = await lock.holder(args.connector);
          return held.ok && held.value !== null && held.value.pid === process.pid;
        },
        now: () => Date.now(),
      });
  const readPrs = async (): Promise<void> => {
    await prPass();
    logTransport();
    try {
      await mainPass?.();
    } catch (e) {
      warn(`plot-pr-reader: default-branch read failed: ${e instanceof Error ? e.message : String(e)}\n`);
    }
  };

  let stop = false;
  let pulse: RunningPulse | null = null;
  // Ends the current wait at once, so a tick that sets `stop` ends the run
  // without waiting out the poll below.
  let wake: () => void = () => undefined;
  const nap = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  const checkStillFollowed = async (): Promise<void> => {
    const now = Date.now();
    const held = await lock.heartbeats(args.connector);
    const read = held.ok ? held.value : [];
    const home = stateHomeAtSync(repoRoot);
    const beating = 'home' in home ? readFleetdHeartbeatSync(home.home) : null;
    if ((await stillFollowed(read, beating, now, liveness)) !== 'followers') stop = true;
  };

  if (repoExists()) {
    await readPrs();
    await checkStillFollowed();
  } else {
    stop = true;
  }
  if (!stop) {
    pulse = startPulse(clock, PR_REFRESH_MS);
    pulse.add({
      name: 'pr-reader',
      everyNthBeat: 1,
      tick: async () => {
        if (!repoExists()) {
          stop = true;
        } else {
          // BEFORE THE PASS: a board that stopped following, or a fleetd that
          // took over, ends the reader on this beat with no further host call.
          await checkStillFollowed();
          if (!stop) await readPrs();
        }
        if (stop) {
          pulse?.stop();
          wake();
        }
      },
    });
  }

  while (!stop && !stopRequested() && repoExists()) {
    await nap(Math.min(EXIT_CHECK_MS, 5_000));
  }
  pulse?.stop();
  // A released claim reads as no holder, so the next board elects at once
  // rather than following a lock nobody refreshes.
  await lock.release(args.connector, process.pid);
  // A heartbeat left behind names a reader that no longer runs.
  await lock.removeHeartbeat(args.connector, heartbeatName);
  return 0;
};

// Only when RUN, never when imported — see `continue-command.ts` for why.
declare const PLOT_EMBEDDED: boolean | undefined;
if (
  typeof PLOT_EMBEDDED === 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  // Every ledger line this reader and its children write names `reader.<pid>`.
  process.env[CALLER_ENV] = `reader.${process.pid}`;
  const repoRoot = process.cwd();
  const log = processLog(path.join(logDir(repoRoot), 'pr-reader.log'));
  const warn = (line: string): void => void log.write(line);
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed === null) {
    process.stderr.write(`plot-pr-reader: ${USAGE}\n`);
    void endEntry(2);
  } else {
    let signalled = false;
    const onSignal = (signal: NodeJS.Signals): void => {
      if (signalled) void endEntry(signal === 'SIGINT' ? 130 : 143);
      signalled = true;
    };
    process.on('SIGTERM', onSignal);
    process.on('SIGINT', onSignal);
    void endEntry(await run(parsed, repoRoot, scriptDirFor(process.env, import.meta.url), warn, pidAlive, () => signalled));
  }
}
