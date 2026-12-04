import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { ForeignPrIndexStore } from '@plot-pm/domain/ports/foreign-pr-index';
import type { Host } from '@plot-pm/domain/ports/host';
import type { PlanRecord, PlanStore } from '@plot-pm/domain/ports/plan-store';
import type { PlanningCloneReader } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import type { CrossRepoReference } from '@plot-pm/domain/rules/cross-repo-reference';
import { foreignStoreMerged, namedForeignReferences } from '@plot-pm/domain/rules/foreign-pr-store';
import { recordedPrNumbers } from '@plot-pm/domain/rules/recorded-slice-prs';
import { repoOfRemote } from '@plot-pm/domain/rules/slice-foreign-repo';
import { foreignStoreReadTimes, type StoreReadTimes } from '@plot-pm/domain/rules/stale-reading';

/**
 * Reads the PR index's rows for the host's backend, from the file and never
 * from the host.
 *
 * @param host - names the backend the store is keyed by.
 * @param store - the PR index.
 * @returns a reader that answers the rows, or `[]` where no store is held or
 *   the backend or the file cannot be read.
 */
export const prIndexRowsOf = (host: Host, store: PrIndexStore) => async (): Promise<readonly PrIndexRow[]> => {
  const backend = await host.backend();
  if (!backend.ok) return [];
  const held = await store.read(backend.value);
  return held.ok && held.value !== null ? held.value.rows : [];
};

/**
 * Reads the foreign PRs the foreign PR store holds as merged for the host's
 * backend, from the file and never from the host.
 *
 * @param host - names the backend the rows are read for.
 * @param store - the foreign PR store.
 * @returns a reader that answers the keys, or the empty set where no store is
 *   held or the backend or the file cannot be read.
 */
export const foreignMergedOf = (host: Host, store: ForeignPrIndexStore) => async (): Promise<ReadonlySet<string>> => {
  const backend = await host.backend();
  if (!backend.ok) return new Set();
  const held = await store.read();
  return held.ok ? foreignStoreMerged(held.value, backend.value) : new Set();
};

/**
 * Reads when the PR index and the foreign PR store last read their answers,
 * from the files and never from the host.
 *
 * @param host - names the backend both stores are keyed by.
 * @param prStore - the PR index.
 * @param foreignStore - the foreign PR store.
 * @returns a reader that answers the index's `at` and each foreign row's `at`;
 *   a store that cannot be read, or a backend that cannot be named, adds nothing.
 */
export const storeReadTimesOf = (host: Host, prStore: PrIndexStore, foreignStore: ForeignPrIndexStore) =>
  async (): Promise<StoreReadTimes> => {
    const backend = await host.backend();
    if (!backend.ok) return {};
    const index = await prStore.read(backend.value);
    const foreign = await foreignStore.read();
    return {
      ...(index.ok && index.value !== null ? { index: index.value.at } : {}),
      ...(foreign.ok ? { foreign: foreignStoreReadTimes(foreign.value, backend.value) } : {}),
    };
  };

/** What {@link namedForeignPrsOf} reads the plans through. */
export interface NamedForeignPrsPorts {
  /** Reads `## Plot Config`. */
  scripts: Pick<Scripts, 'config'>;
  /** Resolves the default branch, the `origin/<main>` tip and the origin URL. */
  refs: Pick<Refs, 'defaultBranch' | 'resolve' | 'remoteUrl'>;
  /** Builds the plan store over a ref and the plan directory. */
  plans: (ref: string, planDir: string) => PlanStore;
  /**
   * The declared `Plan source`. Where it answers a planning clone, the
   * references are read from the clone's plans; where it answers `unknown`,
   * the reader answers null.
   */
  planningClone?: PlanningCloneReader;
}

/** One reading of the plans on `origin/<main>`: this repository and, for a planning clone, the planning repository. */
type PlanRule<T> = (records: readonly PlanRecord[], thisRepo: string | null, homeRepo?: string) => T;

/**
 * Reads the plans on `origin/<main>` and answers `rule` over them.
 *
 * `<main>` is the `Main branch` config key, else the default branch. An
 * unreadable origin URL reads as no repository of its own. The reader holds
 * its last answer with the `origin/<main>` tip and plan directory it was read
 * at, and answers it again with no plan read while both are unchanged; a tip
 * that cannot be resolved reads the plans.
 *
 * @param ports - the config, refs and plan store.
 * @param rule - the domain rule the plans are read for.
 * @returns a reader that answers the rule, or null where the plans cannot be
 *   listed or read.
 */
const planRuleOf = <T>(ports: NamedForeignPrsPorts, rule: PlanRule<T>) => {
  let held: { key: string; value: T } | null = null;
  return async (): Promise<T | null> => {
    const source = ports.planningClone === undefined ? ({ kind: 'own' } as const) : await ports.planningClone.read();
    if (source.kind === 'unknown') return null;
    if (source.kind === 'source') {
      const tip = await source.refs.resolve(`origin/${source.mainBranch}`);
      const key = tip.ok && tip.value !== '' ? `${source.root}\0${tip.value}\0${source.planDir}` : null;
      if (key !== null && held !== null && held.key === key) return held.value;
      const store = source.plans(`origin/${source.mainBranch}`);
      const files = await store.listPlans();
      if (!files.ok) return null;
      const records = await store.readPlans(files.value);
      if (!records.ok) return null;
      const origin = await ports.refs.remoteUrl('origin');
      const value = rule(records.value, origin.ok ? repoOfRemote(origin.value) : null, source.repo);
      held = key === null ? null : { key, value };
      return value;
    }
    const configured = await ports.scripts.config('Main branch', '');
    let main = configured.ok ? configured.value.trim() : '';
    if (main === '') {
      const found = await ports.refs.defaultBranch();
      main = found.ok && found.value !== '' ? found.value : 'main';
    }
    const configuredDir = await ports.scripts.config('Plan directory', 'docs/plans/');
    const planDir = configuredDir.ok && configuredDir.value.trim() !== '' ? configuredDir.value.trim() : 'docs/plans/';
    const tip = await ports.refs.resolve(`origin/${main}`);
    const key = tip.ok && tip.value !== '' ? `${tip.value}\0${planDir}` : null;
    if (key !== null && held !== null && held.key === key) return held.value;
    const store = ports.plans(`origin/${main}`, planDir);
    const files = await store.listPlans();
    if (!files.ok) return null;
    const records = await store.readPlans(files.value);
    if (!records.ok) return null;
    const origin = await ports.refs.remoteUrl('origin');
    const value = rule(records.value, origin.ok ? repoOfRemote(origin.value) : null);
    held = key === null ? null : { key, value };
    return value;
  };
};

/**
 * Reads the foreign PRs the live plans on `origin/<main>` name, as
 * `namedForeignReferences` collects them, through {@link planRuleOf}.
 *
 * @param ports - the config, refs and plan store.
 * @returns a reader that answers the references, or null where the plans
 *   cannot be listed or read.
 */
export const namedForeignPrsOf = (ports: NamedForeignPrsPorts): (() => Promise<readonly CrossRepoReference[] | null>) =>
  planRuleOf(ports, namedForeignReferences);

/**
 * Reads this repository's PR numbers the slice lines of live plans on
 * `origin/<main>` record, as `recordedPrNumbers` collects them, through
 * {@link planRuleOf}. It reads the local `origin/<main>` ref and fetches nothing.
 *
 * @param ports - the config, refs and plan store.
 * @returns a reader that answers the numbers, highest first, or null where the
 *   plans cannot be listed or read.
 */
export const recordedPrNumbersOf = (ports: NamedForeignPrsPorts): (() => Promise<readonly number[] | null>) =>
  planRuleOf(ports, recordedPrNumbers);
