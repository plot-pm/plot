import { createContext, useContext, useState } from 'react';
import { amendAction, editHoldAction, editHoldLine, editHoldViewOf, type AmendFacts } from '@plot-pm/domain/rules/amend-action';
import type { AmendPr } from '@plot-pm/domain/rules/amend-target';
import type { EditHold } from '@plot-pm/domain/rules/edit-hold';
import type { AgentRow, RoleRunPayload } from '../../contract/schema.js';
import { ACTION_TIMEOUT_MS } from '../lib/bounded-fetch.js';
import { boardUrl } from '../lib/board-path.js';
import { blockedControl, WriteBlock } from '../lib/offline-copy.js';

/** What the board holds for the amend controls: the fleet rows, the role runs, the edit holds, and the unattended flag. */
export interface AmendReadings {
  /** The fleet rows; empty where the fleet was not read. */
  readonly rows: readonly AgentRow[];
  /** The fleet's reviewer and fixer runs. */
  readonly roleRuns: readonly RoleRunPayload[];
  /** The board payload's edit holds; absent where the board read none. */
  readonly editHolds: readonly EditHold[] | undefined;
  /** Whether the board runs under `PLOT_UNATTENDED=1`. */
  readonly unattended: boolean;
}

/** The readings the amend controls take; the app provides them around the panels and menus. */
export const AmendReadingsContext = createContext<AmendReadings>({ rows: [], roleRuns: [], editHolds: undefined, unattended: false });

/**
 * The pull request of one branch as the amend rule reads it.
 *
 * @param row - the branch's fleet row; `undefined` where the fleet lists no row for it.
 * @returns `unanswerable` for no row, `none` for a row with no PR, `merged` for a merged row, `closed` for a closed PR, and `open` with the head otherwise.
 */
export const amendPrOf = (row: AgentRow | undefined): AmendPr => {
  if (row === undefined) return { kind: 'unanswerable' };
  if (row.pr === null || row.pr === undefined) return { kind: 'none' };
  if (row.state === 'merged') return { kind: 'merged', number: row.pr.number };
  if (row.pr.state === 'closed') return { kind: 'closed', number: row.pr.number };
  return { kind: 'open', number: row.pr.number, head: row.pr.headSha ?? '' };
};

/**
 * The amend facts of one branch.
 *
 * @param readings - the board's readings.
 * @param branch - the branch.
 * @param worker - the worker state word, from the agent panel.
 * @param busy - whether an amend request of this branch is in flight.
 * @returns the facts {@link amendAction} reads. A fixer is in flight where the row says so or where an unstopped fixer run names the PR.
 */
export const amendFactsOf = (readings: AmendReadings, branch: string, worker: string, busy: boolean): AmendFacts => {
  const row = readings.rows.find((r) => r.branch === branch);
  const pr = amendPrOf(row);
  const number = pr.kind === 'open' || pr.kind === 'merged' || pr.kind === 'closed' ? pr.number : undefined;
  const fixerRun = number !== undefined && readings.roleRuns.some((r) => r.role === 'fixer' && r.pr === number && r.stopped === undefined);
  return { unattended: readings.unattended, busy, worker, pr, fixerInFlight: row?.fixerInFlight === true || fixerRun };
};

/** The props of {@link AmendControls}. */
export interface AmendControlsProps {
  branch: string;
  /** The worker state word, from the agent panel. */
  worker: string;
  /** Injected by tests; the app reads {@link AmendReadingsContext}. */
  readings?: AmendReadings;
  /** Injected by tests; the browser's `fetch` in the app. */
  fetcher?: typeof fetch;
}

type Armed = { kind: 'idle' } | { kind: 'amend'; instruction: string } | { kind: 'hold'; reason: string };
type Sent = { kind: 'none' } | { kind: 'sending'; what: 'amend' | 'hold' } | { kind: 'failed'; message: string } | { kind: 'started'; pid: string };

/**
 * Amend and Hold for edit (or Lift edit hold) of one agent.
 *
 * `amendAction` and `editHoldAction` decide each button and its disabled reason, and `editHoldLine` decides the hold line. Both controls always show. Amend arms an instruction field first and posts `POST /api/amend`; Hold for edit arms a reason field and posts `POST /api/edit-hold`; Lift posts `POST /api/edit-hold-lift`. The board's next read shows the new hold, and a refusal's `detail` shows below the buttons.
 */
export const AmendControls = ({ branch, worker, readings, fetcher = fetch }: AmendControlsProps) => {
  const context = useContext(AmendReadingsContext);
  const read = readings ?? context;
  const block = useContext(WriteBlock);
  const [armed, setArmed] = useState<Armed>({ kind: 'idle' });
  const [sent, setSent] = useState<Sent>({ kind: 'none' });
  const amend = blockedControl(amendAction(amendFactsOf(read, branch, worker, sent.kind === 'sending' && sent.what === 'amend')), block);
  const hold = editHoldViewOf(read.editHolds, branch);
  const holdControl = blockedControl(editHoldAction(hold, read.unattended, sent.kind === 'sending' && sent.what === 'hold'), block);
  const line = editHoldLine(hold);

  const send = async (what: 'amend' | 'hold', path: string, body: Record<string, unknown>) => {
    setSent({ kind: 'sending', what });
    try {
      const res = await fetcher(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(ACTION_TIMEOUT_MS),
      });
      const answer = (await res.json()) as { ok?: boolean; pid?: string; reason?: string; detail?: string; error?: string };
      if (res.ok && answer.ok === true) {
        setArmed({ kind: 'idle' });
        setSent(what === 'amend' ? { kind: 'started', pid: answer.pid ?? '' } : { kind: 'none' });
      } else setSent({ kind: 'failed', message: answer.detail ?? answer.reason ?? answer.error ?? `HTTP ${res.status}` });
    } catch (e) {
      setSent({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const onAmend = () => {
    if (!amend.enabled) return;
    if (armed.kind !== 'amend') setArmed({ kind: 'amend', instruction: '' });
    else if (armed.instruction.trim() !== '') void send('amend', boardUrl('/api/amend'), { branch, instruction: armed.instruction });
  };

  const onHold = () => {
    if (!holdControl.enabled) return;
    if (holdControl.control === 'lift') void send('hold', boardUrl('/api/edit-hold-lift'), { branch });
    else if (armed.kind === 'hold') void send('hold', boardUrl('/api/edit-hold'), { branch, reason: armed.reason });
    else setArmed({ kind: 'hold', reason: '' });
  };

  const amendLabel = armed.kind === 'amend' ? 'Send amendment' : 'Amend';
  const amendBlocked = armed.kind === 'amend' && armed.instruction.trim() === '';
  const holdLabel = holdControl.control === 'hold' && armed.kind === 'hold' ? 'Confirm hold' : holdControl.label;
  const button = 'text-xs font-medium text-sky-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40 dark:text-sky-400';

  return (
    <div data-amend-controls className="flex min-w-0 shrink-0 flex-col gap-1 break-words border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
      {line !== null && <span data-edit-hold-line className="min-w-0 break-words">{line}</span>}
      {armed.kind === 'amend' && (
        <textarea
          data-amend-instruction
          aria-label={`Instruction to amend ${branch}`}
          placeholder="what the agent changes on this PR"
          rows={3}
          value={armed.instruction}
          onChange={(e) => setArmed({ kind: 'amend', instruction: e.target.value })}
          className="w-full min-w-0 max-w-full rounded border border-slate-300 px-1 text-xs dark:border-slate-600 dark:bg-slate-800"
        />
      )}
      {armed.kind === 'hold' && (
        <input
          type="text"
          data-edit-hold-reason
          aria-label={`Reason to hold ${branch} for edit`}
          placeholder="reason (optional)"
          value={armed.reason}
          onChange={(e) => setArmed({ kind: 'hold', reason: e.target.value })}
          className="min-w-0 max-w-full rounded border border-slate-300 px-1 text-xs dark:border-slate-600 dark:bg-slate-800"
        />
      )}
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 break-words">
        <button type="button" data-amend-button onClick={onAmend} disabled={!amend.enabled || amendBlocked} title={amend.reason ?? undefined} className={button}>
          {amendLabel}
        </button>
        {amend.reason !== null && <span data-amend-disabled className="min-w-0 break-words text-slate-400">{amend.reason}</span>}
        <button
          type="button"
          data-edit-hold-button={holdControl.control}
          onClick={onHold}
          disabled={!holdControl.enabled}
          title={holdControl.reason ?? undefined}
          className={button}
        >
          {holdLabel}
        </button>
        {holdControl.reason !== null && <span data-edit-hold-disabled className="min-w-0 break-words text-slate-400">{holdControl.reason}</span>}
        {armed.kind !== 'idle' && (
          <button type="button" data-amend-cancel onClick={() => setArmed({ kind: 'idle' })} className={button}>
            Cancel
          </button>
        )}
      </span>
      {sent.kind === 'failed' && <span data-amend-failed className="min-w-0 break-words text-rose-600 dark:text-rose-400">{sent.message}</span>}
      {sent.kind === 'started' && <span data-amend-started className="min-w-0 break-words text-slate-500">amendment started{sent.pid === '' ? '' : ` · pid ${sent.pid}`}</span>}
    </div>
  );
};
