import type { Host } from '@plot-pm/domain/ports/host';
import type { ForeignPrIndexStore } from '@plot-pm/domain/ports/foreign-pr-index';
import type { CrossRepoReference } from '@plot-pm/domain/rules/cross-repo-reference';
import { foldForeignPrs, foreignPrKey } from '@plot-pm/domain/rules/foreign-pr-store';

/** The shortest time between two passes over the foreign PR store, in ms. */
export const FOREIGN_PR_STORE_REFRESH_MS = 600_000;

/** What one repository's foreign PR pass reads and writes. */
export interface ForeignPrWorld {
  /** The foreign PR store at `.plot/state/index/foreign-prs.json`. */
  foreignStore: ForeignPrIndexStore;
  /** The foreign PRs a live plan names, or null where the plans could not be read. */
  named: () => Promise<readonly CrossRepoReference[] | null>;
  /** Epoch ms the next pass is due; 0 runs the first pass at once. The pass moves it. */
  nextAt: number;
}

/**
 * Builds the foreign PR world for one repository, due at once.
 *
 * @param store - the foreign PR store.
 * @param named - reads the foreign PRs a live plan names.
 * @returns the world.
 */
export const foreignPrWorld = (
  store: ForeignPrIndexStore,
  named: () => Promise<readonly CrossRepoReference[] | null>,
): ForeignPrWorld => ({ foreignStore: store, named, nextAt: 0 });

/**
 * Writes the foreign PR store: the one writer of `foreign-prs.json`.
 *
 * Runs at most once per {@link FOREIGN_PR_STORE_REFRESH_MS}. Asks the host
 * `prState` in the named repository for each named PR the store does not
 * already hold, through `ask`, and folds the `MERGED` answers in with
 * `foldForeignPrs`. A PR the host answers otherwise, or not at all, adds no
 * row. Writes nothing where the store or the plans cannot be read, or where
 * the fold changes no row.
 *
 * @param world - the store, the named PRs and the due time.
 * @param host - this repository's host, which answers for other repositories.
 * @param backend - this repository's host backend word; `''` writes nothing.
 * @param ask - runs one host call under the caller's slot and count.
 * @param now - the clock in epoch ms.
 * @returns the number of host questions the pass asked.
 */
export const refreshForeignPrStore = async (
  world: ForeignPrWorld,
  host: Host,
  backend: string,
  ask: <T>(call: () => Promise<T>) => Promise<T>,
  now: number,
): Promise<number> => {
  if (now < world.nextAt || backend === '' || backend === 'none') return 0;
  world.nextAt = now + FOREIGN_PR_STORE_REFRESH_MS;
  const held = await world.foreignStore.read();
  if (!held.ok) return 0;
  const named = await world.named();
  if (named === null) return 0;
  const heldKeys = new Set((held.value?.rows ?? []).filter((row) => row.backend === backend).map(foreignPrKey));
  const merged: CrossRepoReference[] = [];
  let asked = 0;
  for (const reference of named) {
    if (heldKeys.has(foreignPrKey(reference))) continue;
    asked += 1;
    const answer = await ask(() => host.prState(reference.number, { repo: reference.repo }));
    if (answer.ok && answer.value !== null && answer.value.state === 'MERGED') merged.push(reference);
  }
  const next = foldForeignPrs(held.value, { backend, named, merged, at: new Date(now).toISOString() });
  const before = JSON.stringify(held.value?.rows ?? null);
  if (held.value !== null && JSON.stringify(next.rows) === before) return asked;
  if (held.value === null && next.rows.length === 0) return asked;
  await world.foreignStore.write(next);
  return asked;
};
