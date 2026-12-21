import { readFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { answered, failed, type PortResult } from '../../port-result.ts';
import type { BoardControl } from '../../ports/board-control.ts';
import type { Scripts } from '../../ports/scripts.ts';
import { runProcess, type ScriptRun } from '../run-script.ts';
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
 * Lists a process and its descendants from one `ps -eo pid=,ppid=` reading.
 *
 * @param table - the `ps` output: one `pid ppid` pair per line.
 * @param root - the pid whose tree is wanted.
 * @returns the root and every descendant found in the table; the root alone
 *   where the table names none.
 */
export const treeOf = (table: string, root: number): number[] => {
  const pairs = table
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter((pair): pair is [number, number] => pair.length === 2 && pair.every((n) => Number.isInteger(n) && n > 0));
  const tree = new Set([root]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid] of pairs) {
      if (tree.has(ppid) && !tree.has(pid)) {
        tree.add(pid);
        grew = true;
      }
    }
  }
  return [...tree];
};

/**
 * Reads the TCP ports from `lsof -F n` output.
 *
 * @param fields - the `lsof` output, one field per line.
 * @returns each listening port in the order `lsof` names it, without repeats.
 */
export const listeningPorts = (fields: string): number[] => {
  const ports = fields
    .split('\n')
    .map((line) => /^n.*:(\d+)$/.exec(line.trim())?.[1])
    .filter((port): port is string => port !== undefined)
    .map(Number)
    .filter((port) => port > 0);
  return [...new Set(ports)];
};

/**
 * A port free on 127.0.0.1: bound as port 0, read, and released.
 *
 * @returns the port, or `failed` where nothing could be bound.
 */
const freePort = (): Promise<PortResult<number>> =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.on('error', () => resolve(failed('no port on 127.0.0.1 could be bound')));
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address !== null && typeof address === 'object' ? address.port : 0;
      server.close(() => resolve(port > 0 ? answered(port) : failed('the bound socket named no port')));
    });
  });

/** Runs one command; the signature {@link boardControlShell} takes for its process questions. */
export type RunCommand = (command: string, args: readonly string[]) => Promise<ScriptRun>;

/**
 * The port the board `plot-boardctl.sh --start` recorded for this repository
 * listens on.
 *
 * @param repoRoot - a directory inside the repository.
 * @param run - runs `git`, `ps` and `lsof`.
 * @returns the port, or `undefined` where no recorded board is alive and listening.
 */
const recordedBoardPort = async (repoRoot: string, run: RunCommand): Promise<number | undefined> => {
  const top = await run('git', ['-C', repoRoot, 'rev-parse', '--show-toplevel']);
  const root = top.code === 0 && top.stdout.trim() !== '' ? top.stdout.trim() : repoRoot;
  const recorded = await readFile(path.join(root, '.plot', 'state', 'board.pid'), 'utf8').catch(() => '');
  const pid = Number(recorded.replace(/\D/g, ''));
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  const table = await run('ps', ['-eo', 'pid=,ppid=']);
  if (table.code !== 0) return undefined;
  const tree = treeOf(table.stdout, pid);
  const open = await run('lsof', ['-nP', '-a', '-p', tree.join(','), '-iTCP', '-sTCP:LISTEN', '-Fn']);
  if (open.code !== 0) return undefined;
  return listeningPorts(open.stdout)[0];
};

/**
 * The {@link BoardControl} port over `plot-board-probe.sh` and `plot-boardctl.sh`.
 *
 * @param context - the repository the board serves and the scripts directory.
 * @param scripts - runs the scripts; defaults to the shell runner over `context`.
 * @param run - runs `git`, `ps` and `lsof` for {@link BoardControl.secondPort};
 *   defaults to a process in the repository.
 * @returns the port.
 */
export const boardControlShell = (
  context: ShellContext,
  scripts: Pick<Scripts, 'awaited'> = scriptsShell(context),
  run: RunCommand = (command, args) => runProcess(command, args, { cwd: context.repoRoot }),
): BoardControl => ({
  probe: async () => reading(await scripts.awaited('plot-board-probe.sh', [])),
  start: async (port) =>
    reading(
      await scripts.awaited('plot-boardctl.sh', port === undefined ? ['--start'] : ['--start', '--port', String(port)], {
        timeoutMs: START_TIMEOUT_MS,
      }),
    ),
  secondPort: async () => {
    const recorded = await recordedBoardPort(context.repoRoot, run);
    return recorded === undefined ? freePort() : answered(recorded);
  },
  status: async () => reading(await scripts.awaited('plot-boardctl.sh', ['--status'])),
});
