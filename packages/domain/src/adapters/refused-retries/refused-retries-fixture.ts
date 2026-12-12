import { answered, failed, type PortResult } from '../../port-result.ts';
import type { RefusedRetryMarks } from '../../ports/refused-retries.ts';

/** An in-memory {@link RefusedRetryMarks}, with the marked branches exposed for assertions. */
export interface RefusedRetriesFixture extends RefusedRetryMarks {
  /** The branches marked so far, in first-mark order. */
  readonly branches: readonly string[];
}

/**
 * An in-memory retry-mark record for tests, starting with `initial`.
 *
 * @param initial - the branches marked before the test acts.
 * @param unreadable - where true, every read answers `failed`, as an unreadable file does.
 * @returns the record and the branches it holds.
 */
export const refusedRetriesFixture = (initial: readonly string[] = [], unreadable = false): RefusedRetriesFixture => {
  const branches: string[] = [...initial];
  return {
    branches,
    retries: async (branch): Promise<PortResult<number>> =>
      unreadable ? failed<number>() : answered(branches.includes(branch) ? 1 : 0),
    mark: async (branch): Promise<PortResult<void>> => {
      if (unreadable) return failed<void>();
      if (branch !== '' && !branches.includes(branch)) branches.push(branch);
      return answered(undefined);
    },
    clear: async (branch): Promise<PortResult<void>> => {
      const at = branches.indexOf(branch);
      if (at !== -1) branches.splice(at, 1);
      return answered(undefined);
    },
  };
};
