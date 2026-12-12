import { answered, failed, type PortResult } from '../../port-result.js';
import type { HandOverOptions, VerifyRun, VerifyRunResult } from '../../ports/verify-run.js';

/** One call a fixture `VerifyRun` received. */
export type VerifyRunCall =
  | { kind: 'handOver'; bundle: string; argv: readonly string[]; options: HandOverOptions }
  | { kind: 'installDependencies'; dir: string };

/** What a fixture `VerifyRun` answers, and where it records its calls. */
export interface VerifyRunFixture {
  /** The answer of every `handOver` call; absent means every call fails. */
  handOver?: VerifyRunResult;
  /** The answer of every `installDependencies` call; absent means exit 0 with no output. */
  install?: VerifyRunResult;
  /** Every call this fixture received, in order. */
  calls?: VerifyRunCall[];
}

/**
 * Answers verification-run calls from a table instead of a child process.
 *
 * @param fixture - the answers and where to record calls.
 * @returns a `VerifyRun` that starts no process.
 */
export const verifyRunFixture = (fixture: VerifyRunFixture = {}): VerifyRun => ({
  handOver: async (bundle, argv, options): Promise<PortResult<VerifyRunResult>> => {
    fixture.calls?.push({ kind: 'handOver', bundle, argv, options });
    return fixture.handOver === undefined ? failed<VerifyRunResult>() : answered(fixture.handOver);
  },
  installDependencies: async (dir): Promise<PortResult<VerifyRunResult>> => {
    fixture.calls?.push({ kind: 'installDependencies', dir });
    return answered(fixture.install ?? { code: 0, stdout: '', stderr: '' });
  },
});
