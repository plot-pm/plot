import type { PrHoldPersonRecord, PrHoldReading } from '../entities/pr-hold-person.ts';
import type { PortResult } from '../port-result.ts';

/**
 * Keeps a person's last act on each PR's hold: one file per PR, local to the
 * machine that wrote it. The hold and lift controllers write it.
 */
export interface PrHoldPersonStore {
  /**
   * Reads the record of one PR.
   *
   * @param pr - the PR's number.
   * @returns `absent` where there is no file; `unreadable` where the file exists and does not
   *   decode as a record of this version for `pr`; `failed` where the read itself broke.
   */
  read(pr: number): Promise<PortResult<PrHoldReading>>;

  /**
   * Replaces the record of `record.pr`, whole or not at all.
   *
   * @param record - the record to write.
   */
  write(record: PrHoldPersonRecord): Promise<PortResult<void>>;
}
