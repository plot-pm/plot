import { answered, failed, type PortResult } from '../../port-result.ts';
import type { BoardControl } from '../../ports/board-control.ts';
import type { Scripts } from '../../ports/scripts.ts';
import type { ShellContext } from '../scripts.ts';
import { scriptsShell } from '../scripts/scripts-shell.ts';

/** How long one start may take: the script's 20 s bind wait, its 30 s fetch, and headroom. */
const START_TIMEOUT_MS = 120_000;

/**
 * Turns one script run into a port answer.
 *
 * @param run - the run's streams and exit code.
 * @returns stdout on exit 0; otherwise `failed` with stdout and stderr joined.
 */
const reading = (run: { stdout: string; stderr: string; code: number }): PortResult<string> =>
  run.code === 0 ? answered(run.stdout) : failed([run.stdout, run.stderr].filter((s) => s.trim() !== '').join('\n'));

/**
 * The {@link BoardControl} port over `plot-board-probe.sh` and `plot-boardctl.sh`.
 *
 * @param context - the repository the board serves and the scripts directory.
 * @param scripts - runs the scripts; defaults to the shell runner over `context`.
 * @returns the port.
 */
export const boardControlShell = (
  context: ShellContext,
  scripts: Pick<Scripts, 'awaited'> = scriptsShell(context),
): BoardControl => ({
  probe: async () => reading(await scripts.awaited('plot-board-probe.sh', [])),
  start: async () => reading(await scripts.awaited('plot-boardctl.sh', ['--start'], { timeoutMs: START_TIMEOUT_MS })),
  status: async () => reading(await scripts.awaited('plot-boardctl.sh', ['--status'])),
});
