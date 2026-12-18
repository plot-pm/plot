import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Host } from '@plot-pm/domain/ports/host';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';

/**
 * Reads the PR index's rows for the host's backend, from the file and never
 * from the host.
 *
 * @param host - names the backend the rows are read for.
 * @param store - the PR index store.
 * @returns a reader that answers the rows, or none where no store is held or
 *   the backend or the file cannot be read.
 */
export const prIndexRowsOf = (host: Host, store: PrIndexStore) => async (): Promise<readonly PrIndexRow[]> => {
  const backend = await host.backend();
  if (!backend.ok) return [];
  const held = await store.read(backend.value);
  return held.ok && held.value !== null ? held.value.rows : [];
};
