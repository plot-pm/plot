/** One open PR row as the host listed it, with every field the connector carried. */
export type OpenListingRow = Readonly<Record<string, unknown>>;

/**
 * The rows of one answered `pr-list --state open --rich` call and the epoch ms
 * of the read. A refused or partial answer is never a memo.
 */
export interface OpenListingMemo {
  /** The epoch ms the host answered. */
  readonly at: number;
  /** The rows the host returned, before any caller narrowed or stripped them. */
  readonly rows: readonly OpenListingRow[];
}

/** What a memo answers for one re-ask, and what the host must still be asked. */
export interface OpenMemoAnswer {
  /** The memo's rows for the numbers it answers. */
  readonly rows: readonly OpenListingRow[];
  /** The numbers the memo does not answer, in the order the caller gave them. */
  readonly ask: readonly number[];
}

/** Whether a row's checks were read on the call that listed it, and not carried past a capped lookup. */
const checksReadFresh = (row: OpenListingRow): boolean =>
  row.checksLookup !== 'skipped' && row.checksLookup !== 'broken';

/** The fields of a stored row that tell whether a memo row is older than it. */
export interface HeldOpenRow {
  readonly headSha?: unknown;
  readonly updatedAt?: unknown;
}

/** The epoch ms of an `updatedAt` string, or null where it is absent or unreadable. */
const updatedMsOf = (value: unknown): number | null => {
  if (typeof value !== 'string' || value === '') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
};

/**
 * Whether a memo row may stand in for the stored row: false where the stored
 * row names another head, or carries an `updatedAt` later than the memo row's
 * or where the memo row carries none.
 */
const notOlderThanHeld = (row: OpenListingRow, held: HeldOpenRow | undefined): boolean => {
  if (held === undefined) return true;
  if (typeof held.headSha === 'string' && held.headSha !== '' && row.headSha !== held.headSha) return false;
  const heldMs = updatedMsOf(held.updatedAt);
  if (heldMs === null) return true;
  const rowMs = updatedMsOf(row.updatedAt);
  return rowMs !== null && rowMs >= heldMs;
};

/**
 * Splits a re-ask's numbers into the ones an open-listing memo answers and the
 * ones the host must still be asked.
 *
 * The memo answers nothing where it is null, or where its read is older than
 * `beatMs` or later than `now`. A number in `checks` is answered only by a memo
 * row whose `checksLookup` is neither `skipped` nor `broken`, because such a
 * row holds no checks reading of its own. A number in `mergeable` alone is
 * answered by any memo row with that number. A number in `newer` is never
 * answered by the memo: an answer read after the memo listed it, and the
 * memo's older row would overwrite that answer. A number whose `held` row names
 * another `headSha`, or carries a later `updatedAt` than the memo row, is
 * asked too: an earlier fold wrote that row after the memo's read, and no
 * delta lists it again. A number with no memo row is asked, never read as
 * closed.
 *
 * @param memo - the memo, or null where none is held.
 * @param now - the epoch ms of the re-ask.
 * @param beatMs - the longest age, in ms, a memo may have and still answer.
 * @param checks - the numbers the re-ask reads checks, mergeability and review for.
 * @param mergeable - the numbers the re-ask reads only state and mergeability for.
 * @param newer - the numbers a listing read after the memo already answered.
 * @param held - the stored row for each number, where the store holds one.
 * @returns the memo rows that answer, and every other number of `checks` and
 *   `mergeable` once each. It does not fail.
 */
export const openMemoAnswer = (
  memo: OpenListingMemo | null,
  now: number,
  beatMs: number,
  checks: readonly number[],
  mergeable: Iterable<number>,
  newer: ReadonlySet<number> = new Set(),
  held: ReadonlyMap<number, HeldOpenRow> = new Map(),
): OpenMemoAnswer => {
  const wanted = new Map<number, boolean>();
  for (const n of checks) wanted.set(n, true);
  for (const n of mergeable) if (!wanted.has(n)) wanted.set(n, false);
  const usable = memo !== null && memo.at <= now && now - memo.at <= beatMs;
  const byNumber = new Map<number, OpenListingRow>();
  if (usable) {
    for (const row of memo.rows) {
      if (typeof row.number !== 'number' || row.state !== 'OPEN' || newer.has(row.number)) continue;
      if (notOlderThanHeld(row, held.get(row.number))) byNumber.set(row.number, row);
    }
  }
  const rows: OpenListingRow[] = [];
  const ask: number[] = [];
  for (const [n, needsChecks] of wanted) {
    const row = byNumber.get(n);
    if (row !== undefined && (!needsChecks || checksReadFresh(row))) rows.push(row);
    else ask.push(n);
  }
  return { rows, ask };
};
