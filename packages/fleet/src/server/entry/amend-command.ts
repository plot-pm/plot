import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fleetStateVouched } from '@plot-pm/domain/adapters/fleet-state/fleet-state-file';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { callerOf, type Caller, type DeskMonitors, type FleetReading } from '@plot-pm/domain';
import { amendSlice, type AmendReaders } from '../../shared/amend-command.js';
import { ANSWER_MAX } from '../../shared/continuation.js';
import { refusal } from '../../shared/continue-command.js';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';

/**
 * A person's `amend` controller, with no board and no HTTP.
 *
 * ```
 * node plot-amend-command.mjs <branch> <instruction>
 * node plot-amend-command.mjs <branch> -        # the instruction on stdin
 * ```
 *
 * Looks the branch up in the pulse the fleet bridged to disk, asks the
 * domain's `amendTarget`, and on `amend` starts one NEW agent on the desk with
 * the instruction. `PLOT_UNATTENDED=1` refuses before anything is read.
 */

/** The usage line. */
const USAGE = 'usage: plot-amend-command.mjs <branch> <instruction | ->';

type Printer = (s: string) => void;

/** The seams a test replaces. */
export interface AmendCommandDeps {
  /** The fleet reading the branch is looked up in; the bridge file where absent. */
  pulse?: (repoRoot: string) => FleetReading | null;
  /** Starts the desk's monitor; the shell script where absent. */
  monitors?: DeskMonitors;
  /** The readings; the adapters where absent. */
  readers?: AmendReaders;
  /** Who is asking; `PLOT_UNATTENDED=1` maps to `'unattended'` where absent. */
  caller?: Caller;
  /** Reads the instruction from stdin; the process's stdin where absent. */
  stdin?: () => string;
}

/**
 * Reads the pulse the fleet bridged to disk.
 *
 * @param repoRoot - the repository root.
 * @returns the bridged reading, or `null` where there is no trustworthy one.
 */
const bridgedPulse = (repoRoot: string): FleetReading | null => {
  const read = fleetStateVouched(repoRoot).readSync();
  return read.ok && read.value !== null ? read.value.pulse : null;
};

/**
 * Runs the amend command.
 *
 * @param argv - the branch and the instruction, or `-` for stdin.
 * @param cwd - where the command runs; the repository is found from it.
 * @param scriptDir - where the helper scripts are.
 * @param deps - test seams.
 * @param write - where the report goes.
 * @param warn - where refusals go.
 * @returns the process exit code — 0 an agent started, 1 refused or failed, 2 bad arguments.
 */
export const run = async (
  argv: readonly string[],
  cwd: string,
  scriptDir: string,
  deps: AmendCommandDeps = {},
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const [branch, given, ...extra] = argv;
  if (branch === undefined || branch === '' || given === undefined || given === '' || extra.length > 0) {
    warn(`plot-amend-command: ${USAGE}\n`);
    return 2;
  }
  const caller = deps.caller ?? callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' });
  if (caller === 'unattended') {
    const refused = refusal('unattended');
    if (refused.kind === 'refused') warn(`plot-amend-command: ${refused.reason}: ${refused.detail}\n`);
    return 1;
  }
  const instruction = given === '-' ? (deps.stdin ?? (() => readFileSync(0, 'utf8')))() : given;
  if (instruction.trim() === '') {
    warn('plot-amend-command: the instruction is empty\n');
    return 2;
  }
  if (instruction.length > ANSWER_MAX) {
    warn(`plot-amend-command: the instruction is longer than ${ANSWER_MAX} characters\n`);
    return 2;
  }
  const probe = await refsGit({ repoRoot: cwd, scriptDir }).repoRoot();
  if (!probe.ok) {
    warn('plot-amend-command: not a git repository — run this from inside the checkout\n');
    return 1;
  }
  const repoRoot = probe.value;
  const started = await amendSlice({
    opts: { repoRoot, scriptsDir: scriptDir },
    pulse: (deps.pulse ?? bridgedPulse)(repoRoot),
    branch,
    instruction,
    caller,
    monitors: deps.monitors,
    readers: deps.readers,
  });
  if (started.kind === 'refused') {
    warn(`plot-amend-command: ${started.reason}: ${started.detail}\n`);
    return 1;
  }
  if (started.kind === 'failed') {
    warn(`plot-amend-command: ${started.error}\n`);
    return 1;
  }
  write(
    `amended ${branch}: pid ${started.pid} (replaces ${started.previousPid || 'none'})\n` +
      `log ${started.log}\n` +
      "a person's hold on this branch, if one holds, stays; lifting it is the person's act\n" +
      (started.warning ? `warning: ${started.warning}\n` : ''),
  );
  return 0;
};

// Only when RUN, never when imported; see `dispatch-command.ts` for why.
declare const PLOT_EMBEDDED: boolean | undefined;
if (
  typeof PLOT_EMBEDDED === 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const scriptDir =
    process.env.PLOT_SCRIPTS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  void endEntry(await run(process.argv.slice(2), process.cwd(), scriptDir));
}
