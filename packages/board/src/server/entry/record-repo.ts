// The repository a slice's records go to, for the booking entries
// `brief-book.ts` and `record-pr.ts`. No main block: both entries import it,
// as they import `ladder.ts`.
import { planningCloneGit } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import type { ShellContext } from '@plot-pm/domain/adapters/scripts';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import type { PlanStore } from '@plot-pm/domain';
import { recordHome, type RecordHome } from '@plot-pm/domain/rules/record-home';
import { repoOfRemote } from '@plot-pm/domain/rules/slice-foreign-repo';

import type { LadderContext } from './ladder.ts';

/** A planning clone that receives the records, as a booking entry needs it. */
export interface RecordSource {
  /** The planning repository as `owner/repo`, which every refusal names. */
  repo: string;
  /** The clone's default branch; a booking is cut from `origin/<mainBranch>`. */
  mainBranch: string;
  /** The clone's own `Plan directory`. */
  planDir: string;
  /** The code repository as `owner/repo`, or `null` where its origin is unread. */
  codeRepo: string | null;
}

/**
 * Reads where a slice's records go: fetches the declared planning clone, reads
 * its answer and asks `recordHome`.
 *
 * @param context - the code repository and the scripts.
 * @returns the record's repository; `own` where no `Plan source` is declared.
 */
export const readRecordHome = async (context: ShellContext): Promise<RecordHome> => {
  const reader = planningCloneGit(context);
  await reader.refresh();
  const answer = await reader.read();
  if (answer.kind !== 'source') return recordHome(answer);
  const { root, repo, mainBranch, planDir } = answer;
  return recordHome({ kind: 'source', root, repo, mainBranch, planDir });
};

/**
 * The code repository as `owner/repo`, from its origin URL.
 *
 * @param context - the code repository and the scripts.
 * @returns `owner/repo`, or `null` where the origin is unread or names none.
 */
export const codeRepoOf = async (context: ShellContext): Promise<string | null> => {
  const url = await refsGit(context).remoteUrl('origin');
  return url.ok ? repoOfRemote(url.value) : null;
};

/**
 * The ladder ports over the repository that receives the records: the code
 * repository for `own`, the planning clone for `source`. The scripts run with
 * the clone as their repository, so the push, its lock and `State branch` are
 * the clone's own.
 *
 * @param repoRoot - the code repository's toplevel.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @param home - the record's repository.
 * @returns the ports, and the source for a planning clone.
 */
export const recordLadder = async (
  repoRoot: string,
  scriptDir: string,
  home: Exclude<RecordHome, { kind: 'refused' }>,
): Promise<LadderContext & { planStoreAt: (root: string) => PlanStore; source?: RecordSource }> => {
  const own = { repoRoot, scriptDir };
  const root = home.kind === 'source' ? home.root : repoRoot;
  const context = { repoRoot: root, scriptDir };
  const ports = {
    repoRoot: root,
    scripts: scriptsShell(context),
    trees: treesGit(context),
    planStoreAt: (at: string) => planStoreShell({ repoRoot: at, scriptDir }),
  };
  if (home.kind === 'own') return ports;
  const { repo, mainBranch, planDir } = home;
  return { ...ports, source: { repo, mainBranch, planDir, codeRepo: await codeRepoOf(own) } };
};
