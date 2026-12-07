import type { EditHoldAmendReading, EditHoldAmendRecord, EditHoldPersonReading, EditHoldPersonRecord } from '../entities/edit-hold.js';
import type { PortResult } from '../port-result.js';

/**
 * Keeps each branch's edit-hold records: a person's last act and the record of
 * an amendment run, one file each, local to the machine that wrote them. The
 * edit-hold controllers write the person record; fleetd only reads.
 */
export interface EditHoldStore {
  /**
   * Reads a branch's person record.
   *
   * @param branch - the branch name.
   * @returns `absent` where there is no file; `unreadable` where the file exists and does not
   *   decode as a record of this version for `branch`; `failed` where the read itself broke.
   */
  readPerson(branch: string): Promise<PortResult<EditHoldPersonReading>>;

  /**
   * Reads a branch's amendment record, with the same answers as {@link readPerson}.
   *
   * @param branch - the branch name.
   */
  readAmend(branch: string): Promise<PortResult<EditHoldAmendReading>>;

  /**
   * Replaces the person record of `record.branch`, whole or not at all.
   *
   * @param record - the record to write.
   */
  writePerson(record: EditHoldPersonRecord): Promise<PortResult<void>>;

  /**
   * Replaces the amendment record of `record.branch`, whole or not at all.
   *
   * @param record - the record to write.
   */
  writeAmend(record: EditHoldAmendRecord): Promise<PortResult<void>>;

  /**
   * Removes a branch's amendment record. A missing file answers as removed.
   *
   * @param branch - the branch name.
   */
  removeAmend(branch: string): Promise<PortResult<void>>;
}
