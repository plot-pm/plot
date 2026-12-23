/**
 * The rows of a plan window's header: the properties a plan declares, each
 * only where the plan declares it.
 *
 * @concept plan-header
 */
import type { PlanState } from '../transitions/plan.ts';
import type { ShapeRead } from './plan-shape.ts';

/** Which property a header row names. */
export type PlanHeaderRowKey = 'path' | 'state' | 'sprint' | 'issues' | 'shape' | 'approver';

/** One row of a plan window's header. */
export interface PlanHeaderRow {
  /** The property the row names. */
  readonly key: PlanHeaderRowKey;
  /** The row's label: `Path`, `State`, `Sprint`, `Issue` or `Issues`, `Shape`, `Approver`. */
  readonly label: string;
  /** The row's value as the header prints it. */
  readonly text: string;
}

/** What {@link planHeaderRows} reads from one plan. */
export interface PlanHeaderInput {
  /** The plan's file path, or the words that name its source; `''` where none. */
  readonly path: string;
  /** The plan's `State:` word; `null` or `none` where it was not read. */
  readonly state: PlanState | null;
  /** The plan's `Sprint:` value; `''` where the plan names no sprint. */
  readonly sprint: string;
  /** The plan's issue keys as printed, `#4317` or `ABC-12`; empty where the plan names none. */
  readonly issues: readonly string[];
  /** The plan's shape read; absent where the card carries no shape. */
  readonly shape?: ShapeRead;
  /** The plan's approver; absent or `''` where the plan records none. */
  readonly approver?: string;
}

const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * Answers the header rows of a plan window in the fixed order Path, State,
 * Sprint, Issue(s), Shape, Approver. A property the plan does not declare
 * gives no row: an empty path, sprint or approver, a `null` or `none` state,
 * no issue, and a shape of `NONE`, `UNKNOWN` or absent.
 *
 * @param input - the plan's declared properties.
 * @returns the rows, in header order. The Issue row is labelled `Issue` for one key and `Issues` for several, which it joins with `, `.
 */
export const planHeaderRows = (input: PlanHeaderInput): readonly PlanHeaderRow[] => {
  const rows: PlanHeaderRow[] = [];
  if (input.path !== '') rows.push({ key: 'path', label: 'Path', text: input.path });
  if (input.state !== null && input.state !== 'none') rows.push({ key: 'state', label: 'State', text: capitalized(input.state) });
  if (input.sprint.trim() !== '') rows.push({ key: 'sprint', label: 'Sprint', text: input.sprint.trim() });
  if (input.issues.length > 0) {
    rows.push({ key: 'issues', label: input.issues.length === 1 ? 'Issue' : 'Issues', text: input.issues.join(', ') });
  }
  if (input.shape !== undefined && input.shape !== 'NONE' && input.shape !== 'UNKNOWN') {
    rows.push({ key: 'shape', label: 'Shape', text: input.shape });
  }
  if (input.approver !== undefined && input.approver !== '') rows.push({ key: 'approver', label: 'Approver', text: input.approver });
  return rows;
};
