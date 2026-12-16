import { isAbsolute, join, resolve } from 'node:path';

import { defaultBranchFile, hostShell, planStoreShell, prIndexFile, refsGit, refsRemoteGit, repairRecordFile, scriptsShell, trackerForIssues, treesGit } from '@plot-pm/domain/adapters';
import { revertGit } from '@plot-pm/domain/adapters/revert/revert-git';
import { ticketRecordFile } from '@plot-pm/domain/adapters/ticket-record/ticket-record-file';
import { detachedNode } from '@plot-pm/domain/adapters/detached/detached-node';
import { readReviewStarts, startReview } from '@plot-pm/domain/adapters/review-start/review-start-node';
import type { StateHome } from '@plot-pm/domain';
import type { BuildPort } from '@plot-pm/domain/ports/build';
import type { Tracker } from '@plot-pm/domain/ports/tracker';
import { candidateRunsOf } from '@plot-pm/domain/rules/default-branch';
import { planForBranch, plansMentioning } from '@plot-pm/domain/rules/plan-for-branch';
import { trustedReview } from '@plot-pm/domain/rules/pr-index';
import { prNumberOf, type RedMainCandidate } from '@plot-pm/domain/rules/repair';
import { DEFAULT_RELEASE_DIR, syncPathSet, syncPathVerdict } from '@plot-pm/domain/rules/state-sync';

import { REVIEW_BOUND_MS, REVIEW_RUN_LIMIT } from './auto-review.ts';
import { pidAlive } from './fleet-run.ts';
import type { RevertWorld } from './revert-start.ts';

/** What the production world needs beyond the repository's own adapters. */
export interface RevertWorldOptions {
  repoRoot: string;
  scriptsDir: string;
  /** The main checkout's state home, where the repair record and the default-branch reading live. */
  stateHome: StateHome;
  /** The CI connector fleetd already built. */
  build: BuildPort;
  /** Runs one host call inside a host slot where the CI system is GitHub Actions. */
  slot: RevertWorld['slot'];
  /** Releases a claim through the release controller. */
  release: RevertWorld['release'];
  /** Sends one message to a person; resolves whether or not it was delivered. */
  notify: RevertWorld['notify'];
  /** The configured `Worktree root`, `''` for the default. */
  worktreeRoot: string;
  checksWaitMs: number;
  mainRepairBoundMs: number;
  checks: readonly string[];
  /** Whether the CI system reads `<workflow>/<job>` names; true for GitHub Actions. */
  jobForm: boolean;
}

/**
 * Builds the world {@link repairRevertTick} acts through, from the repository's
 * own adapters.
 *
 * The claim is `refsRemoteGit(...).claimBranch` against the default branch's
 * remote tip; the desk is `<Worktree root>/desk-<branch with / as ->`, cut
 * from `origin/<branch>` after the claim. A candidate's `touchesState` is true
 * where the commit changes any file under the `Plan directory` or the
 * `Sprint directory`. A candidate's `runs` come from `candidateRunsOf` over
 * every run of the commit, or read `none` where the host lists no run, and its `plotDataOnly` is true where it changes at
 * least one file and every file lies in `syncPathSet` of the `Plan directory`,
 * `Active index`, `Delivered index`, `Sprint directory` and the release
 * directory. The reverted PR's branch is read from the host's 100
 * newest merged PRs, and its plan is the first file under the `Plan directory`
 * whose slices name the branch (`planForBranch`). A candidate is null where its PR, its runs, its files,
 * the default branch's name or either directory could not be read.
 *
 * @param options - the paths, the connector and the bounds.
 * @returns the world.
 */
export const revertWorldOf = (options: RevertWorldOptions): RevertWorld => {
  const context = { repoRoot: options.repoRoot, scriptDir: options.scriptsDir };
  const refs = refsGit(context);
  const remote = refsRemoteGit(context);
  const trees = treesGit(context);
  const host = hostShell(context);
  const scripts = scriptsShell(context);
  const root = options.worktreeRoot === '' ? '.worktrees' : options.worktreeRoot;
  const deskPath = (branch: string): string =>
    join(isAbsolute(root) ? root : resolve(options.repoRoot, root), `desk-${branch.replace(/\//g, '-')}`);

  const stateDirs = async (): Promise<{ state: string[]; plotData: readonly string[] } | null> => {
    const asked = await Promise.all([
      scripts.config('Plan directory', 'docs/plans/'),
      scripts.config('Sprint directory', 'docs/sprints/'),
      scripts.config('Active index', 'docs/plans/active/'),
      scripts.config('Delivered index', 'docs/plans/delivered/'),
    ]);
    const values = asked.map((answer) => (answer.ok ? answer.value.trim() : null));
    const [planDir, sprintDir, activeIndex, deliveredIndex] = values;
    if (planDir === null || sprintDir === null || activeIndex === null || deliveredIndex === null) return null;
    return {
      state: [planDir, sprintDir].flatMap((dir) => (dir !== '' ? [dir.replace(/\/?$/, '/')] : [])),
      plotData: syncPathSet({ planDir, activeIndex, deliveredIndex, sprintDir, releaseDir: DEFAULT_RELEASE_DIR }),
    };
  };

  const planOf = async (branch: string): Promise<string | undefined> => {
    const dir = await scripts.config('Plan directory', 'docs/plans/');
    if (!dir.ok) return undefined;
    const planDir = dir.value.trim() === '' ? 'docs/plans/' : dir.value.trim();
    const store = planStoreShell(context);
    const listed = await store.listDir(planDir);
    if (!listed.ok) return undefined;
    const texts = [];
    for (const name of listed.value.filter((entry) => entry.endsWith('.md'))) {
      const file = join(planDir, name);
      const read = await store.readText(file);
      if (read.ok && read.value !== null) texts.push({ file, text: read.value });
    }
    const parsed = await store.readPlans(plansMentioning(texts, branch));
    if (!parsed.ok) return undefined;
    return planForBranch(parsed.value, branch)?.file ?? '';
  };

  const tracker = async (): Promise<Tracker> => {
    const [declared, backend] = await Promise.all([scripts.config('Tracker', ''), host.backend()]);
    return trackerForIssues(declared.ok ? declared.value.trim() : '', backend.ok ? backend.value : '', context);
  };

  return {
    reading: async () => {
      const read = await defaultBranchFile(options.stateHome).read();
      return read.ok ? read.value : null;
    },
    repair: repairRecordFile(options.stateHome),
    refs,
    build: options.build,
    host,
    revert: revertGit(context),
    revertedFacts: async (pr) => {
      const listed = await options.slot(() => host.prList('merged', 100));
      const branch = listed.ok ? listed.value.find((row) => row.number === pr)?.head || undefined : undefined;
      return { branch, plan: branch === undefined ? undefined : await planOf(branch) };
    },
    candidate: async (commit): Promise<RedMainCandidate | null> => {
      const number = prNumberOf(commit.subject);
      const pr = number === null ? null : await options.slot(() => host.prState(number));
      if (pr !== null && !pr.ok) return null;
      const found = pr === null ? null : pr.value;
      const defaultBranch = await refs.defaultBranch();
      if (!defaultBranch.ok) return null;
      const runs = await options.slot(() => options.build.runsForSha(defaultBranch.value, commit.sha, options.checks));
      const files = await refs.commitFiles(commit.sha);
      const dirs = await stateDirs();
      if (!runs.ok || !files.ok || dirs === null) return null;
      return {
        ...commit,
        prMerged: found !== null && found.state === 'MERGED',
        hostMergeCommit: found !== null && found.state === 'MERGED' ? found.mergeCommit : '',
        runs: runs.value.length === 0 ? 'none' : candidateRunsOf(runs.value, options.checks, options.jobForm),
        touchesState: files.value.some((file) => dirs.state.some((dir) => file.startsWith(dir))),
        plotDataOnly: files.value.length > 0 && syncPathVerdict(files.value, dirs.plotData).ok,
      };
    },
    baseSha: async () => {
      const base = await refs.defaultBranch();
      if (!base.ok) return null;
      const tip = await remote.remoteSha(base.value);
      return tip.ok && tip.value !== 'unknown' ? tip.value.sha : null;
    },
    claim: async (branch, baseSha) => {
      const claimed = await remote.claimBranch(branch, baseSha);
      return claimed.ok ? claimed.value : 'failed';
    },
    deskOf: async (branch) => {
      const listed = await trees.list();
      if (!listed.ok) return null;
      return listed.value.find((tree) => tree.branch === branch)?.path ?? null;
    },
    makeDesk: async (branch) => {
      const fetched = await trees.fetch(options.repoRoot, branch);
      if (!fetched.ok) return null;
      const desk = deskPath(branch);
      const added = await trees.addBranch(desk, branch, `origin/${branch}`);
      return added.ok ? desk : null;
    },
    release: options.release,
    push: async (desk, branch) => (await trees.push(desk, branch)).ok,
    reviewFailed: async (pr) => {
      const backend = await host.backend();
      if (!backend.ok) return false;
      const store = await prIndexFile({ cwd: options.repoRoot }).read(backend.value);
      if (!store.ok || store.value === null) return false;
      return store.value.rows.some((row) => row.number === pr && row.state === 'OPEN' && trustedReview(row) === 'failure');
    },
    reviewStarted: async (pr, head) =>
      readReviewStarts(options.repoRoot)?.some((start) => start.pr === pr && start.head === head) ?? false,
    startReview: async (pr, head) =>
      startReview(pr, head, {
        repoRoot: options.repoRoot,
        script: join(options.scriptsDir, 'board', 'plot-review.mjs'),
        cwd: options.repoRoot,
        logFile: join(options.repoRoot, '.plot', 'state', 'revert-review.log'),
        detached: detachedNode(),
        pidAlive: (pid) => pidAlive(pid),
        limit: REVIEW_RUN_LIMIT,
        boundMs: REVIEW_BOUND_MS,
        mode: 'review',
        now: Date.now(),
      }).started,
    tickets: ticketRecordFile(options.repoRoot),
    tracker: {
      issueOpen: async (input) => (await tracker()).issueOpen(input),
      issueComment: async (id, body) => (await tracker()).issueComment(id, body),
    },
    notify: options.notify,
    slot: options.slot,
    now: Date.now,
    checksWaitMs: options.checksWaitMs,
    mainRepairBoundMs: options.mainRepairBoundMs,
    checks: options.checks,
  };
};
