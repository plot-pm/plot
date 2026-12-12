import { declaresSpelling, resolvePerson, samePerson, type PersonDirectory } from '../entities/person.ts';
import { accountNamesReader, comparableLogin, type Reader, type TicketSource } from './ownership.ts';
import { doneTickets, ticketLane, type TicketLane } from './ticket-lane.ts';
import type { TicketPlan } from './ticket-phase.ts';

/** One ticket as the Discovery tab's lane groups carry it. */
export interface TicketLaneRow {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly createdAt: string | null;
  readonly body: null;
  readonly status: string;
  readonly statusCategory: string;
  readonly closedAt: string | null;
  /** The tracker's own word for the kind of work, lowercased; `null` where it stated none. */
  readonly type: string | null;
  /**
   * The name the card shows: an assignee resolved to a handle where the
   * `People` directory declares its spelling, the first assignee's raw
   * spelling otherwise for a host-login source. `null` where nobody is
   * assigned, and for a `tracker-account` source where no assignee is
   * declared, since that spelling is an email or an account ID. Display only —
   * ownership reads `assignees` and `source`.
   */
  readonly owner: string | null;
  /** Every assignee, as the tracker spells them; `[]` where nobody is assigned. */
  readonly assignees: string[];
  /** How the source writes `assignees`; `null` where it could not be determined. */
  readonly source: TicketSource | null;
}

/** The Discovery tab's ticket lanes. */
export interface TicketLaneGroups {
  readonly open: TicketLaneRow[];
  readonly 'in-progress': TicketLaneRow[];
  readonly done: TicketLaneRow[];
  /** How many further Done rows exist beyond `done`. */
  readonly moreCount: number;
}

/** The fields of one issue-index row that `ticketLanes` reads. */
export interface TicketSourceRow {
  readonly number: string;
  readonly title: string;
  readonly url: string;
  readonly createdAt?: string | null;
  readonly status?: string | null;
  readonly statusCategory?: string | null;
  readonly closedAt?: string | null;
  readonly type?: string | null;
  readonly assignees?: readonly string[] | null;
}

/** What `ticketLanes` needs beside the rows. */
export interface TicketLanesReading {
  /** Whether the tracker states a status category rather than deriving one. */
  readonly categoryStated: boolean;
  /** The plans naming each issue number, by issue number, or `null` where the plans could not be read. */
  readonly plans: ReadonlyMap<string, readonly TicketPlan[]> | null;
  /** The lanes the last successful pass produced, or `null` where none exists. */
  readonly kept: TicketLaneGroups | null;
  /** How the source writes assignees; absent or `null` where unknown, which reads an assignee as written. */
  readonly source?: TicketSource | null;
  /** The declared `People` spellings; absent where none is declared. */
  readonly directory?: PersonDirectory;
}

/** The Discovery tab's ticket lanes and whether they are the kept ones. */
export interface TicketLanesResult {
  /** The lanes to draw, or `null` where the plans could not be read and no earlier lanes exist. */
  readonly lanes: TicketLaneGroups | null;
  /** True where `lanes` is `reading.kept` because the plans could not be read. */
  readonly plansUnreadable: boolean;
}

/**
 * The type a ticket row names: the tracker's own word, trimmed and lowercased.
 *
 * @param type - the row's type, as the tracker spells it.
 * @returns the lowercased word, or `null` where the tracker stated none or only whitespace.
 */
export const typeOf = (type: string | null | undefined): string | null =>
  type === undefined || type === null || type.trim() === '' ? null : type.trim().toLowerCase();

/**
 * Whether any of `named`'s assignees names `reader`, as {@link ownerOf}'s
 * source resolves an assignee: a `host-login` assignee against the reader's
 * host login, a `tracker-account` assignee through {@link accountNamesReader}.
 */
const anyAssigneeIsReader = (
  named: readonly string[], source: TicketSource | null | undefined, directory: PersonDirectory, reader: Reader,
): boolean => {
  if (source?.match === 'tracker-account') return accountNamesReader(named, source.prefix, reader);
  const login = comparableLogin(reader);
  if (login === '') return false;
  const self = resolvePerson(login, directory);
  return named.some((assignee) => samePerson(resolvePerson(assignee, directory), self));
};

/**
 * The owner a ticket card names: the reader's own handle where any assignee
 * names the reader, otherwise the first assignee the directory resolves,
 * otherwise the first assignee as written. A Jira account resolves through
 * its `jira:<account>` spelling, and a `tracker-account` source never falls
 * back to the written assignee: that spelling is an email address or an
 * opaque account ID, so an undeclared one answers `null`.
 *
 * @param assignees - the row's assignees, as the tracker spells them.
 * @param reading - the source and directory the lanes were read with.
 * @param reader - who is reading; absent where the caller labels with no reader.
 * @returns the reader's handle where any assignee names the reader, the
 *   resolved handle otherwise, the first assignee as written where none
 *   resolves and the source matches by host login, or `null` where nobody
 *   is assigned or a `tracker-account` source declares none of them.
 */
export const ownerOf = (
  assignees: readonly string[] | null | undefined,
  reading: Pick<TicketLanesReading, 'source' | 'directory'>,
  reader?: Reader,
): string | null => {
  const named = (assignees ?? []).map((a) => a.trim()).filter((a) => a !== '');
  if (named.length === 0) return null;
  const directory = reading.directory ?? {};
  if (reader !== undefined && anyAssigneeIsReader(named, reading.source, directory, reader)) {
    return resolvePerson(comparableLogin(reader), directory).handle;
  }
  const spellingOf = (assignee: string): string =>
    reading.source?.match === 'tracker-account' ? `${reading.source.prefix}${assignee}` : assignee;
  const resolved = named.find((assignee) => declaresSpelling(spellingOf(assignee), directory));
  if (resolved !== undefined) return resolvePerson(spellingOf(resolved), directory).handle;
  return reading.source?.match === 'tracker-account' ? null : named[0];
};

const rowOf = (reading: Pick<TicketLanesReading, 'source' | 'directory'>) => (row: TicketSourceRow): TicketLaneRow => ({
  id: row.number,
  title: row.title,
  url: row.url,
  createdAt: row.createdAt ?? null,
  body: null,
  status: row.status ?? '',
  statusCategory: row.statusCategory ?? '',
  closedAt: row.closedAt ?? null,
  type: typeOf(row.type),
  owner: ownerOf(row.assignees, reading),
  assignees: [...(row.assignees ?? [])],
  source: reading.source ?? null,
});

const laneOf = (
  row: TicketLaneRow,
  reading: { categoryStated: boolean; plans: ReadonlyMap<string, readonly TicketPlan[]> },
  toggle: boolean,
  now: number,
): TicketLane => {
  const lane = ticketLane(
    { ...row, type: row.type ?? undefined, assignees: [] },
    { categoryStated: reading.categoryStated, plans: reading.plans.get(row.id) ?? [] },
    now,
  );
  return lane === 'hidden' && toggle ? 'done' : lane;
};

/**
 * Groups tracker rows into the Discovery tab's ticket lanes.
 *
 * `rows` and `closedRows` are laned by `ticketLane`. With `toggle` on, a ticket
 * that lane `hidden` (closed more than 14 days ago, or stated Done with no
 * `closedAt`) goes to Done, the Done cap lifts, and the closed rows are
 * `closedRows` followed by `toggleRows` — every closed ticket the toggle read.
 * A number both lists hold is laned once, from `closedRows`. With `toggle` off,
 * or `toggleRows` null, the closed rows are `closedRows` alone. A number
 * present in `rows` is not read again from a closed list.
 *
 * Where `reading.plans` is `null` the plans could not be read, and the answer
 * is `reading.kept` with `plansUnreadable` true; no row is laned.
 *
 * @param rows - the open rows of the issue index.
 * @param closedRows - the closed rows of the issue index's 14-day window.
 * @param toggleRows - every closed row the toggle read, or `null` where it has read none.
 * @param reading - the category reading, the plans naming each issue, and the kept lanes.
 * @param toggle - whether the Show archived toggle is on.
 * @param now - the current time in epoch milliseconds.
 * @returns the lanes, with the count the Done cap hides, and whether they are the kept ones.
 */
export const ticketLanes = (
  rows: readonly TicketSourceRow[],
  closedRows: readonly TicketSourceRow[],
  toggleRows: readonly TicketSourceRow[] | null,
  reading: TicketLanesReading,
  toggle: boolean,
  now: number,
): TicketLanesResult => {
  const { plans } = reading;
  if (plans === null) return { lanes: reading.kept, plansUnreadable: true };
  const closed = toggle && toggleRows !== null ? [...closedRows, ...toggleRows] : closedRows;
  const seen = new Set<string>();
  const laned = [...rows, ...closed]
    .filter((row) => !seen.has(row.number) && seen.add(row.number))
    .map(rowOf(reading))
    .map((row) => ({ row, lane: laneOf(row, { categoryStated: reading.categoryStated, plans }, toggle, now) }));
  const inLane = (lane: TicketLane): TicketLaneRow[] => laned.filter((t) => t.lane === lane).map((t) => t.row);
  const done = doneTickets(inLane('done'), toggle);
  return {
    lanes: { open: inLane('open'), 'in-progress': inLane('in-progress'), done: [...done.rows], moreCount: done.moreCount },
    plansUnreadable: false,
  };
};
