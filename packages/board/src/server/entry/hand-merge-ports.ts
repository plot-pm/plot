import { hostReadsFor } from '@plot-pm/domain/adapters';
import { scriptsFor, readConfigAsync, type BuildBoardOptions } from '../board.ts';
import { realEstate } from '../estate.ts';
import { callerOf, type Caller } from '@plot-pm/domain/workflows/decision';
import type { ReleaseApprovePorts } from '@plot-pm/domain/workflows/release-approve';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import { prHoldPersonIn, stateHomeFor } from '../state-home.ts';

/** The ports a hand merge and a release approval take, plus the tag wait a release finish reads. */
export interface HandMergeBoardPorts extends ReleaseApprovePorts {
  /** The full script port: a release finish runs more than `hostSaid`. */
  readonly scripts: Scripts;
  /** `Checks wait`, in milliseconds: how long a release finish waits for its tag. */
  readonly checksWaitMs: number;
}

/**
 * Reads `Checks wait` as milliseconds.
 *
 * @param value - the configured value, in seconds.
 * @returns the value times 1000 where it is a positive finite number, else 3 600 000.
 */
export const checksWaitMsFrom = (value: string): number => {
  const seconds = Number(value.trim());
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 3_600_000;
};

/**
 * The ports `handMergeAt` and `releaseApproveAt` take, for the board-free arms that merge.
 *
 * The estate is the real one, whatever `PLOT_BOARD_MOCK` says: the merge reaches
 * the real host through `plot-host.sh`. The host is the composition
 * `hostReadsFor` builds over the estate's shell host, so `ciWorkflows` answers
 * in-process where a host token resolves, and through `gitCiWorkflows` from the
 * git checkout where the shell reads.
 *
 * @param opts - the board options the entry resolved.
 * @param caller - who is asking; read from `PLOT_UNATTENDED` where absent. A board
 *   route that verified a passkey assertion passes `person`.
 * @returns the ports.
 */
export const handMergePortsFor = async (
  opts: BuildBoardOptions,
  caller: Caller = callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }),
): Promise<HandMergeBoardPorts> => {
  const estate = realEstate(opts);
  const backend = await estate.host.backend();
  const { host } = await hostReadsFor(
    { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir },
    { backend: backend.ok ? backend.value : null, ci: await readConfigAsync(opts, 'CI', '') },
    { shell: estate.host },
  );
  return {
    host,
    refs: estate.refs,
    scripts: scriptsFor(opts),
    prHold: prHoldPersonIn(stateHomeFor(opts)),
    checksWaitMs: checksWaitMsFrom(await readConfigAsync(opts, 'Checks wait', '3600')),
    caller,
  };
};
