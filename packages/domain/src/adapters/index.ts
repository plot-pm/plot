/**
 * `@plot-pm/domain/adapters` — the implementations that reach the world, and
 * the fixtures that stand in for it.
 *
 * A SECOND entry point rather than more of the first. `src/index.ts` is what a
 * pure consumer imports, and it excludes this directory on purpose: an
 * `export *` from here would put `node:child_process` on the import graph of
 * every module that reads an entity, making the package's purity boundary
 * depend on tree-shaking rather than on the module graph.
 *
 * That reasoning bounds who may import THIS barrel. It is for a composition
 * root — the one place in a program that chooses which world the ports answer
 * from. Everything above the ports takes the adapters it was given and cannot
 * tell which of these it holds, which is the entire substitution the ports
 * exist for.
 */
export { shellContext, scriptPath, planParserPath, type ShellContext } from './scripts.ts';

export { scriptsShell } from './scripts/scripts-shell.ts';
export { scriptsConfigCached } from './scripts/config-cache.ts';

export { planStoreShell } from './plan-store/plan-store-shell.ts';
export { planStoreRef } from './plan-store/plan-store-ref.ts';
export {
  planStoreFixture,
  planRecord,
  type PlanStoreFixture,
} from './plan-store/plan-store-fixture.ts';

export { hostShell } from './host/host-shell.ts';
export { hostReadsFor, hostWithListing, IN_PROCESS_BACKENDS, type HostReads, type HostReadsBasis, type HostReadsOptions } from './host/host-reads.ts';
export type { GithubApi } from './host/github-api.ts';
export { BITBUCKET_PAGE_LENGTHS, BITBUCKET_REQUEST_PAGELEN, listingPagingFor, walkToLimit } from './host/listing-paging.ts';
export { hostFixture, type HostFixture } from './host/host-fixture.ts';

// THE TRACKER'S TWO CONNECTORS, and they are two rather than one with a branch:
// each holds its own account, its own token and its own window, and neither
// ever sees the other's. `trackerNone` beside them is not a fixture — it is the
// default configuration, a repository whose plans ARE the tracker.
export { trackerGithub } from './tracker/tracker-github.ts';
export { trackerJira } from './tracker/tracker-jira.ts';
export { trackerReadsFor, type TrackerReads, type TrackerReadsOptions } from './tracker/tracker-transport.ts';
export type { JiraInProcess } from './tracker/tracker-jira.ts';
export { trackerNone } from './tracker/tracker-none.ts';
export {
  HOST_ISSUE_LISTERS,
  TICKET_SOURCES,
  TRACKER_LISTERS,
  TRACKER_PROJECT_KEY_SCHEMES,
  TRACKER_VERSION_SCHEMES,
  trackerFor,
  trackerShell,
  trackerForIssues,
  trackerGitHost,
  trackerOfSource,
} from './tracker/tracker-resolve.ts';
export { trackerFixture, type TrackerFixture } from './tracker/tracker-fixture.ts';

export { stateSyncFile, STATE_SYNC_HOME_ENV, type StateSyncFileOptions } from './state-sync-record/state-sync-file.ts';

export { shapeRoundRecordFile, shapeRoundRecordPath } from './shape-round-record/shape-round-record-file.ts';

// THE RELEASE-FINISH RECORD'S FILE ADAPTER. One file per version under
// `.plot/state/release-finish/`, local to the machine, written by the finish.
export { releaseFinishRecordFile, releaseFinishRecordPath } from './release-finish-record/release-finish-record-file.ts';

// THE PASSKEY'S FILE ADAPTER. One file under `.plot/state/`, written by the
// board's registration route; the signature check is `node:crypto`.
export { passkeyFile, passkeyPath } from './passkey/passkey-file.ts';

// THE ADOPTION'S GIT AND ITS SNAPSHOT FILE. `plot-adopt.mjs` reads the tree
// before its first write and commits the difference on `commit`.
export { adoptionGit, adoptionSnapshotFile, adoptionSnapshotPath } from './adoption-tree/adoption-tree-git.ts';

export { stateHomeAtSync } from './main-checkout.ts';
export { stateHomeAt } from './state-home/state-home-git.ts';

// THE PLUGIN REGISTRY. Reads Claude Code's `installed_plugins.json` for the
// plugin-install bundles.
export {
  pluginRegistryFile,
  pluginRootOf,
  type PluginRegistryFileOptions,
} from './plugin-registry/plugin-registry-file.ts';

export { refsGit } from './refs/refs-git.ts';
export { refFilesFs, type RefFiles } from './refs/ref-files-fs.ts';
// THE OBJECT READER. fleetd and the board server install one per repository at
// start; `refsGit` reads blobs and trees through it where one is held.
export {
  installObjectsReader,
  objectReaders,
  processObjects,
  type InstallObjectsOptions,
  type ObjectReaders,
  type ObjectsInstall,
} from './refs/object-readers.ts';
export { refsRemoteGit, type RunCommand } from './refs/refs-remote-git.ts';
export { refsFixture, type RefsFixture } from './refs/refs-fixture.ts';

export { treesGit } from './trees/trees-git.ts';
export { treesFixture, type TreesFixture } from './trees/trees-fixture.ts';
export { gitIdentityFixture, type GitIdentityFixture } from './git-identity/git-identity-fixture.ts';

export { clockSystem, clockFixed, clockManual } from './clock/clock-system.ts';

export { writeProbeShell, type WriteProbeShellOptions } from './write-probe/write-probe-shell.ts';

export { boardControlShell } from './board-control/board-control-shell.ts';

// THE PR HOLD'S FILE ADAPTER. One file per PR under `.plot/state/pr-hold/`, local
// to the machine, written by the pr-hold and pr-hold-lift controllers only.
export { prHoldPersonAt, prHoldPersonDir, prHoldPersonFile } from './pr-hold-person/pr-hold-person-file.ts';

