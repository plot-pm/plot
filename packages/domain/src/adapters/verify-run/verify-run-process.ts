import { answered, type PortResult } from '../../port-result.js';
import type { VerifyRun, VerifyRunResult } from '../../ports/verify-run.js';
import { runProcess } from '../run-script.js';

/** The values a {@link verifyRunProcess} runs under. */
export interface VerifyRunSettings {
  /** The bound on one handed-over command, in milliseconds. */
  handOverTimeoutMs: number;
  /** The bound on one frozen install, in milliseconds. */
  installTimeoutMs: number;
  /** The environment word set to `1` on a handed-over command. */
  handOverEnv: string;
}

/**
 * Runs a verification run's children as local processes: `node` for the
 * hand-over and `pnpm install --frozen-lockfile` for the install.
 *
 * @param settings - the bounds and the hand-over's environment word.
 * @returns a `VerifyRun` that answers every call, a child that could not start
 *   included, with the exit code `runProcess` reports.
 */
export const verifyRunProcess = (settings: VerifyRunSettings): VerifyRun => ({
  handOver: async (bundle, argv, options): Promise<PortResult<VerifyRunResult>> => {
    const ran = await runProcess('node', [bundle, ...argv], {
      cwd: options.cwd,
      env: { [settings.handOverEnv]: '1' },
      timeoutMs: settings.handOverTimeoutMs,
    });
    return answered({ code: ran.code, stdout: ran.stdout, stderr: ran.stderr });
  },

  installDependencies: async (dir): Promise<PortResult<VerifyRunResult>> => {
    const ran = await runProcess('pnpm', ['install', '--frozen-lockfile'], {
      cwd: dir,
      timeoutMs: settings.installTimeoutMs,
    });
    return answered({ code: ran.code, stdout: ran.stdout, stderr: ran.stderr });
  },
});
