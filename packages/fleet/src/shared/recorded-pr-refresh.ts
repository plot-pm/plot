import type { Pr } from '@plot-pm/domain/entities/pr';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Host } from '@plot-pm/domain/ports/host';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';
import { OPEN_SWEEP_MS, openSweepDue, vanishedOpenNumbers } from '@plot-pm/domain/rules/open-sweep';
import { mapsOfRows, type PrRecord } from '@plot-pm/domain/rules/pr-maps';

import { PR_LIMIT, applyPrMaps, storeRow, writePrStore, type IssueGateReading, type PrState } from './pr-refresh.js';

/** The most recorded numbers one pass asks the host about. */
export const RECORDED_PR_ASK_CAP = 5;

/** The shortest time between two asks for one recorded number, in ms. */
export const RECORDED_PR_REASK_MS = 600_000;

/** What the recorded-PR pass reads, and what it holds between passes. */
export interface RecordedPrWorld {
  /** This repository's PR numbers the slice lines of live plans record, or null where the plans could not be read. */
  named: () => Promise<readonly number[] | null>;
  /** Epoch ms before which each asked number is not asked again. The pass moves it. */
  nextAt: Map<number, number>;
  /** Whether the pass lists the host's open PRs and asks about the stored OPEN rows the listing dropped. */
  openSweep: boolean;
  /** Epoch ms of the last open sweep, or null where none ran. The pass stamps it before the listing call. */
  openSweptAt: number | null;
}

/**
 * Builds the recorded-PR world for one repository, with no number held back and no sweep run.
 *
 * @param named - reads the recorded PR numbers.
 * @param options - `openSweep` enables the hourly open sweep; absent, the pass does not sweep.
 * @returns the world.
 */
export const recordedPrWorld = (
  named: () => Promise<readonly number[] | null>,
  options: { openSweep?: boolean } = {},
): RecordedPrWorld => ({
  named,
  nextAt: new Map(),
  openSweep: options.openSweep === true,
  openSweptAt: null,
});

/** What one recorded-PR pass reaches beside its world. */
export interface RecordedPrPass {
  /** This repository's host. */
  host: Host;
  /** This repository's host backend word; `''` or `'none'` asks nothing. */
  backend: string;
  /** The repository's PR index. */
  store: PrIndexStore;
  /** Runs one host call under the caller's slot and count. */
  ask: <T>(call: () => Promise<T>) => Promise<T>;
  /** The issue gate's last cadence reading, or null where there is none. */
  issueGate: IssueGateReading | null;
  /** Asked immediately before the fold; `false` skips the write. Absent, the pass always folds. */
  fenceFold?: () => Promise<boolean>;
  /** fleetd's merge pass's held conversation answers, stamped on the fold as the listing's fold stamps them. */
  holds?: ReadonlyMap<number, { readonly head: string; readonly at: string; readonly reason: string }>;
  /** The clock in epoch ms. */
  now: number;
}

/**
 * One PR as the host's `prState` answers it, in the shape `storeRow` takes.
 *
 * @param pr - the host's answer.
 * @returns the record. A field the host left absent or empty stays absent.
 */
export const recordOfPr = (pr: Pr): PrRecord => {
  const record: PrRecord = {
    number: pr.number,
    head: pr.head,
    state: pr.state,
    draft: pr.draft,
    checks: pr.checks,
    mergeable: pr.mergeable,
    review: pr.review,
    url: pr.url,
  };
  if (pr.base !== '') record.base = pr.base;
  if (pr.failingChecks.length > 0) record.failing_checks = [...pr.failingChecks];
  if (pr.author !== '') record.author = pr.author;
  if (pr.mergedAt !== null && pr.mergedAt !== '') record.mergedAt = pr.mergedAt;
  if (pr.headSha !== undefined && pr.headSha !== '') record.headSha = pr.headSha;
  if (pr.checksSha !== undefined && pr.checksSha !== '') record.checksSha = pr.checksSha;
  if (pr.ciChecks !== undefined) record.ciChecks = pr.ciChecks;
  return record;
};

/**
 * Asks the host for the PRs the plans record and the PR index holds no row for,
 * and folds the answers into the index and the served maps.
 *
 * Asks nothing where the backend is unread, where a host back-off holds this
 * connector and account (`state.prNextIsBackoff` with `prNextAt` ahead, or the
 * issue gate's `backoffUntil`), where the index cannot be read or holds no
 * store yet.
 *
 * Where `world.openSweep` is set, the store holds an OPEN row and the last
 * sweep is at least {@link OPEN_SWEEP_MS} old, stamps the sweep and asks one
 * open listing with no window. Each stored OPEN row a whole listing dropped is
 * asked by `prState` without checks and held back for {@link OPEN_SWEEP_MS};
 * only a `MERGED` or `CLOSED` answer writes a row, folded over the held row.
 *
 * Where the plans can be read, asks `prState` with checks for the recorded
 * numbers the index lacks, highest first, each not asked within the last
 * {@link RECORDED_PR_REASK_MS}. The dropped numbers and the recorded numbers
 * share {@link RECORDED_PR_ASK_CAP}, dropped numbers first. A failed, null or
 * thrown answer writes no row. The answered rows are folded through
 * `writePrStore` as a `delta`, which keeps every held row and the store's
 * `complete` flag; a fence answering `false` writes nothing and changes no map.
 *
 * @param world - the recorded numbers and the per-number hold.
 * @param state - the PR reader's state; its maps take the folded rows.
 * @param pass - the host, the store, the slot and the clock.
 * @returns the number of host questions the pass asked.
 */
export const refreshRecordedPrs = async (
  world: RecordedPrWorld,
  state: PrState,
  pass: RecordedPrPass,
): Promise<number> => {
  const { host, backend, store, ask, issueGate, now } = pass;
  if (backend === '' || backend === 'none') return 0;
  if (state.prNextIsBackoff && state.prNextAt > now) return 0;
  if (
    issueGate !== null
    && issueGate.backoffUntil !== null
    && issueGate.backoffUntil > now
    && issueGate.connector === backend
    && issueGate.account === state.prAccount
  ) return 0;
  const held = await store.read(backend);
  if (!held.ok || held.value === null) return 0;
  const stored = held.value;
  let calls = 0;
  let vanished: number[] = [];
  if (
    world.openSweep
    && openSweepDue(world.openSweptAt, now)
    && stored.rows.some((row) => row.state === 'OPEN')
  ) {
    // STAMPED BEFORE THE CALL, so a failed or thrown listing waits the hour too.
    world.openSweptAt = now;
    calls += 1;
    try {
      const listing = await ask(() => host.prListing({ state: 'open', limit: PR_LIMIT }));
      vanished = vanishedOpenNumbers(stored, listing).filter((number) => (world.nextAt.get(number) ?? 0) <= now);
    } catch {
      // A thrown listing names nothing; the stamp above holds the next sweep back.
    }
  }
  const vanishedDue = vanished.slice(0, RECORDED_PR_ASK_CAP);
  const named = await world.named();
  const indexed = new Set(stored.rows.map((row) => row.number));
  const due = named === null ? [] : [...new Set(named)]
    .filter((number) => !indexed.has(number) && (world.nextAt.get(number) ?? 0) <= now)
    .sort((a, b) => b - a)
    .slice(0, RECORDED_PR_ASK_CAP - vanishedDue.length);
  calls += vanishedDue.length + due.length;
  const rows: PrIndexRow[] = [];
  for (const number of vanishedDue) {
    world.nextAt.set(number, now + OPEN_SWEEP_MS);
    try {
      const answer = await ask(() => host.prState(number));
      // ONLY A TERMINAL ANSWER IS WRITTEN. The index never says no: absence
      // from the listing, an OPEN answer and no answer all leave the row OPEN.
      if (
        answer.ok && answer.value !== null && answer.value.number === number
        && (answer.value.state === 'MERGED' || answer.value.state === 'CLOSED')
      ) {
        rows.push(storeRow(recordOfPr(answer.value), stored.rows.find((row) => row.number === number), now));
      }
    } catch {
      // A thrown ask is an unanswered one: no row, and the hold above stands.
    }
  }
  for (const number of due) {
    world.nextAt.set(number, now + RECORDED_PR_REASK_MS);
    try {
      const answer = await ask(() => host.prState(number, { withChecks: true }));
      if (answer.ok && answer.value !== null && answer.value.number === number) {
        rows.push(storeRow(recordOfPr(answer.value), undefined, now));
      }
    } catch {
      // A thrown ask is an unanswered one: no row, and the hold above stands.
    }
  }
  if (rows.length === 0) return calls;
  if ((await pass.fenceFold?.()) === false) return calls;
  const folded = await writePrStore(backend, rows, 'delta', store, pass.holds);
  if (folded !== null) applyPrMaps(state, mapsOfRows(folded.rows));
  return calls;
};
