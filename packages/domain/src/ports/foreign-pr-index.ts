import type { PortResult } from '../port-result.js';
import type { ForeignPrIndex } from '../entities/foreign-pr-index.js';

/**
 * Keeps the `MERGED` answers of PRs in other repositories, across processes.
 *
 * One local file under the common git dir's `.plot/state/index/`, beside the
 * PR index. The port reads and writes; `foreign-pr-refresh.ts` in the fleet
 * package is its one writer.
 */
export interface ForeignPrIndexStore {
  /**
   * Where this checkout's foreign PR store lives.
   *
   * @returns an absolute path; `failed` where no common git dir can be resolved.
   */
  location(): Promise<PortResult<string>>;

  /**
   * Reads the store.
   *
   * @returns the store; `null` where the file is missing, empty, unparseable or
   *   of another version; `failed` where it exists and cannot be read.
   */
  read(): Promise<PortResult<ForeignPrIndex | null>>;

  /**
   * Replaces the store, written whole through a sibling temp file and a rename.
   *
   * @param index - the store to write.
   * @returns nothing on success; `failed` where the write did not land.
   */
  write(index: ForeignPrIndex): Promise<PortResult<void>>;
}
