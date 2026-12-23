import { useContext, useState } from 'react';
import type { ReleaseUnbooked } from '@plot-pm/domain/rules/release-unbooked';
import type { LastFinish } from '@plot-pm/domain/entities/release-finish-record';
import { REASON_VERB } from '@plot-pm/domain/rules/todo-list';
import { finishReleaseVersion } from '../lib/release-finish.ts';
import { blockedControl, WriteBlock } from '../lib/offline-copy.ts';
import { MARKS_CELL, TUPLE_TRACKS } from './LinkTuple.tsx';

/** The "Book as Released" button of an unbooked release. */
export interface BookReleasedAction {
  label: string;
  /** The version `POST /api/release-finish` receives. */
  version: string;
  enabled: boolean;
  /** Why the button is disabled; `null` where it is enabled. */
  reason: string | null;
}

/**
 * The "Book as Released" button of an unbooked release.
 *
 * @param unbooked - what the release owes.
 * @param pending - a finish request for this release has not answered yet.
 * @returns the button, enabled where a plan is owed, or a sprint is open that no unfinished Must plan holds,
 *   and no request is pending; disabled with `sprint <slug> held open by unfinished Must: <slugs>; close it with
 *   /plot-sprint close` where no plan is owed and Must plans hold the open sprint.
 */
export const bookReleasedAction = (unbooked: ReleaseUnbooked, pending = false): BookReleasedAction => {
  const owes = unbooked.plans.length > 0 || unbooked.sprintOpen !== null;
  const held = unbooked.plans.length === 0 ? unbooked.sprintHeld : null;
  const reason = !owes
    ? 'nothing is owed'
    : held !== null
      ? `sprint ${held.slug} held open by unfinished Must: ${held.musts.join(', ')}; close it with /plot-sprint close`
      : pending
        ? 'booking runs'
        : null;
  return { label: REASON_VERB.unbooked, version: unbooked.version, enabled: reason === null, reason };
};

/**
 * The row of an unbooked release.
 *
 * @param unbooked - what the release owes.
 * @param pending - a finish request for this release has not answered yet.
 * @param lastFinish - the release's last recorded finish, or `null` where none reads.
 * @returns the version, the status `unbooked · <version> · <n> plans`, the names, the button, and
 *   `last finish: <reason>` where the last finish refused.
 */
const unbookedReleaseRow = (unbooked: ReleaseUnbooked, pending: boolean, lastFinish: LastFinish | null) => {
  const n = unbooked.plans.length;
  const sprint =
    unbooked.sprintOpen === null
      ? []
      : [`sprint ${unbooked.sprintOpen} ${unbooked.sprintHeld === null ? 'open' : 'held open'}`];
  const names = [...(n === 0 ? [] : [unbooked.plans.join(', ')]), ...sprint];
  return {
    tone: 'red',
    object: unbooked.version,
    status: `unbooked · ${unbooked.version} · ${n} plan${n === 1 ? '' : 's'}`,
    names: names.length === 0 ? null : names.join(' · '),
    action: bookReleasedAction(unbooked, pending),
    lastFinish: lastFinish !== null && lastFinish.outcome === 'refused' ? `last finish: ${lastFinish.reason}` : null,
  };
};

/**
 * The You › Unblock row of a merged release that still owes its bookings.
 *
 * The row's text and the button's state come from `unbookedReleaseRow`. The
 * button always shows; it is disabled with its reason as the title. A click
 * posts `POST /api/release-finish` and shows the answer, or the refusal's
 * reason, in place under the button. The last recorded finish's refusal shows
 * as `last finish: <reason>` under the status.
 */
export const UnbookedRelease = ({
  unbooked,
  anchor,
  lastFinish = null,
}: {
  unbooked: ReleaseUnbooked;
  anchor: string;
  lastFinish?: LastFinish | null;
}) => {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const block = useContext(WriteBlock);
  const verdict = unbookedReleaseRow(unbooked, busy, lastFinish);
  const row = { ...verdict, action: blockedControl(verdict.action, block) };

  const click = async () => {
    if (!row.action.enabled) return;
    setBusy(true);
    setMessage('');
    try {
      setMessage(await finishReleaseVersion(row.action.version));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li
      key={anchor}
      role="row"
      data-delivery-row=""
      data-unbooked-release={unbooked.version}
      className={`relative flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 delivery-row delivery-row-ruled sm:grid ${TUPLE_TRACKS} sm:items-baseline sm:gap-x-3`}
    >
      <span role="gridcell" className={MARKS_CELL} />
      <span role="gridcell" data-row-cell="kind" className="delivery-kind min-w-0 shrink-0 truncate">release</span>
      <span role="gridcell" data-row-cell="item" className="flex min-w-0 items-baseline gap-1.5 font-medium">{row.object}</span>
      <span role="gridcell" data-row-cell="where" className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400" data-unbooked-names="">
        {row.names ?? ''}
      </span>
      <span role="gridcell" data-row-cell="status" data-tuple-status className="flex min-w-0 items-baseline gap-2 truncate text-xs text-slate-500 dark:text-slate-400">
        {row.status}
        {row.lastFinish !== null && <span data-testid="unbooked-last-finish">{row.lastFinish}</span>}
      </span>
      <span role="gridcell" data-row-cell="by" />
      <span role="gridcell" data-row-cell="age" />
      <span role="gridcell" data-row-cell="do" className="flex min-w-0 flex-col items-end gap-1">
        <button
          type="button"
          data-you-verb={row.tone}
          disabled={!row.action.enabled}
          title={row.action.reason ?? undefined}
          onClick={click}
          data-testid="book-as-released"
        >
          {row.action.label}
        </button>
        {message && <span className="max-w-48 break-words text-right text-xs" data-testid="book-as-released-message">{message}</span>}
      </span>
    </li>
  );
};
