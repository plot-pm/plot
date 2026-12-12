import type { ReleaseFinishRecord } from '../entities/release-finish-record.ts';
import type { PortResult } from '../port-result.ts';

/**
 * Keeps the last finish record of each release version, and of each release PR
 * whose finish refused before it read a version — one file per key, local to
 * the machine that wrote it.
 *
 * The record says what one finish did. Nothing reads it to decide whether a
 * release owes plans; `releaseUnbooked` reads git for that.
 */
export interface ReleaseFinishRecordStore {
  /**
   * Reads the record of one key.
   *
   * @param key - the tag spelling `vN.N.N`, or `pr-<n>` for a release PR.
   * @returns `null` where there is no file, the key is neither, or the
   *   file is not one this Plot knows (another `v`, unparseable); `failed` where
   *   the read itself broke.
   */
  read(key: string): Promise<PortResult<ReleaseFinishRecord | null>>;

  /**
   * Replaces the record of the key `record.version`, whole or not at all.
   *
   * @param record - the record to write.
   * @returns `failed` where the key is neither `vN.N.N` nor `pr-<n>`, or the write broke.
   */
  write(record: ReleaseFinishRecord): Promise<PortResult<void>>;
}
