/** The two text lines a slice row of a Delivery plan block shows: its note and its You consequence. `null` where the row has none. */
export interface SliceLines {
  note: string | null;
  consequence: string | null;
}

/** What {@link planHeadLines} answers: the lines the plan head shows once, and what each slice row keeps. */
export interface PlanHeadLines {
  /** The lines that move to the plan head, the note before the consequence. */
  head: string[];
  /** Each slice row's kept lines, in the input's order; a moved line reads `null`. */
  rows: SliceLines[];
}

/** The one text of a kind that two or more rows share, or `null` where none does or two different ones do. */
const sharedLine = (lines: readonly (string | null)[]): string | null => {
  const counts = new Map<string, number>();
  for (const line of lines) if (line !== null) counts.set(line, (counts.get(line) ?? 0) + 1);
  const [only, ...more] = [...counts].filter(([, n]) => n >= 2).map(([line]) => line);
  return only !== undefined && more.length === 0 ? only : null;
};

/**
 * Decides which slice lines of one Delivery plan block the plan head says once.
 *
 * Each kind, note and consequence, is read on its own. A line whose exact text appears on two or more slice rows
 * moves to `head` once and leaves every row that carried it. Where two different lines of one kind each appear on
 * two or more rows, neither moves. A line on one row only stays on that row. A block with fewer than two slice rows
 * moves nothing. Lines compare as text: no case folding, no prefix match. A `null` line is no line and never counts.
 *
 * @param rows - each slice row's note and You consequence, as the rows would render them.
 * @returns the head lines and each row's kept lines, in the input's order.
 */
export const planHeadLines = (rows: readonly SliceLines[]): PlanHeadLines => {
  if (rows.length < 2) return { head: [], rows: rows.map((r) => ({ ...r })) };
  const note = sharedLine(rows.map((r) => r.note));
  const consequence = sharedLine(rows.map((r) => r.consequence));
  return {
    head: [note, consequence].filter((line): line is string => line !== null),
    rows: rows.map((r) => ({
      note: note !== null && r.note === note ? null : r.note,
      consequence: consequence !== null && r.consequence === consequence ? null : r.consequence,
    })),
  };
};

/**
 * The head lines a plan head row adds to its own You consequence: every line of `head` whose text differs from `own`.
 *
 * @param head - the `head` that {@link planHeadLines} answered for the block.
 * @param own - the consequence the plan head row already shows; `null` where it shows none.
 * @returns the lines to add, in `head`'s order.
 */
export const planHeadAdds = (head: readonly string[], own: string | null): string[] => head.filter((line) => line !== own);
