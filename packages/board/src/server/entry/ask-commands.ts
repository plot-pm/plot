import path from 'node:path';
import { runLogFile } from '@plot-pm/domain/adapters';
import { stateHomeAtSync } from '@plot-pm/domain/adapters/main-checkout';
import { scriptsFor, type BuildBoardOptions } from '../board.ts';
import { appendPersonLine, type PersonLine } from './person-line.ts';

/**
 * One `plot-ask.mjs` command that a module registers from outside `main.ts`.
 *
 * @param argv - the process arguments after the script name; `argv[0]` is the command.
 * @param here - the directory the artifact sits in.
 * @param write - where the answer goes.
 * @returns the process exit code.
 */
export type AskCommand = (argv: string[], here: string, write: (s: string) => void) => Promise<number>;

const commands = new Map<string, AskCommand>();

/**
 * Records the command `name` for `plot-ask.mjs`. A second registration for the same name replaces the first.
 *
 * A module must register before `main.ts` runs, so the bundle entry imports it ahead of `main.ts`.
 *
 * @param name - the command word, `argv[0]`.
 * @param command - the command.
 */
export const registerAskCommand = (name: string, command: AskCommand): void => {
  commands.set(name, command);
};

/**
 * The command registered for `name`.
 *
 * @returns the command, or `undefined` where no module registered one.
 */
export const askCommandFor = (name: string | undefined): AskCommand | undefined =>
  name === undefined ? undefined : commands.get(name);

/**
 * Reads the `--flag <value>` pairs after a hold verb's subject.
 *
 * @param rest - the arguments after the subject.
 * @param allowed - the flags the verb takes.
 * @returns each flag's value, or `null` for an unknown or repeated flag, or a flag with no value.
 */
export const holdFlags = (rest: readonly string[], allowed: readonly string[]): Record<string, string> | null => {
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i] ?? '';
    const value = rest[i + 1];
    if (!allowed.includes(flag) || flag in flags || value === undefined || value === '') return null;
    flags[flag] = value;
  }
  return flags;
};

/** Where the plot helper scripts sit, relative to this artifact. */
const scriptsDirFor = (here: string): string =>
  process.env.PLOT_SCRIPTS_DIR ?? path.resolve(here, '..');

/**
 * The configured plan directory, read the way every other helper reads config.
 *
 * Through the `Scripts` port rather than a second parser: the key has a default
 * and an override, and a duplicate reader is how the two drift. A repo that
 * cannot be asked falls back to the same default the script does.
 */
const planDirFor = (opts: BuildBoardOptions): string => {
  const answer = scriptsFor(opts).configSync('Plan directory', 'docs/plans/');
  if (!answer.ok) return 'docs/plans';
  return (answer.value.trim() || 'docs/plans/').replace(/\/$/, '');
};

/** Everything the entry point needs, assembled from the environment. */
export interface EntryContext {
  opts: BuildBoardOptions;
  planDir: string;
}

/**
 * Assemble the context this process runs in.
 *
 * The same two environment variables the board reads, so a caller that can
 * point the board at a repo can point this at the same one.
 *
 * @param here the directory this artifact sits in
 * @returns the estate options and the configured plan directory
 */
export const contextFrom = (here: string): EntryContext => {
  const repoRoot = process.env.PLOT_REPO_ROOT ?? process.cwd();
  const opts: BuildBoardOptions = {
    repoRoot,
    scriptsDir: scriptsDirFor(here),
    // The four state files live under the main checkout, also from a linked worktree.
    stateHome: stateHomeAtSync(repoRoot),
  };
  return { opts, planDir: planDirFor(opts) };
};

/**
 * Appends the `person` line for a hold or lift that landed, and reports a
 * failed append on stderr; the act's exit code does not change.
 *
 * @param repoRoot - the repository whose run log takes the line.
 * @param command - the `plot-ask.mjs` command, for the stderr report.
 * @param line - the act, its detail and the fields it knows.
 * @returns once the append was tried; never rejects.
 */
export const appendHoldLine = async (repoRoot: string, command: string, line: PersonLine): Promise<void> => {
  if (!(await appendPersonLine(runLogFile({ cwd: repoRoot }), line))) {
    process.stderr.write(`plot-ask: ${command}: the act landed, but could not append its person line to the run log\n`);
  }
};
