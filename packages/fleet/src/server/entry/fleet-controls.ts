import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import {
  fleetSettingsPath,
  readFleetSettingsSourced,
  type SourcedFleetSettings,
  type SwitchName,
} from '../../shared/fleet-settings-store.js';

/**
 * The fleet controls in force, as one line, for `plot-fleetctl.sh --start`,
 * `--restart` and `--status`.
 *
 * ```
 * node plot-fleet-controls.mjs <repo-root>
 * controls: auto-dispatch off, auto-review on (config), auto-verify off, auto-design off, auto-admit off, cap 3 — /repo/.plot/state/fleet-controls.json
 * ```
 *
 * Reads the settings through `readFleetSettingsSourced`. A switch the
 * controls file does not hold carries `(config)`. Exits 0 on every reading,
 * and prints a `controls: unreadable` line where the read fails, so the caller
 * prints the line and goes on.
 */

const USAGE = 'usage: plot-fleet-controls.mjs <repo-root>';

/** The switches in the order the line names them, with the word for each. */
const SWITCH_WORDS: readonly (readonly [SwitchName, string])[] = [
  ['autoDispatch', 'auto-dispatch'],
  ['autoReview', 'auto-review'],
  ['autoVerify', 'auto-verify'],
  ['autoDesign', 'auto-design'],
  ['autoAdmit', 'auto-admit'],
];

type Printer = (s: string) => void;

/**
 * The controls line for one reading.
 *
 * @param reading - the settings and the switches the file holds.
 * @param file - the controls file's path.
 * @returns `controls: <switch> on|off[ (config)], …, cap <n> — <file>`.
 */
export const controlsLine = (reading: SourcedFleetSettings, file: string): string => {
  const switches = SWITCH_WORDS.map(([name, word]) => {
    const value = reading.settings[name] ? 'on' : 'off';
    return reading.fromFile.includes(name) ? `${word} ${value}` : `${word} ${value} (config)`;
  });
  return `controls: ${switches.join(', ')}, cap ${reading.settings.parallelAgents} — ${file}`;
};

/**
 * Prints the controls line for a repository.
 *
 * @param argv - `<repo-root>`.
 * @param scriptsDir - the scripts directory `plot-config.sh` is read through.
 * @param write - where the line goes.
 * @param warn - where a usage refusal goes.
 * @returns the exit code: 0 printed, 2 unreadable arguments.
 */
export const run = async (
  argv: readonly string[],
  scriptsDir: string,
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const [repoRoot, ...extra] = argv;
  if (repoRoot === undefined || repoRoot === '' || extra.length > 0) {
    warn(`plot-fleet-controls: ${USAGE}\n`);
    return 2;
  }
  const file = fleetSettingsPath(repoRoot);
  try {
    write(`${controlsLine(await readFleetSettingsSourced({ repoRoot, scriptsDir }), file)}\n`);
  } catch (err) {
    write(`controls: unreadable (${(err as Error).message}) — ${file}\n`);
  }
  return 0;
};

// Only when RUN, never when imported; see `fleet-size.ts` for why the URL is
// compared through `pathToFileURL`.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const scriptsDir =
    process.env.PLOT_SCRIPTS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  void endEntry(await run(process.argv.slice(2), scriptsDir));
}
