import { answered, failed, type PortResult } from '../../port-result.ts';
import type { Processes } from '../../ports/processes.ts';
import { asLines, asText, runProcess, runScript } from '../run-script.ts';
import { processAnswers, type FixedAnswers } from '../git-dirs/git-dirs.ts';
import type { ShellContext } from '../scripts.ts';
import { signalZero } from '../signal-zero.ts';

/**
 * `ps -o etime=` output → seconds, or null for anything it does not recognise.
 *
 * The four shapes `etime` emits, all measured on macOS 2026-08-19: `MM:SS`,
 * `HH:MM:SS`, `DD-HH:MM:SS`, and — for a dead pid — nothing at all. Linux adds
 * no fifth shape. Anything else, a localised `ps` or a future format, yields
 * null: an unparsed reading is an absent uptime and never a zero one.
 *
 * @param raw - what `ps` printed.
 * @returns the elapsed seconds, or null where the shape is unrecognised.
 */
export const parseEtime = (raw: string): number | null => {
  const text = raw.trim();
  if (!text) return null;
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(text);
  if (!m) return null;
  const [, d, h, min, s] = m;
  const days = d ? Number(d) : 0;
  const hours = h ? Number(h) : 0;
  return days * 86_400 + hours * 3_600 + Number(min) * 60 + Number(s);
};

/** The {@link Processes} questions about one pid, which need no desk and no table. */
export type ProcessProbes = Omit<Processes, 'table'>;

/**
 * Answers the questions about one pid with `ps`, `pgrep` and `kill -0`.
 *
 * @param context - where the repository is.
 * @param _answers - kept for the callers' signature; unused.
 * @returns the probes.
 */
export const processesShell = (context: ShellContext, _answers: FixedAnswers = processAnswers): ProcessProbes => {
  const inRepo = { cwd: context.repoRoot };

  return {
    isAlive: async (pid) => {
      if (!Number.isInteger(pid) || pid <= 0) return answered(false);
      const alive = signalZero(pid);
      return alive === null ? failed() : answered(alive);
    },

    childrenOf: async (pid): Promise<PortResult<readonly number[]>> => {
      // MATCHES `_kill_tree`'s OWN READ (`plot-worker-loop.sh:2054`): `pgrep -P`
      // lists direct children, and a parent with none exits 1 having printed
      // nothing — an answer (no children), never a failure.
      const run = await runProcess('pgrep', ['-P', String(pid)], inRepo);
      if (run.code !== 0) return answered<readonly number[]>([]);
      return answered(
        asLines(run.stdout)
          .map((line) => Number(line))
          .filter((n) => Number.isInteger(n) && n > 0),
      );
    },

    startedAt: (pid) =>
      runScript(
        'bash',
        ['-c', `ps -o lstart= -p ${pid}`],
        (stdout) => {
          const started = Date.parse(asText(stdout));
          if (Number.isNaN(started)) throw new Error(`ps: unreadable start time for ${pid}`);
          return started;
        },
        inRepo,
      ),

    uptimeSeconds: async (pid) => {
      // A pid at or below zero is refused before it reaches `ps`. `kill -0 0`
      // signals the caller's whole process group, and the equivalent trap has
      // been sprung in this repo before — so `0` answers null rather than being
      // asked about.
      if (!Number.isInteger(pid) || pid <= 0) return answered<number | null>(null);
      const run = await runProcess('ps', ['-o', 'etime=', '-p', String(pid)], inRepo);
      // A non-zero exit IS the reading: `ps` exits non-zero for a pid nobody is
      // running, and *nothing is running under this pid* is the answer the
      // panel renders as an absent uptime.
      return answered<number | null>(run.code === 0 ? parseEtime(run.stdout) : null);
    },
  };
};
