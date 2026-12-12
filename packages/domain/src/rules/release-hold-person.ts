import type { PrIndexRow } from '../entities/pr-index.ts';
import type { ReleaseHoldRecord } from '../entities/release-hold.ts';
import type { ReleaseHoldPersonRecord, ReleaseHoldView } from '../entities/release-hold-person.ts';
import type { BoardStatus } from './default-branch.ts';
import { RELEASE_BRANCH } from './release-branch.ts';
import type { ReleaseHeadReading } from './release-head.ts';
import { releaseHoldable, type ReleaseStage } from './release-prepare.ts';
import { sameCommit } from './same-commit.ts';

/** The release stages that end a person hold. */
export const RELEASE_HOLD_ENDING_STAGES: readonly ReleaseStage[] = ['merged', 'publishing', 'released', 'failed', 'release-head-foreign'];

/** Why a person hold holds nothing now. */
export type ReleaseHoldNone =
  | 'no-record'
  | 'lifted'
  | 'no-release-row'
  | 'not-open'
  | 'not-into-default-branch'
  | 'unparseable-at'
  | 'bound-passed'
  | 'stage-ended';

/** Whether a person hold holds merges now: the release PR, when it started and when it ends, or why it holds nothing. */
export type ReleasePersonHold =
  | { readonly holds: true; readonly pr: number; readonly head: string; readonly since: number; readonly end: number }
  | { readonly holds: false; readonly reason: ReleaseHoldNone };

/**
 * The release PR a person hold may name: the OPEN `changeset-release/` row into the default branch.
 *
 * @param rows - the PR index rows.
 * @param defaultBranchName - the default branch's name; an unread name answers no row.
 * @returns the row with the highest number among those, or `null` where none is.
 */
export const releaseRowOf = (
  rows: readonly PrIndexRow[],
  defaultBranchName: string | 'unaskable' | undefined,
): PrIndexRow | null => {
  if (defaultBranchName === undefined || defaultBranchName === 'unaskable' || defaultBranchName === '') return null;
  const open = rows.filter((r) => r.state === 'OPEN' && RELEASE_BRANCH.test(r.head) && r.base === defaultBranchName);
  return open.reduce<PrIndexRow | null>((best, r) => (best === null || r.number > best.number ? r : best), null);
};

/**
 * Whether a person's hold holds merges into the default branch now.
 *
 * Reads the record, then the index row of the PR the record names, then the
 * bound. The hold holds from `at` until `at` plus the shorter of `boundMs`
 * and the record's own `boundMs`, exclusive, across new heads of the same PR:
 * a new head does not move `at`. A lift, a missing
 * record, a missing or non-OPEN row, a row into another base, an unparseable
 * `at` and a stage in {@link RELEASE_HOLD_ENDING_STAGES} hold nothing.
 *
 * @param rows - the PR index rows; the row whose number the record names is read.
 * @param record - the person hold file's record, or `null` where there is none.
 * @param defaultBranchName - the default branch's name; an unread name holds nothing.
 * @param now - epoch milliseconds.
 * @param boundMs - the hold's length, `Checks wait`.
 * @param stage - the release stage where the caller read one; the merge arm passes none.
 * @returns the hold, or the reason it holds nothing.
 */
export const releasePersonHold = (
  rows: readonly PrIndexRow[],
  record: ReleaseHoldPersonRecord | null,
  defaultBranchName: string | 'unaskable' | undefined,
  now: number,
  boundMs: number,
  stage?: ReleaseStage | null,
): ReleasePersonHold => {
  if (record === null) return { holds: false, reason: 'no-record' };
  if (record.act === 'lift') return { holds: false, reason: 'lifted' };
  const row = rows.find((r) => r.number === record.pr && RELEASE_BRANCH.test(r.head));
  if (row === undefined) return { holds: false, reason: 'no-release-row' };
  if (row.state !== 'OPEN') return { holds: false, reason: 'not-open' };
  if (defaultBranchName === undefined || defaultBranchName === 'unaskable' || defaultBranchName === '' || row.base !== defaultBranchName) {
    return { holds: false, reason: 'not-into-default-branch' };
  }
  const since = Date.parse(record.at);
  if (!Number.isFinite(since)) return { holds: false, reason: 'unparseable-at' };
  const end = since + (record.boundMs === undefined ? boundMs : Math.min(record.boundMs, boundMs));
  if (!(now < end)) return { holds: false, reason: 'bound-passed' };
  if (stage !== undefined && stage !== null && RELEASE_HOLD_ENDING_STAGES.includes(stage)) {
    return { holds: false, reason: 'stage-ended' };
  }
  return { holds: true, pr: record.pr, head: record.head, since, end };
};

/** A source a lift may name: the PR and the full head it holds. */
export interface ReleaseLiftSource {
  /** `person` for a person hold that holds, `auto` for fleetd's record, `row` for the OPEN release row. */
  readonly source: 'person' | 'auto' | 'row';
  readonly pr: number;
  readonly head: string;
}

/** What a lift reads to find the head it ends. */
export interface ReleaseLiftReading {
  /** The head the caller named, full or a prefix. */
  readonly sha: string;
  /** The PR index rows, or `unread` where the read failed. */
  readonly rows: readonly PrIndexRow[] | 'unread';
  /** The default branch's name, or `unaskable` where the read failed. */
  readonly defaultBranchName: string | 'unaskable';
  /** The person hold file's record, or `null`. */
  readonly person: ReleaseHoldPersonRecord | null;
  /** fleetd's automatic hold record, `null` where there is none, or `unread` where the read failed. */
  readonly auto: ReleaseHoldRecord | null | 'unread';
  /** Epoch milliseconds. */
  readonly now: number;
  /** The person hold's length, `Checks wait`. */
  readonly boundMs: number;
}

/** The head a lift ends, or why it names none. */
export type ReleaseLiftTarget =
  | { readonly kind: 'lift'; readonly target: ReleaseLiftSource }
  | { readonly kind: 'nothing-held' }
  | { readonly kind: 'head-not-held'; readonly sources: readonly ReleaseLiftSource[] }
  | { readonly kind: 'unaskable'; readonly sources: readonly ReleaseLiftSource[]; readonly unread: readonly ReleaseLiftSource['source'][] };

/**
 * The source whose head a lift for `sha` ends.
 *
 * Reads three sources: the person record's head where {@link releasePersonHold}
 * holds; fleetd's automatic record's head where its PR is the PR of the OPEN
 * release row ({@link releaseRowOf}); and that row's `headSha`. The caller's
 * sha matches a source by `sameCommit`, and the answer carries the source's
 * full head and PR. A person record that does not hold is no source. Where no
 * source matches and a source could not be read, the answer is `unaskable`,
 * never `head-not-held` or `nothing-held`.
 *
 * @param reading - the caller's sha and the three sources' readings.
 * @returns the matched source; `nothing-held` where no source exists; `head-not-held` with every
 * source where none names `sha`; `unaskable` with the read sources and the unread ones.
 */
export const releaseLiftTarget = (reading: ReleaseLiftReading): ReleaseLiftTarget => {
  const indexRead = reading.rows !== 'unread' && reading.defaultBranchName !== 'unaskable';
  const rows = reading.rows === 'unread' ? [] : reading.rows;
  const sources: ReleaseLiftSource[] = [];
  const unread: ReleaseLiftSource['source'][] = [];
  const { person, auto } = reading;
  if (person !== null && person.act === 'hold' && !indexRead) unread.push('person');
  const held = releasePersonHold(rows, person, reading.defaultBranchName, reading.now, reading.boundMs);
  if (held.holds) sources.push({ source: 'person', pr: held.pr, head: held.head });
  const row = releaseRowOf(rows, reading.defaultBranchName);
  if (auto === 'unread' || (auto !== null && !indexRead)) unread.push('auto');
  if (auto !== 'unread' && auto !== null && row !== null && auto.pr === row.number) sources.push({ source: 'auto', pr: auto.pr, head: auto.head });
  if (!indexRead) unread.push('row');
  if (row !== null && row.headSha !== undefined && row.headSha !== '') sources.push({ source: 'row', pr: row.number, head: row.headSha });
  const match = sources.find((s) => sameCommit(s.head, reading.sha));
  if (match !== undefined) return { kind: 'lift', target: match };
  if (unread.length > 0) return { kind: 'unaskable', sources, unread };
  return sources.length === 0 ? { kind: 'nothing-held' } : { kind: 'head-not-held', sources };
};

/**
 * A time as the hold's texts show it.
 *
 * @param epochMs - epoch milliseconds.
 * @returns `HH:MM UTC`.
 */
export const holdClock = (epochMs: number): string => `${new Date(epochMs).toISOString().slice(11, 16)} UTC`;

/**
 * The *Waiting on you* line of a hold that holds.
 *
 * @param hold - the hold.
 * @returns `release #<n> holds merges until <end>`, or `null` where the hold holds nothing.
 */
export const releaseHoldWaitingLine = (hold: ReleasePersonHold): string | null =>
  hold.holds ? `release #${hold.pr} holds merges until ${holdClock(hold.end)}` : null;

/**
 * The release row's line for a hold that holds.
 *
 * @param hold - the hold.
 * @returns `holds merges since <since> · ends <end>`, or `null` where the hold holds nothing.
 */
export const releaseHoldRowLine = (hold: ReleasePersonHold): string | null =>
  hold.holds ? `holds merges since ${holdClock(hold.since)} · ends ${holdClock(hold.end)}` : null;

/**
 * Why a passkey action cannot complete on the board's origin.
 *
 * The passkey verifies on `http://localhost:<port>`, the board's own port on its own machine, and on
 * each declared `https://` origin that carries a passkey of its own (`passkeyOrigins`).
 *
 * @param origin - the origin the board page runs on, as `location.origin` reads it, or the request's
 * `Origin` header; absent reads as not local.
 * @param port - the board's port, as `GET /api/passkey` answers it; absent reads as not local.
 * @param origins - the declared origins that carry a passkey, as `GET /api/passkey` answers them;
 * absent reads as none.
 * @returns `null` where `origin` is `http://localhost:<port>` or one of `origins`, else the reason. A
 * read port names the local board and an SSH tunnel to it; an unread port says so.
 */
export const passkeyOriginReason = (
  origin: string | undefined,
  port: number | undefined,
  origins: readonly string[] = [],
): string | null => {
  if (origin !== undefined && origins.includes(origin)) return null;
  if (port === undefined || !Number.isInteger(port) || port < 1) {
    return 'the passkey works only on http://localhost:<port> of the board\'s machine, and the board has not answered its port yet';
  }
  const local = `http://localhost:${port}`;
  if (origin === local) return null;
  return `the passkey works only on ${local} of the board's machine: open ${local} there, or tunnel with ssh -L ${port}:localhost:${port} <machine> and open ${local}`;
};

/**
 * The person hold as the board reads it.
 *
 * @param rows - the PR index rows.
 * @param record - the person hold file's record, or `null`.
 * @param defaultBranchName - the default branch's name.
 * @param now - epoch milliseconds.
 * @param boundMs - the hold's length, `Checks wait`.
 * @param headChanges - the release head's changes; `null` where unread.
 * @returns the hold, the release row's holdable word, number and head, and the PRs the hold holds.
 */
export const releaseHoldView = (
  rows: readonly PrIndexRow[],
  record: ReleaseHoldPersonRecord | null,
  defaultBranchName: string | 'unaskable' | undefined,
  now: number,
  boundMs: number,
  headChanges: ReleaseHeadReading | null,
): ReleaseHoldView => {
  const hold = releasePersonHold(rows, record, defaultBranchName, now, boundMs);
  const row = releaseRowOf(rows, defaultBranchName);
  const held = hold.holds
    ? rows.filter((r) => r.state === 'OPEN' && r.base === defaultBranchName && r.number !== hold.pr).map((r) => r.number).sort((a, b) => a - b)
    : [];
  return {
    hold,
    holdable: row === null ? 'no-row' : releaseHoldable(row, headChanges, defaultBranchName),
    pr: row?.number ?? null,
    head: row?.headSha ?? null,
    held,
  };
};

/**
 * The release PR whose hold holds the PR `pr`, for that PR's Status word `release-waiting`.
 *
 * @param view - the hold {@link releaseHoldView} answers, or `null` where the payload carries none.
 * @param pr - an open PR's number.
 * @returns the release PR's number where the hold holds `pr`, else `undefined`.
 */
export const releaseWaitingOf = (view: ReleaseHoldView | null | undefined, pr: number | undefined): number | undefined =>
  view?.hold.holds === true && pr !== undefined && view.held.includes(pr) ? view.hold.pr : undefined;

/**
 * The board status a hold that holds shows: `release #<n> holds merges until <end>`.
 *
 * @param view - the hold {@link releaseHoldView} answers, or `null` where the payload carries none.
 * @returns the entry while a hold holds; `null` otherwise.
 */
export const releaseHoldStatus = (view: ReleaseHoldView | null | undefined): BoardStatus | null => {
  const text = view === null || view === undefined ? null : releaseHoldWaitingLine(view.hold);
  return text === null ? null : { key: 'release-hold', severity: 22, tone: 'amber', text: `${text}.` };
};
