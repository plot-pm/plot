import type { EditHoldAmendReading, EditHoldAmendRecord, EditHoldPersonReading } from '../entities/edit-hold.js';
import type { PrIndexRow } from '../entities/pr-index.js';
import { lstartMs, pidIsCurrent } from './pid-current.js';

/**
 * What the amendment run's recorded pid reads as: `alive` with its recorded
 * start time, `dead` (gone, or a recycled pid with another start time), or
 * `unread` where no answer was read.
 */
export type EditHoldPid = 'alive' | 'dead' | 'unread';

/** The readings beside a branch's amendment record that decide whether it holds. */
export interface EditHoldAmendReadings {
  /** The amendment record's reading. */
  readonly reading: EditHoldAmendReading;
  /** The recorded pid's liveness; not read where the record names no pid. */
  readonly pid: EditHoldPid;
  /**
   * The `headSha` of the OPEN index row of the record's PR; `null` where no such
   * row, or no head on it, was read.
   */
  readonly rowHead: string | null;
}

/** The word a reader holds an edit-held branch with. */
export const EDIT_HELD = 'edit-held';

/** Why an edit hold holds nothing. */
export type EditHoldNone = 'no-record' | 'lifted' | 'amend-ended';

/**
 * Whether an edit hold holds one branch.
 *
 * `person-hold` carries the person record's `at`, `by` and reason. `amending`
 * carries the amendment record's `at` and `by` and its PR. `edit-hold-unreadable`
 * names a record file that exists and does not read.
 */
export type EditHold =
  | { readonly holds: true; readonly word: 'person-hold'; readonly branch: string; readonly since: string; readonly by: string; readonly reason: string }
  | { readonly holds: true; readonly word: 'amending'; readonly branch: string; readonly since: string; readonly by: string; readonly pr: number }
  | { readonly holds: true; readonly word: 'edit-hold-unreadable'; readonly branch: string }
  | { readonly holds: false; readonly reason: EditHoldNone };

const amendHolds = (record: EditHoldAmendRecord, amend: EditHoldAmendReadings): boolean => {
  if (record.pid === undefined) return true;
  if (amend.pid !== 'dead') return true;
  return amend.rowHead === null || amend.rowHead === record.head;
};

/**
 * Whether an edit hold holds the branch `branch`.
 *
 * Reads values only: no clock, no process and no host. A person record that
 * reads `hold` holds until a person's lift replaces it; it has no expiry. An
 * amendment record holds while its pid is alive with its recorded start time,
 * or while the PR's OPEN index row names the record's `head`. A record with no
 * pid yet, an unread pid and an unread row each hold. A dead pid with a row
 * whose head moved holds nothing. A file that exists and does not read holds
 * as `edit-hold-unreadable`, because the actions the hold stops start writers.
 * The person record is asked first.
 *
 * @param branch - the branch the records name.
 * @param person - the person record's reading.
 * @param amend - the amendment record's reading, with its pid and the row's head.
 * @returns the hold, or the reason it holds nothing.
 */
export const editHold = (branch: string, person: EditHoldPersonReading, amend: EditHoldAmendReadings): EditHold => {
  if (person.kind === 'unreadable' || amend.reading.kind === 'unreadable') return { holds: true, word: 'edit-hold-unreadable', branch };
  if (person.kind === 'record' && person.record.act === 'hold') {
    const { at, by, reason } = person.record;
    return { holds: true, word: 'person-hold', branch, since: at, by, reason };
  }
  if (amend.reading.kind === 'record') {
    const { record } = amend.reading;
    if (amendHolds(record, amend)) return { holds: true, word: 'amending', branch, since: record.at, by: record.by, pr: record.pr };
    return { holds: false, reason: 'amend-ended' };
  }
  return { holds: false, reason: person.kind === 'record' ? 'lifted' : 'no-record' };
};

/**
 * The liveness of an amendment record's pid, from one process-table reading.
 *
 * `unread` where the record names no pid or no readable `pidStartedAt`, or the
 * table gave no answer. `dead` where the pid is gone or runs with another start
 * time, so a recycled pid reads dead.
 *
 * @param record - the amendment record.
 * @param alive - whether the pid runs; `null` where the table gave no answer.
 * @param startedAtMs - the running pid's start, epoch milliseconds; `null` where not read.
 * @returns the pid's liveness.
 */
export const editHoldPid = (record: EditHoldAmendRecord, alive: boolean | null, startedAtMs: number | null): EditHoldPid => {
  if (record.pid === undefined || alive === null) return 'unread';
  if (!alive) return 'dead';
  const pidStartedAt = record.pidStartedAt ?? '';
  if (pidStartedAt === '' || lstartMs(pidStartedAt) === null || startedAtMs === null) return 'unread';
  return pidIsCurrent({ startedAt: '', pidStartedAt }, startedAtMs) ? 'alive' : 'dead';
};

/** A branch's two edit-hold records and the amendment pid's liveness, read once per tick. */
export interface EditHoldReading {
  /** The person record's reading. */
  readonly person: EditHoldPersonReading;
  /** The amendment record's reading. */
  readonly amend: EditHoldAmendReading;
  /** The amendment pid's liveness, from {@link editHoldPid}; `unread` where the record names no pid. */
  readonly pid: EditHoldPid;
}

/**
 * Whether an edit hold holds the head branch of one PR index row.
 *
 * The row's `headSha` is the amendment record's row head only where the row is
 * OPEN and its number is the record's PR; any other row reads as no row, which
 * holds. A reading that failed holds.
 *
 * @param reading - the branch's edit-hold reading; `'unaskable'` where a read failed; absent where none was read.
 * @param row - the PR's index row.
 * @returns `true` where the hold holds; `false` with no reading or no row.
 */
export const editHeldOnRow = (
  reading: EditHoldReading | 'unaskable' | undefined,
  row: Pick<PrIndexRow, 'number' | 'head' | 'state' | 'headSha'> | null,
): boolean => {
  if (reading === undefined) return false;
  if (reading === 'unaskable') return true;
  if (row === null) return false;
  const record = reading.amend.kind === 'record' ? reading.amend.record : null;
  const rowHead = record !== null && row.state === 'OPEN' && row.number === record.pr ? (row.headSha ?? null) : null;
  return editHold(row.head, reading.person, { reading: reading.amend, pid: reading.pid, rowHead }).holds;
};

/**
 * The edit hold of a branch that a desk holds, with or without an open PR.
 *
 * The amendment record's row head is the `headSha` of the OPEN row whose head
 * is the branch and whose number is the record's PR; with no such row the row
 * head is unread, which holds. A person hold holds with no row. A reading that
 * failed holds as `edit-hold-unreadable`.
 *
 * @param reading - the branch's edit-hold reading; `'unaskable'` where a read failed.
 * @param branch - the branch the desk holds.
 * @param rows - the PR index rows; empty where the index is unread.
 * @returns the hold, or the reason it holds nothing.
 */
export const editHoldOnBranch = (
  reading: EditHoldReading | 'unaskable',
  branch: string,
  rows: readonly Pick<PrIndexRow, 'number' | 'head' | 'state' | 'headSha'>[],
): EditHold => {
  if (reading === 'unaskable') return { holds: true, word: 'edit-hold-unreadable', branch };
  const record = reading.amend.kind === 'record' ? reading.amend.record : null;
  const row = record === null ? undefined : rows.find((r) => r.head === branch && r.state === 'OPEN' && r.number === record.pr);
  const rowHead = row?.headSha ?? null;
  return editHold(branch, reading.person, { reading: reading.amend, pid: reading.pid, rowHead });
};

/**
 * Whether an edit hold holds a branch that a desk holds, with or without an open PR.
 *
 * Answers {@link editHoldOnBranch}'s `holds`.
 *
 * @param reading - the branch's edit-hold reading; `'unaskable'` where a read failed.
 * @param branch - the branch the desk holds.
 * @param rows - the PR index rows; empty where the index is unread.
 * @returns `true` where the hold holds.
 */
export const editHeldOnBranch = (
  reading: EditHoldReading | 'unaskable',
  branch: string,
  rows: readonly Pick<PrIndexRow, 'number' | 'head' | 'state' | 'headSha'>[],
): boolean => editHoldOnBranch(reading, branch, rows).holds;
