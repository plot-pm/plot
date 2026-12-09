import type { ShapeRoundRecord } from '../entities/shape-round-record.js';
import type { PortResult } from '../port-result.js';

/** Keeps one repository's shape-round records, one per plan. */
export interface ShapeRoundRecordStore {
  /**
   * Reads one plan's shape-round record.
   *
   * @param plan - the plan file's basename without `.md`.
   * @returns the record, `'none'` where no file exists, `'unreadable'` where
   *   the file is not a record this build recognises; `failed` on any other
   *   error, including a basename that names no file.
   */
  read(plan: string): Promise<PortResult<ShapeRoundRecord | 'none' | 'unreadable'>>;

  /**
   * Replaces one plan's shape-round record.
   *
   * @param record - the whole record to keep; its `plan` names the file.
   * @returns `failed` where the write did not complete; the old record then stands.
   */
  write(record: ShapeRoundRecord): Promise<PortResult<void>>;
}
