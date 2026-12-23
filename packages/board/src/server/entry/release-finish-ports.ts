import { scriptsFor, type BuildBoardOptions } from '../board.ts';
import { realEstate } from '../estate.ts';
import { callerOf, type Caller } from '@plot-pm/domain/workflows/decision';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import type { HandMergeBoardPorts } from './hand-merge-ports.ts';
import type { FinishContext } from './release-finish.ts';

/**
 * What `finishRelease` reads and writes through, over the ports a release
 * approval just used.
 *
 * @param opts - the board options the entry resolved.
 * @param ports - the ports {@link handMergePortsFor} built.
 * @returns the finish's context; its caller is the approval's.
 */
export const finishContextFor = (opts: BuildBoardOptions, ports: Pick<HandMergeBoardPorts, 'scripts' | 'caller' | 'checksWaitMs'>): FinishContext => {
  const estate = realEstate(opts);
  return {
    repoRoot: opts.repoRoot,
    refs: estate.refs,
    host: estate.host,
    planStore: estate.planStore,
    scripts: ports.scripts,
    trees: treesGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
    scriptDir: opts.scriptsDir,
    caller: ports.caller,
    tagWaitMs: ports.checksWaitMs,
    pollMs: 15_000,
  };
};

/**
 * What `finishReleaseVersion` reads and writes through, with no host read.
 *
 * The version entry resolves the release merge from the tag locally, so it
 * builds no merge ports. It waits for no tag: `tagWaitMs` is 0.
 *
 * @param opts - the board options the entry resolved.
 * @param caller - who is asking; read from `PLOT_UNATTENDED` where absent.
 * @returns the finish's context.
 */
export const versionFinishContextFor = (
  opts: BuildBoardOptions,
  caller: Caller = callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }),
): FinishContext => {
  const estate = realEstate(opts);
  return {
    repoRoot: opts.repoRoot,
    refs: estate.refs,
    host: estate.host,
    planStore: estate.planStore,
    scripts: scriptsFor(opts),
    trees: treesGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
    scriptDir: opts.scriptsDir,
    caller,
    tagWaitMs: 0,
    pollMs: 15_000,
  };
};
