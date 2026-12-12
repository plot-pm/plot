import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { answered, failed, type PortResult } from '../../port-result.ts';
import {
  decodeTicketPlanRecord,
  encodeTicketPlanRecord,
  type TicketPlanRecord,
} from '../../entities/ticket-plan-record.ts';
import type { TicketPlanRecordStore } from '../../ports/ticket-plan-record.ts';

/** The subdirectory under `.plot/state/` holding one file per ticket, a sibling of `tickets/`. */
const SUBDIR = 'ticket-plans';

/** A key that is safe as one file name: no separator, no leading dot. */
const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * The file stem of a ticket key: a leading `#` is dropped, so `#12` and `12` name one file.
 *
 * @param ticket - the tracker's key.
 * @returns the stem, or `null` where the key is not safe as a file name.
 */
export const ticketPlanRecordStem = (ticket: string): string | null => {
  const stem = ticket.trim().replace(/^#/, '');
  return SAFE_KEY.test(stem) ? stem : null;
};

/**
 * Where one ticket's start record lives under a repository root.
 *
 * @param repoRoot - the repository root.
 * @param ticket - the tracker's key.
 * @returns the path, or `null` where the key is not safe as a file name.
 */
export const ticketPlanRecordPath = (repoRoot: string, ticket: string): string | null => {
  const stem = ticketPlanRecordStem(ticket);
  return stem === null ? null : join(repoRoot, '.plot', 'state', SUBDIR, `${stem}.json`);
};

let writeSeq = 0;

const isMissing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'ENOENT';

/**
 * Keeps one repository's ticket-plan start records, one JSON file per ticket
 * under `.plot/state/ticket-plans/`. Machine-local, like the rest of `.plot/state/`.
 *
 * @param repoRoot - the repository the records belong to.
 * @returns a `TicketPlanRecordStore` backed by one file per ticket.
 */
export const ticketPlanRecordFile = (repoRoot: string): TicketPlanRecordStore => ({
  read: async (ticket: string): Promise<PortResult<TicketPlanRecord | 'none' | 'unreadable'>> => {
    const path = ticketPlanRecordPath(repoRoot, ticket);
    if (path === null) return failed<TicketPlanRecord | 'none' | 'unreadable'>();
    try {
      return answered(decodeTicketPlanRecord(await readFile(path, 'utf8')));
    } catch (error) {
      if (isMissing(error)) return answered('none');
      return failed<TicketPlanRecord | 'none' | 'unreadable'>();
    }
  },

  // ONE RENAME PER WRITE, so a reader sees the old record or the new one, never a torn file.
  write: async (record: TicketPlanRecord): Promise<PortResult<void>> => {
    const path = ticketPlanRecordPath(repoRoot, record.ticket);
    if (path === null) return failed<void>();
    // ONE TEMP FILE PER WRITE: two writes in flight at once must not share one.
    const temp = `${path}.${process.pid}.${++writeSeq}.tmp`;
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(temp, encodeTicketPlanRecord(record), { encoding: 'utf8' });
      await rename(temp, path);
      return answered(undefined);
    } catch {
      return failed<void>();
    }
  },
});
