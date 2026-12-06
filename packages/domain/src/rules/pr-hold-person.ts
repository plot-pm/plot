import type { PrHoldReading } from '../entities/pr-hold-person.js';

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
