import type { PortResult } from '../port-result.js';
import type { ScanListingIndex } from '../entities/scan-listing-index.js';

/**
 * Keeps fleetd's carried PR listing in one local file, so a process that does
 * not run the scan can read it before it asks the host.
 *
 * The file lives at `.plot/state/index/scan-listing.json` under the common git
 * dir. It is not the PR index: it holds the scan's own rows, watermark and
 * `.list-complete` licence. fleetd's `scanOnce` is its one writer.
 */
export interface ScanListingIndexStore {
  /**
   * Reads the file.
   *
   * @returns the file; `null` where it is missing, empty, unparseable or of
   *   another version; `failed` where it exists and cannot be read or no common
   *   git dir resolves.
   */
  read(): Promise<PortResult<ScanListingIndex | null>>;

  /**
   * Replaces the file by a temp file and a rename.
   *
   * @param index - the listing to write.
   * @returns nothing on success; `failed` where the write did not land. Never throws.
   */
  write(index: ScanListingIndex): Promise<PortResult<void>>;
}
