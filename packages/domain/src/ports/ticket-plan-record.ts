import type { TicketPlanRecord } from '../entities/ticket-plan-record.ts';
import type { PortResult } from '../port-result.ts';

/** Keeps one repository's ticket-plan start records, one per ticket. */
export interface TicketPlanRecordStore {
  /**
   * Reads one ticket's start record.
   *
   * @param ticket - the tracker's key: `12`, `#12` and `PROJ-123` are accepted.
   * @returns the record, `'none'` where no file exists, `'unreadable'` where
   *   the file is not a record this build recognises; `failed` on any other
   *   error, including a key that names no file.
   */
  read(ticket: string): Promise<PortResult<TicketPlanRecord | 'none' | 'unreadable'>>;

  /**
   * Replaces one ticket's start record.
   *
   * @param record - the whole record to keep; its `ticket` names the file.
   * @returns `failed` where the write did not complete; the old record then stands.
   */
  write(record: TicketPlanRecord): Promise<PortResult<void>>;
}
