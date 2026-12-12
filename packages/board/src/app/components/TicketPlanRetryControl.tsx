import { useContext, useState } from 'react';
import { ticketPlanRetryAction } from '@plot-pm/domain/rules/ticket-plan-retry-action';
import type { AgentRow } from '../../contract/schema.ts';
import { ACTION_TIMEOUT_MS } from '../lib/bounded-fetch.ts';
import { boardUrl } from '../lib/board-path.ts';
import { blockedControl, WriteBlock } from '../lib/offline-copy.ts';
import { AmendReadingsContext } from './AmendControls.tsx';

/** The props of {@link TicketPlanRetryControl}. */
export interface TicketPlanRetryControlProps {
  /** The Delivery row: its PR and its `ticketPlanRetry` facts. */
  row: Pick<AgentRow, 'pr' | 'ticketPlanRetry'>;
  /** Whether the board runs under `PLOT_UNATTENDED=1`; the app reads it from {@link AmendReadingsContext}. */
  unattended?: boolean;
  /** Injected by tests; the browser's `fetch` in the app. */
  fetcher?: typeof fetch;
}

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'failed'; message: string };

/**
 * The Retry control of one Delivery row held as `ticket-plan-missing`.
 *
 * `ticketPlanRetryAction` decides whether the button acts and the reason it names; the button always shows. A click
 * posts `POST /api/ticket-plan-retry {key}`, and a refusal's `detail` shows beside the button.
 */
export const TicketPlanRetryControl = ({ row, unattended, fetcher = fetch }: TicketPlanRetryControlProps) => {
  const readings = useContext(AmendReadingsContext);
  const block = useContext(WriteBlock);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const key = row.ticketPlanRetry?.key;
  const control = blockedControl(ticketPlanRetryAction({
    unattended: unattended ?? readings.unattended,
    busy: state.kind === 'sending',
    ...row.ticketPlanRetry,
  }), block);

  const send = async () => {
    setState({ kind: 'sending' });
    try {
      const res = await fetcher(boardUrl('/api/ticket-plan-retry'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
        signal: AbortSignal.timeout(ACTION_TIMEOUT_MS),
      });
      const answer = (await res.json()) as { ok?: boolean; reason?: string; detail?: string; error?: string };
      if (res.ok && answer.ok === true) setState({ kind: 'idle' });
      else setState({ kind: 'failed', message: answer.detail ?? answer.reason ?? answer.error ?? `HTTP ${res.status}` });
    } catch (e) {
      setState({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <span data-ticket-plan-retry="" className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 break-words">
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1">
        <button
          type="button"
          data-ticket-plan-retry-button=""
          onClick={() => { if (control.enabled) void send(); }}
          disabled={!control.enabled}
          title={control.reason ?? undefined}
          aria-label={`Retry the plan run of ticket ${key ?? ''} for PR #${row.pr?.number ?? ''}`}
          className="text-xs font-medium text-sky-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40 dark:text-sky-400"
        >
          Retry
        </button>
        {control.reason !== null && <span data-ticket-plan-retry-disabled="" className="min-w-0 break-words text-slate-400">{control.reason}</span>}
      </span>
      {state.kind === 'failed' && <span data-ticket-plan-retry-failed="" className="min-w-0 break-words text-rose-600 dark:text-rose-400">{state.message}</span>}
    </span>
  );
};
