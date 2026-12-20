/** The lane a ticket row sits in on the board's Discovery tab. */
export type TicketLane = 'open' | 'in-progress' | 'done';

/**
 * A board row, reduced to the dates its order may read.
 *
 * Fields a kind does not order by are accepted and ignored, so a caller can
 * pass the whole row.
 */
export type OrderedRow =
  | { kind: 'plan'; created: string }
  | { kind: 'story'; created: string }
  | { kind: 'ticket'; lane: TicketLane; createdAt: string | null; closedAt: string | null };

const PLAN_DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})-/;

/**
 * The creation date of a plan, read from the `YYYY-MM-DD-` prefix of its file name.
 *
 * @param path - the plan file's path, repository-relative or absolute.
 * @returns the date as `YYYY-MM-DD`, or `''` where the file name carries no date prefix.
 */
export const planCreated = (path: string): string => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return PLAN_DATE_PREFIX.exec(name)?.[1] ?? '';
};

/**
 * The date a board column orders a row by, newest first.
 *
 * A plan and a story order by their creation date. A ticket in the open or
 * in-progress lane orders by its creation, and a ticket in the done lane by its
 * closing.
 *
 * @param row - the row, tagged with its kind and, for a ticket, its lane.
 * @returns the date the column sorts on; `''` or `null` where the row records none, which sorts last.
 */
export const rowOrderDate = (row: OrderedRow): string | null => {
  switch (row.kind) {
    case 'plan':
    case 'story':
      return row.created;
    case 'ticket':
      return row.lane === 'done' ? row.closedAt : row.createdAt;
  }
};
