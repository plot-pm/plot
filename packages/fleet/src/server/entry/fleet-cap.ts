import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { readFleetSettings, writeFleetSettings } from '../../shared/fleet-settings-store.js';

/**
 * The parallel-agents cap raise `plot-dispatch.sh` runs after a dispatch that
 * exceeded the cap.
 *
 * ```
 * node plot-fleet-cap.mjs <repo-root> <cap>
 * 5
 * ```
 *
 * Reads the current settings through `readFleetSettings`, sets `parallelAgents`
 * and writes all six fields through `writeFleetSettings` with source
 * `dispatch`, the path `POST /api/fleet-controls` takes. Prints the cap as
 * written, after the floor.
 */

const USAGE = 'usage: plot-fleet-cap.mjs <repo-root> <cap>';

type Printer = (s: string) => void;

/**
 * Merges a new cap onto the current settings and writes them.
 *
 * @param argv - `<repo-root> <cap>`.
 * @param scriptsDir - the scripts directory `plot-config.sh` is read through.
 * @param write - where the written cap goes.
 * @param warn - where a refusal goes.
 * @returns the exit code: 0 written, 1 the write failed, 2 unreadable arguments.
 */
export const run = async (
  argv: readonly string[],
  scriptsDir: string,
  write: Printer = (s) => process.stdout.write(s),
  warn: Printer = (s) => process.stderr.write(s),
): Promise<number> => {
  const [repoRoot, rawCap, ...extra] = argv;
  if (repoRoot === undefined || repoRoot === '' || rawCap === undefined || extra.length > 0) {
    warn(`plot-fleet-cap: ${USAGE}\n`);
    return 2;
  }
  if (!/^[0-9]+$/.test(rawCap)) {
    warn(`plot-fleet-cap: the cap is not a whole number: '${rawCap}'\n`);
    return 2;
  }
  try {
    const current = await readFleetSettings({ repoRoot, scriptsDir });
    const next = { ...current, parallelAgents: Number(rawCap) };
    writeFleetSettings(repoRoot, next, 'dispatch');
    const written = await readFleetSettings({ repoRoot, scriptsDir });
    write(`${written.parallelAgents}\n`);
    return 0;
  } catch (err) {
    warn(`plot-fleet-cap: cannot write fleet controls: ${(err as Error).message}\n`);
    return 1;
  }
};

// Only when RUN, never when imported; see `fleet-size.ts` for why the URL is
// compared through `pathToFileURL`.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const scriptsDir =
    process.env.PLOT_SCRIPTS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  void endEntry(await run(process.argv.slice(2), scriptsDir));
}
