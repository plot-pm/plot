import { homedir } from 'node:os';
import { resolve } from 'node:path';

import type { Refs } from '../../ports/refs.js';
import type { PlanStore } from '../../ports/plan-store.js';
import type { Trees } from '../../ports/trees.js';
import { planIsFinished } from '../../rules/plan-names-branch.js';
import {
  planningCloneSentence,
  planningCloneVerdict,
  type PlanningCloneFacts,
  type PlanningCloneRefusal,
} from '../../rules/planning-clone.js';
import { repoOfRemote } from '../../rules/slice-foreign-repo.js';
import { refsGit } from '../refs/refs-git.js';
import { scriptsShell } from '../scripts/scripts-shell.js';
import type { ShellContext } from '../scripts.js';
import { treesGit } from '../trees/trees-git.js';
import { planStoreRef } from './plan-store-ref.js';

/** A declared planning clone that reads: where its plans are and how to read them. */
export interface PlanningClone {
  kind: 'source';
  /** The clone's absolute path. */
  root: string;
  /** The planning repository as `owner/repo`, from the clone's origin URL. */
  repo: string;
  /** The clone's default branch; plans are read at `origin/<mainBranch>`. */
  mainBranch: string;
  /** The clone's own `Plan directory`. */
  planDir: string;
  /** The clone's own `Active index`. */
  activeDir: string;
  /** The clone's own `Delivered index`. */
  deliveredDir: string;
  /** The clone's own `Branch prefixes`, without a trailing slash. */
  prefixes: readonly string[];
  /** The clone's own `State branch`; `''` where it declares none. */
  stateBranch: string;
  /** The ref reader over the clone. */
  refs: Refs;
  /** The scripts and the clone, for a plan store over it. */
  context: ShellContext;
  /** The plan store over the clone at `ref`, reading the clone's `Plan directory`. */
  plans: (ref: string) => PlanStore;
}

/** Where a fleet reads its plans. */
export type PlanningCloneAnswer =
  | { kind: 'own' }
  | PlanningClone
  | { kind: 'unknown'; reason: PlanningCloneRefusal; sentence: string };

/** Reads the declared planning clone, and fetches it. */
export interface PlanningCloneReader {
  /**
   * Fetches the clone's default branch where `Plan source` is declared, and
   * records the outcome for every later {@link PlanningCloneReader.read}. A key that is absent
   * fetches nothing.
   */
  refresh(): Promise<void>;
  /**
   * Where plans are read. `offline` reads the clone's refs as they are and
   * needs no fetch in this process; otherwise a clone this reader has not
   * fetched, or whose last fetch failed, answers `unknown`.
   */
  read(options?: { offline?: boolean }): Promise<PlanningCloneAnswer>;
}

/** Splits `Branch prefixes` the way the scan does. */
const prefixesOf = (value: string): readonly string[] =>
  value.split(',').map((p) => p.trim().replace(/\/$/, '')).filter((p) => p !== '');

/** The configured path, absolute: `~/` from the home directory, a relative path from this repository. */
const rootOf = (configured: string, repoRoot: string): string =>
  configured.startsWith('~/') ? resolve(homedir(), configured.slice(2)) : resolve(repoRoot, configured);

/**
 * How many unfinished plans this repository holds at `origin/<default>`.
 *
 * @returns the count, or `null` where the default branch or its plans do not read.
 */
const ownUnfinishedOf = async (refs: Refs, store: (ref: string) => PlanStore): Promise<number | null> => {
  const base = await refs.defaultBranch();
  if (!base.ok || base.value === '') return null;
  const plans = store(`origin/${base.value}`);
  const files = await plans.listPlans();
  if (!files.ok) return null;
  const records = await plans.readPlans(files.value);
  if (!records.ok) return null;
  return records.value.filter((record) => !planIsFinished(record.phase)).length;
};

/**
 * The planning clone a code repository's `Plan source` declares, over git.
 *
 * Reads the key from this repository's `## Plot Config`. Where it is absent,
 * every read answers `own` and nothing else is asked. Where it names a path,
 * the clone is read through a `Refs` of its own and its own `## Plot Config`
 * (`Plan directory`, the indexes, `Branch prefixes`, `State branch`), and
 * plans are read at `origin/<default>` of the clone, never from its working
 * tree. `planningCloneVerdict` decides; this function only reads the facts.
 *
 * The fetch outcome and the key it read are held in this reader, so one
 * reader per process ties every plan read to the fetch the scan beat made: no
 * read fetches, and a non-offline read after a fetch reads no config.
 *
 * @param context - this repository and the scripts.
 * @param trees - what fetches the clone; `git fetch` by default.
 * @returns the reader.
 */
export const planningCloneGit = (
  context: ShellContext,
  trees: Pick<Trees, 'fetch'> = treesGit(context),
): PlanningCloneReader => {
  const scripts = scriptsShell(context);
  const ownRefs = refsGit(context);
  let fetched: 'ok' | 'failed' | 'none' = 'none';
  let generation = 0;
  // The key as the last fetch read it: one config read per beat, not per plan read.
  let key: string | null = null;
  let memo: { generation: number; answer: PlanningCloneAnswer } | null = null;

  const configured = async (): Promise<string> => {
    const answer = await scripts.config('Plan source', '');
    return answer.ok ? answer.value.trim() : '';
  };

  const cloneOf = (root: string) => {
    const cloneContext = { repoRoot: root, scriptDir: context.scriptDir };
    const cloneScripts = scriptsShell(cloneContext);
    const env = { PLOT_REPO_ROOT: root };
    const cfg = async (key: string, fallback: string): Promise<string> => {
      const answer = await cloneScripts.config(key, fallback, { env });
      return answer.ok && answer.value.trim() !== '' ? answer.value.trim() : fallback;
    };
    return { cloneContext, refs: refsGit(cloneContext), cfg };
  };

  const defaultOf = async (clone: ReturnType<typeof cloneOf>): Promise<string> => {
    const declared = await clone.cfg('Main branch', '');
    if (declared !== '') return declared;
    const found = await clone.refs.defaultBranch();
    return found.ok ? found.value : '';
  };

  const sourceOf = async (
    verdict: { kind: 'source'; root: string; repo: string; mainBranch: string },
    clone: ReturnType<typeof cloneOf>,
  ): Promise<PlanningClone> => {
    const planDir = await clone.cfg('Plan directory', 'docs/plans/');
    return {
      ...verdict,
      planDir,
      activeDir: await clone.cfg('Active index', 'docs/plans/active/'),
      deliveredDir: await clone.cfg('Delivered index', 'docs/plans/delivered/'),
      prefixes: prefixesOf(await clone.cfg('Branch prefixes', 'idea/, feature/, bug/, docs/, infra/')),
      stateBranch: await clone.cfg('State branch', ''),
      refs: clone.refs,
      context: clone.cloneContext,
      plans: (ref) => planStoreRef(clone.refs, clone.cloneContext, ref, planDir),
    };
  };

  const compute = async (path: string, fetchState: PlanningCloneFacts['fetched']): Promise<PlanningCloneAnswer> => {
    const root = rootOf(path, context.repoRoot);
    const clone = cloneOf(root);
    const readable = (await clone.refs.showPrefix()).ok;
    const cloneUrl = readable ? await clone.refs.remoteUrl('origin') : null;
    const ownUrl = await ownRefs.remoteUrl('origin');
    const mainBranch = readable ? await defaultOf(clone) : '';
    const resolved = mainBranch === '' ? null : await clone.refs.resolve(`origin/${mainBranch}^{commit}`);
    const ownPlanDir = await scripts.config('Plan directory', 'docs/plans/');
    const verdict = planningCloneVerdict({
      configured: root,
      thisRepo: ownUrl.ok ? repoOfRemote(ownUrl.value) : null,
      cloneReadable: readable,
      cloneRepo: cloneUrl !== null && cloneUrl.ok ? repoOfRemote(cloneUrl.value) : null,
      cloneDefault: resolved !== null && resolved.ok && resolved.value !== '' ? mainBranch : '',
      fetched: fetchState,
      ownUnfinished: await ownUnfinishedOf(ownRefs, (ref) =>
        planStoreRef(ownRefs, context, ref, ownPlanDir.ok ? ownPlanDir.value.trim() || 'docs/plans/' : 'docs/plans/')),
    });
    if (verdict.kind === 'own') return verdict;
    if (verdict.kind === 'unknown') return { ...verdict, sentence: planningCloneSentence(verdict.reason, root) };
    return sourceOf(verdict, clone);
  };

  return {
    refresh: async () => {
      const path = await configured();
      key = path;
      generation += 1;
      if (path === '') return;
      const clone = cloneOf(rootOf(path, context.repoRoot));
      const main = (await clone.refs.showPrefix()).ok ? await defaultOf(clone) : '';
      const run = main === '' ? null : await trees.fetch(clone.cloneContext.repoRoot, main);
      fetched = run !== null && run.ok ? 'ok' : 'failed';
      generation += 1;
    },
    read: async (options = {}) => {
      const path = options.offline === true || key === null ? await configured() : key;
      if (path === '') return { kind: 'own' };
      if (options.offline === true) return compute(path, 'skipped');
      if (memo !== null && memo.generation === generation) return memo.answer;
      const answer = await compute(path, fetched);
      memo = { generation, answer };
      return answer;
    },
  };
};
