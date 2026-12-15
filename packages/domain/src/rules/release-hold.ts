import type { PrIndexRow } from '../entities/pr-index.ts';
import { RELEASE_HOLD_VERSION, type ReleaseHoldRecord } from '../entities/release-hold.ts';
import type { ReleaseHoldPersonRecord } from '../entities/release-hold-person.ts';
import { RELEASE_BRANCH } from './release-branch.ts';
import { releasePersonHold } from './release-hold-person.ts';
import type { ReleaseHoldable } from './release-prepare.ts';

/**
 * The longest time one merge pass may follow the last, in ms: the fleet scan's
 * 90 s budget plus its 5 s beat. A pass spends at most this much of the budget,
 * and a record whose `at` is older holds nothing.
 */
export const RELEASE_HOLD_PASS_MS = 95_000;

/** The `Release hold` key's two values. */
export type ReleaseHoldMode = 'off' | 'auto';

/**
 * Reads the `Release hold` key's value.
 *
 * @param value - the key's value as the config read answers it; `null` where the read failed.
 * @returns `auto` for `auto`, else `off`.
 */
export const releaseHoldModeOf = (value: string | null): ReleaseHoldMode => (value?.trim() === 'auto' ? 'auto' : 'off');

/** What one merge pass reads to advance the automatic hold. */
export interface ReleaseHoldPassReading {
  /** The `Release hold` key. */
  readonly mode: ReleaseHoldMode;
  /**
   * The release PR's index row: the OPEN release row into the default branch,
   * else the row of the PR the record names, else `null`.
   */
  readonly row: PrIndexRow | null;
  /** `releaseHoldable` over `row`. */
  readonly holdable: ReleaseHoldable;
  /** The `Auto-review` key. */
  readonly autoReview: boolean;
  /** `reviewStartAllowed` for `row`'s head. */
  readonly reviewStart: 'ok' | 'budget-spent' | 'backoff';
  /** The person hold file's record, or `null`; a lift for the PR ends the automatic hold by {@link liftedOn}. */
  readonly person: ReleaseHoldPersonRecord | null;
  /** The longest time one pass may spend, in ms. */
  readonly passMs: number;
}

/** The next record and whether the automatic hold holds on this pass. */
export interface ReleaseHoldAdvance {
  /** The record to write; the input record itself where nothing is to be written. */
  readonly record: ReleaseHoldRecord | null;
  readonly holds: boolean;
}

/**
 * Whether a person lift ends fleetd's automatic hold of one release PR.
 *
 * Answers true where the person record is a `lift` for `pr` and either names
 * `head`, or its `at` is no earlier than the hold's start. The start is `since`,
 * else `liftedAt` on a record a lift already ended; the lift wins a tie. An
 * unparseable `at`, `since` or `liftedAt` ends nothing by time, and only the
 * head comparison remains.
 *
 * @param person - the person hold file's record, or `null`.
 * @param pr - the release PR the automatic hold names.
 * @param head - the head the automatic hold names.
 * @param since - when the automatic hold on `head` started, ISO-8601, or `null`.
 * @param liftedAt - the `liftedAt` the automatic record carries, if any.
 * @returns whether the lift ends the automatic hold.
 */
export const liftedOn = (
  person: ReleaseHoldPersonRecord | null,
  pr: number,
  head: string,
  since: string | null,
  liftedAt?: string,
): boolean => {
  if (person === null || person.act !== 'lift' || person.pr !== pr) return false;
  if (person.head === head) return true;
  const start = Date.parse(since ?? liftedAt ?? '');
  const at = Date.parse(person.at);
  return Number.isFinite(start) && Number.isFinite(at) && at >= start;
};

/**
 * The next automatic hold record for one merge pass.
 *
 * Where the last pass held, the time since its `at` is added to `spentMs`,
 * capped at `reading.passMs`, so a stopped fleetd spends no more than one pass.
 * The hold holds where the key reads `auto`, the row is OPEN and holdable,
 * `Auto-review` is on, a review can start on the head (`budget-spent` refuses
 * it; `backoff` does not), no person lift ends it by {@link liftedOn}, and
 * `spentMs` stays below `boundMs`. `since` keeps its value on the same head and
 * moves to `now` on a new head. The pass a lift ends writes `since: null` and
 * `liftedAt`, the lift's `at`; a record on the row's head that carries
 * `liftedAt` holds nothing and writes nothing, and a new head drops it. A row
 * of another PR number starts at `spentMs` 0. A missing row or a row with no
 * head leaves the record as it is; a hold that does not hold and did not hold
 * on the same head writes nothing.
 *
 * @param record - the record the last pass wrote, or `null`.
 * @param reading - this pass's readings.
 * @param now - epoch milliseconds.
 * @param boundMs - the budget per release PR, `Checks wait`.
 * @returns the next record and whether the hold holds.
 */
export const advanceReleaseHold = (
  record: ReleaseHoldRecord | null,
  reading: ReleaseHoldPassReading,
  now: number,
  boundMs: number,
): ReleaseHoldAdvance => {
  const { row } = reading;
  if (row === null || row.headSha === undefined || row.headSha === '') return { record, holds: false };
  const head = row.headSha;
  const prior = record !== null && record.pr === row.number ? record : null;
  const lastAt = prior === null ? Number.NaN : Date.parse(prior.at);
  const step = prior !== null && prior.since !== null && Number.isFinite(lastAt)
    ? Math.min(Math.max(now - lastAt, 0), reading.passMs)
    : 0;
  const spentMs = (prior?.spentMs ?? 0) + step;
  const sameHead = prior !== null && prior.head === head;
  if (sameHead && prior.liftedAt !== undefined) return { record, holds: false };
  const start = sameHead && prior.since !== null ? prior.since : new Date(now).toISOString();
  const lifted = liftedOn(reading.person, row.number, head, start);
  const holds =
    reading.mode === 'auto' &&
    row.state === 'OPEN' &&
    reading.holdable === 'holdable' &&
    reading.autoReview &&
    reading.reviewStart !== 'budget-spent' &&
    !lifted &&
    spentMs < boundMs;
  if (!holds && (prior === null || (prior.since === null && sameHead))) return { record, holds: false };
  const since = holds ? start : null;
  const liftedAt = !holds && lifted && reading.person !== null ? { liftedAt: reading.person.at } : {};
  return {
    record: { v: RELEASE_HOLD_VERSION, pr: row.number, head, since, spentMs, ...liftedAt, at: new Date(now).toISOString() },
    holds,
  };
};

/**
 * Whether fleetd's automatic hold holds merges into the default branch now.
 *
 * Holds where the record names a hold (`since` set), the PR it names has an
 * OPEN release row into the default branch whose head is the record's head,
 * `spentMs` is below `boundMs`, `at` is no older than `passMs`, and no person
 * lift ends it by {@link liftedOn}. Anything unread holds nothing.
 *
 * @param rows - the PR index rows.
 * @param record - the automatic hold file's record, or `null`.
 * @param person - the person hold file's record, or `null`.
 * @param defaultBranchName - the default branch's name; an unread name holds nothing.
 * @param now - epoch milliseconds.
 * @param boundMs - the budget per release PR, `Checks wait`.
 * @param passMs - the longest time one pass may follow the last.
 * @returns the release PR and when its budget ends where the hold holds, else `null`.
 */
export const autoReleaseHold = (
  rows: readonly PrIndexRow[],
  record: ReleaseHoldRecord | null,
  person: ReleaseHoldPersonRecord | null,
  defaultBranchName: string | 'unaskable' | undefined,
  now: number,
  boundMs: number,
  passMs: number = RELEASE_HOLD_PASS_MS,
): { readonly pr: number; readonly end: number } | null => {
  if (record === null || record.since === null) return null;
  if (defaultBranchName === undefined || defaultBranchName === 'unaskable' || defaultBranchName === '') return null;
  const row = rows.find((r) => r.number === record.pr && RELEASE_BRANCH.test(r.head));
  if (row === undefined || row.state !== 'OPEN' || row.base !== defaultBranchName || row.headSha !== record.head) return null;
  const at = Date.parse(record.at);
  if (!Number.isFinite(at) || now - at > passMs || record.spentMs >= boundMs) return null;
  if (liftedOn(person, record.pr, record.head, record.since, record.liftedAt)) return null;
  return { pr: record.pr, end: at + (boundMs - record.spentMs) };
};

/** What the `release-waiting` hold reads: the index rows and both hold records. */
export interface ReleaseWaitingReading {
  readonly rows: readonly PrIndexRow[];
  /** The person hold file's record, or `null`. */
  readonly record: ReleaseHoldPersonRecord | null;
  /** The automatic hold file's record; absent or `null` holds nothing. */
  readonly auto?: ReleaseHoldRecord | null;
}

/** Whether a release holds merges into the default branch, and whose hold it is. */
export type ReleaseWaiting =
  | { readonly holds: true; readonly pr: number; readonly end: number; readonly by: 'person' | 'auto' }
  | { readonly holds: false };

/**
 * The one decision behind `release-waiting`: a person hold, then fleetd's
 * automatic hold. A person hold holds whatever the automatic budget has spent.
 *
 * @param reading - the rows and both records.
 * @param defaultBranchName - the default branch's name.
 * @param now - epoch milliseconds.
 * @param boundMs - `Checks wait`.
 * @returns the hold that holds, or `{ holds: false }`.
 */
export const releaseWaiting = (
  reading: ReleaseWaitingReading,
  defaultBranchName: string | 'unaskable' | undefined,
  now: number,
  boundMs: number,
): ReleaseWaiting => {
  const person = releasePersonHold(reading.rows, reading.record, defaultBranchName, now, boundMs);
  if (person.holds) return { holds: true, pr: person.pr, end: person.end, by: 'person' };
  const auto = autoReleaseHold(reading.rows, reading.auto ?? null, reading.record, defaultBranchName, now, boundMs);
  return auto === null ? { holds: false } : { holds: true, ...auto, by: 'auto' };
};
