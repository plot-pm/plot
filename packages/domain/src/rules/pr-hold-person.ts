import type { PrHoldReading } from '../entities/pr-hold-person.ts';

/**
 * A time as the hold's texts show it.
 *
 * @param epochMs - epoch milliseconds.
 * @returns `HH:MM UTC`.
 */
export const holdClock = (epochMs: number): string => `${new Date(epochMs).toISOString().slice(11, 16)} UTC`;

/** Why a PR hold holds nothing. */
export type PrHoldNone = 'no-record' | 'lifted';

/** The word a merge refuses a held PR with: a person's hold, or a hold file that does not read. */
export type PrHoldWord = 'person-hold' | 'pr-hold-unreadable';

/**
 * Whether a person's hold holds one PR.
 *
 * `word: 'person-hold'` carries the record's `at` as `since`, its `by` and its
 * reason. `word: 'pr-hold-unreadable'` names a file that exists and does not
 * read; it has no `since` or `by`, and its reason is `pr-hold-unreadable`.
 */
export type PrPersonHold =
  | { readonly holds: true; readonly word: 'person-hold'; readonly pr: number; readonly since: string; readonly by: string; readonly reason: string }
  | { readonly holds: true; readonly word: 'pr-hold-unreadable'; readonly pr: number; readonly since: null; readonly by: null; readonly reason: 'pr-hold-unreadable' }
  | { readonly holds: false; readonly reason: PrHoldNone };

/**
 * Whether a person's hold holds the PR `pr`.
 *
 * Reads the record only: no clock and no index row. A record that reads `hold`
 * holds however old its `at` is, until a person's lift replaces it. A missing
 * file holds nothing. A file that exists and does not read holds the PR as
 * `pr-hold-unreadable`, because a merge cannot be undone.
 *
 * @param pr - the PR's number, which the file name carries.
 * @param reading - the PR hold store's reading of that PR.
 * @returns the hold, or the reason it holds nothing.
 */
export const prPersonHold = (pr: number, reading: PrHoldReading): PrPersonHold => {
  if (reading.kind === 'absent') return { holds: false, reason: 'no-record' };
  if (reading.kind === 'unreadable') {
    return { holds: true, word: 'pr-hold-unreadable', pr, since: null, by: null, reason: 'pr-hold-unreadable' };
  }
  const { record } = reading;
  if (record.act === 'lift') return { holds: false, reason: 'lifted' };
  return { holds: true, word: 'person-hold', pr, since: record.at, by: record.by, reason: record.reason };
};

/** What the board knows of one PR row: its state, and whether the host marks it draft. */
export interface PrHoldRowFacts {
  readonly state: 'open' | 'merged' | 'closed';
  readonly draft?: boolean;
}

/** The Hold or Lift control of one PR row: which one shows, whether it acts, and why not. */
export interface PrHoldAction {
  readonly control: 'hold' | 'lift';
  readonly label: 'Hold' | 'Lift';
  readonly enabled: boolean;
  /** `null` where the control acts; otherwise `merged`, `closed` or `sending`. */
  readonly reason: 'merged' | 'closed' | 'sending' | null;
}

/** The line an unheld draft PR shows: a draft does not stop a merge, a hold does. */
export const PR_DRAFT_LINE = 'a draft does not hold this PR';

/**
 * The hold of one PR among the holds the board payload carries.
 *
 * @param holds - the payload's holds; absent where the payload carries none.
 * @param pr - the PR's number.
 * @returns the hold, or `null` where none was read. `null` never means the PR is not held.
 */
export const prHoldViewOf = (holds: readonly PrPersonHold[] | undefined, pr: number): PrPersonHold | null =>
  holds?.find((h) => h.holds && h.pr === pr) ?? null;

/**
 * The Hold or Lift control of one PR row. It never hides.
 *
 * A held row offers Lift, enabled, whatever the row's state, so a person can
 * always end a hold. An unheld open row offers Hold, enabled. An unheld merged
 * or closed row offers Hold, disabled with its state as the reason. A request
 * in flight disables either control with the reason `sending`.
 *
 * @param row - the row's state.
 * @param hold - the PR's hold from {@link prHoldViewOf}; `null` where none was read.
 * @param busy - whether a hold or lift request of this row is in flight.
 * @returns the control.
 */
export const prHoldAction = (row: PrHoldRowFacts, hold: PrPersonHold | null, busy = false): PrHoldAction => {
  if (hold !== null && hold.holds) return { control: 'lift', label: 'Lift', enabled: !busy, reason: busy ? 'sending' : null };
  if (row.state !== 'open') return { control: 'hold', label: 'Hold', enabled: false, reason: row.state };
  return { control: 'hold', label: 'Hold', enabled: !busy, reason: busy ? 'sending' : null };
};

/**
 * The hold line of one PR row.
 *
 * @param row - the row's state and draft flag.
 * @param hold - the PR's hold from {@link prHoldViewOf}; `null` where none was read.
 * @returns `held by <by> since <HH:MM UTC> · <reason>` for a person's hold (the
 *   time left out where `since` does not parse, the reason where it is empty);
 *   the unreadable-file line for `pr-hold-unreadable`; {@link PR_DRAFT_LINE}
 *   for an open draft that nothing holds; `null` otherwise.
 */
export const prHoldRowLine = (row: PrHoldRowFacts, hold: PrPersonHold | null): string | null => {
  if (hold !== null && hold.holds) {
    if (hold.word === 'pr-hold-unreadable') return `held: the hold file of PR #${hold.pr} does not read · Lift ends the hold`;
    const at = Date.parse(hold.since);
    const when = Number.isNaN(at) ? '' : ` since ${holdClock(at)}`;
    return `held by ${hold.by}${when}${hold.reason === '' ? '' : ` · ${hold.reason}`}`;
  }
  return row.state === 'open' && row.draft === true ? PR_DRAFT_LINE : null;
};
