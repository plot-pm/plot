import type { MainRunBlockedReading } from '@plot-pm/domain/rules/main-run-blocked';
import { mainRunBlockedRow } from '@plot-pm/domain/rules/main-run-blocked';
import { MARKS_CELL, TUPLE_TRACKS } from './TupleRow.tsx';
import { boardUrl } from '../lib/board-path.ts';

/**
 * The You › Unblock row of the CI run that main's head waits behind.
 *
 * The cells come from `mainRunBlockedRow`. The DO cell is a link to the run,
 * where a person cancels it; the board cancels nothing.
 */
export const MainRunBlocked = ({ reading, anchor }: { reading: MainRunBlockedReading; anchor: string }) => {
  const row = mainRunBlockedRow(reading);
  return (
    <li
      key={anchor}
      role="row"
      data-delivery-row=""
      data-main-run-blocked={reading.run.id}
      className={`relative flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 delivery-row delivery-row-ruled sm:grid ${TUPLE_TRACKS} sm:items-baseline sm:gap-x-3`}
    >
      <span role="gridcell" className={MARKS_CELL} />
      <span role="gridcell" data-row-cell="kind" className="delivery-kind min-w-0 shrink-0 truncate">CI run</span>
      <span role="gridcell" data-row-cell="item" className="min-w-0 truncate font-medium">{row.object}</span>
      <span role="gridcell" data-row-cell="where" className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">{row.where}</span>
      <span role="gridcell" data-row-cell="status" data-tuple-status className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">{row.status}</span>
      <span role="gridcell" data-row-cell="by" />
      <span role="gridcell" data-row-cell="age" className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400" data-testid="main-run-blocked-age">{row.age}</span>
      <span role="gridcell" data-row-cell="do" className="flex min-w-0 flex-col items-end gap-1">
        <a href={boardUrl(row.open.url)} target="_blank" rel="noreferrer" data-you-verb="red" data-testid="main-run-blocked-open">{row.open.label}</a>
      </span>
    </li>
  );
};
