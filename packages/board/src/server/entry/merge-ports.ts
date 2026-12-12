import { scriptsFor, readConfigAsync, configFor, type BuildBoardOptions } from '../board.ts';
import { realEstate } from '../estate.ts';
import { hostReadsFor } from '@plot-pm/domain/adapters';
import { checkNamesOf, checksWaitMsOf } from '@plot-pm/domain/rules/default-branch';
import { buildShell } from '@plot-pm/domain/adapters/build/build-resolve';
import { refsRemoteGit } from '@plot-pm/domain/adapters/refs/refs-remote-git';
import { callerOf, type Caller } from '@plot-pm/domain/workflows/decision';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import type { MergePorts } from './merge.ts';
import { stateSyncGateFor } from './state-sync-gate.ts';
import { stateHomeReadOf } from '@plot-pm/domain';
import { prHoldPersonIn, releaseHoldPersonIn, repairRecordIn, stateHomeFor } from '../state-home.ts';
import { prIndexFile, releaseHoldFile } from '@plot-pm/domain/adapters';
import type { FinishContext } from './release-finish.ts';
import { plotPathSetOf } from '@plot-pm/fleet/shared/auto-merge';

/**
 * The ports `mergeAt` takes, for the two board-free arms that merge.
 *
 * The estate is the REAL one, whatever `PLOT_BOARD_MOCK` says: the merge reaches
 * the real host through `plot-host.sh`, so it reads the real default-branch
 * reading. A mock estate's null fixture would lift the red-main refusal on a
 * merge that still lands. The estate's `refsGit` answers `remoteSha` as
 * `unaskable`; `mergeAt` reads the default branch's tip through it on a settled
 * reading, so the tip comes from `refsRemoteGit` over `git ls-remote`, as
 * `design.ts` composes it.
 *
 * @param opts - the board options the entry resolved.
 * @param caller - who is asking; read from `PLOT_UNATTENDED` where absent. A board
 *   route that verified a passkey assertion passes `person`.
 * @returns the ports.
 */
export const mergePortsFor = async (
  opts: BuildBoardOptions,
  caller: Caller = callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }),
): Promise<MergePorts> => {
  const estate = realEstate(opts);
  const home = stateHomeFor(opts);
  // The conversation read is in-process only, so the host is the composed one:
  // on the shell transport (no credential, or `PLOT_HOST_TRANSPORT=shell`) it
  // is the shell host, and the merge refuses `human-comment-unread`.
  const backend = await estate.host.backend();
  const { host, api } = await hostReadsFor(
    { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir },
    { backend: backend.ok ? backend.value : null, ci: await readConfigAsync(opts, 'CI', '') },
  );
  const remote = refsRemoteGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });
  const trees = treesGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });
  const refs = { ...estate.refs, remoteSha: remote.remoteSha };
  const stateSync = await stateSyncGateFor(async (key, fallback) => {
    const answer = await configFor(opts).config(key, fallback);
    return answer.ok ? { ok: true, value: answer.value.trim() || fallback } : answer;
  }, { refs, trees, repoRoot: opts.repoRoot });
  return {
    ...(stateSync ? { stateSync } : {}),
    host,
    scripts: scriptsFor(opts),
    defaultBranch: estate.defaultBranch,
    refs,
    checksWaitMs: checksWaitMsOf(await readConfigAsync(opts, 'Checks wait', '3600')),
    now: Date.now,
    // The repair exception on a red default branch: the record, and the
    // CI connector that asks the red commit's runs again. It reads through the
    // composed client, which lists a `<workflow>/<job>` check's jobs; the
    // script lists none, and the red commit would fold `unknown`.
    repair: repairRecordIn(home),
    // Where git names no main checkout, `mergeAt` reads none of the stores
    // above and refuses `state-home-unread` for a PR into the default branch
    // or a `sprint/*` base.
    stateHome: stateHomeReadOf(home),
    build: await buildShell({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }, api ?? undefined),
    // The paths Plot's own commits change, read as fleetd's merge arm reads
    // them: a tip past the settled commit whose every commit stays inside the
    // set counts as settled. Absent, no tip past the settled commit counts.
    plotPaths: plotPathSetOf({ repoRoot: opts.repoRoot, scriptsDir: opts.scriptsDir }),
    checks: checkNamesOf(await readConfigAsync(opts, 'Default branch checks', '')),
    mergeChecks: checkNamesOf(await readConfigAsync(opts, 'Merge checks', '')),
    // A person's hold of one PR, read for every PR whatever its base. Where the
    // home is unread the store's read fails, and `mergeAt` refuses `pr-hold-unreadable`.
    prHold: prHoldPersonIn(home),
    // The release holds, a person's and fleetd's automatic one: `mergeAt`
    // refuses `release-waiting` for a PR into the default branch while either holds.
    releaseHold: {
      record: releaseHoldPersonIn(home),
      // fleetd's automatic hold, which fleetd alone writes; an unread home reads none.
      ...('home' in home ? { auto: releaseHoldFile(home.home) } : {}),
      rows: async () => {
        if (!backend.ok) return backend;
        const held = await prIndexFile({ cwd: opts.repoRoot }).read(backend.value);
        return held.ok ? { ok: true, value: held.value?.rows ?? [] } : held;
      },
    },
    // No in-process fleetd caller reaches this entrance yet — `PLOT_UNATTENDED`
    // maps to 'unattended', never to 'fleetd'.
    caller,
  };
};


/**
 * What `finishRelease` reads and writes through, over the ports a release
 * approval just used.
 *
 * @param opts - the board options the entry resolved.
 * @param ports - the ports {@link mergePortsFor} built.
 * @returns the finish's context; its caller is the approval's.
 */
export const finishContextFor = (opts: BuildBoardOptions, ports: MergePorts): FinishContext => {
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
