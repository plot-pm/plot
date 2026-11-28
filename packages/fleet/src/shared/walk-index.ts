import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { ForeignPrIndexStore } from '@plot-pm/domain/ports/foreign-pr-index';
import type { Host } from '@plot-pm/domain/ports/host';
import type { PlanStore } from '@plot-pm/domain/ports/plan-store';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import type { CrossRepoReference } from '@plot-pm/domain/rules/cross-repo-reference';
import { foreignStoreMerged, namedForeignReferences } from '@plot-pm/domain/rules/foreign-pr-store';
import { repoOfRemote } from '@plot-pm/domain/rules/slice-foreign-repo';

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

/** What {@link namedForeignPrsOf} reads the plans through. */
export interface NamedForeignPrsPorts {
  /** Reads `## Plot Config`. */
  scripts: Pick<Scripts, 'config'>;
  /** Resolves the default branch and the origin URL. */
  refs: Pick<Refs, 'defaultBranch' | 'remoteUrl'>;
  /** Builds the plan store over a ref and the plan directory. */
  plans: (ref: string, planDir: string) => PlanStore;
}

/**
 * Reads the foreign PRs the live plans on `origin/<main>` name, as
 * `namedForeignReferences` collects them.
 *
 * `<main>` is the `Main branch` config key, else the default branch. An
 * unreadable origin URL reads as no repository of its own.
 *
 * @param ports - the config, refs and plan store.
 * @returns a reader that answers the references, or null where the plans
 *   cannot be listed or read.
 */
export const namedForeignPrsOf = (ports: NamedForeignPrsPorts) => async (): Promise<readonly CrossRepoReference[] | null> => {
  const configured = await ports.scripts.config('Main branch', '');
  let main = configured.ok ? configured.value.trim() : '';
  if (main === '') {
    const found = await ports.refs.defaultBranch();
    main = found.ok && found.value !== '' ? found.value : 'main';
  }
  const planDir = await ports.scripts.config('Plan directory', 'docs/plans/');
  const store = ports.plans(`origin/${main}`, planDir.ok && planDir.value.trim() !== '' ? planDir.value.trim() : 'docs/plans/');
  const files = await store.listPlans();
  if (!files.ok) return null;
  const records = await store.readPlans(files.value);
  if (!records.ok) return null;
  const origin = await ports.refs.remoteUrl('origin');
  return namedForeignReferences(records.value, origin.ok ? repoOfRemote(origin.value) : null);
};
