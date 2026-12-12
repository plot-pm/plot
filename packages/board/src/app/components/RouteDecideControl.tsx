import { useContext, useState } from 'react';
import { routeDecideAction, type RouteDecideControl as Control } from '@plot-pm/domain/rules/route-decide-action';
import type { AgentRow } from '../../contract/schema.ts';
import { ACTION_TIMEOUT_MS } from '../lib/bounded-fetch.ts';
import { boardUrl } from '../lib/board-path.ts';
import { blockedControl, WriteBlock } from '../lib/offline-copy.ts';
import { AmendReadingsContext } from './AmendControls.tsx';

/** The props of {@link RouteDecideControl}. */
export interface RouteDecideControlProps {
  /** The Delivery row: its PR, its `nobody` hold and its `routeDecide` facts. */
  row: Pick<AgentRow, 'pr' | 'nobody' | 'routeDecide'>;
  /** Whether the board runs under `PLOT_UNATTENDED=1`; the app reads it from {@link AmendReadingsContext}. */
  unattended?: boolean;
  /** Injected by tests; the browser's `fetch` in the app. */
  fetcher?: typeof fetch;
}

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'failed'; message: string };

/**
 * The Accept and Send to fixer controls of one Delivery row held as `route-next-sprint`.
 *
 * `routeDecideAction` decides whether each button acts and the reason it names; both buttons always show. A click
 * posts `POST /api/route-decide {pr, sha, decision}`, and a refusal's `detail` shows beside the buttons.
 */
export const RouteDecideControl = ({ row, unattended, fetcher = fetch }: RouteDecideControlProps) => {
  const readings = useContext(AmendReadingsContext);
  const block = useContext(WriteBlock);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const pr = row.pr?.number;
  const head = row.pr?.headSha ?? '';
  const held = row.nobody?.cause === 'route-next-sprint' && pr !== undefined && head !== '' && row.nobody.head === head;
  const actions = routeDecideAction({
    unattended: unattended ?? readings.unattended,
    busy: state.kind === 'sending',
    held,
    ...row.routeDecide,
  });

  const send = async (decision: 'accept' | 'fixer') => {
    setState({ kind: 'sending' });
    try {
      const res = await fetcher(boardUrl('/api/route-decide'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pr, sha: head, decision }),
        signal: AbortSignal.timeout(ACTION_TIMEOUT_MS),
      });
      const answer = (await res.json()) as { ok?: boolean; reason?: string; detail?: string; error?: string };
      if (res.ok && answer.ok === true) setState({ kind: 'idle' });
      else setState({ kind: 'failed', message: answer.detail ?? answer.reason ?? answer.error ?? `HTTP ${res.status}` });
    } catch (e) {
      setState({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const button = (decision: 'accept' | 'fixer', label: string, control: Control) => (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1">
      <button
        type="button"
        data-route-decide-button={decision}
        onClick={() => { if (control.enabled) void send(decision); }}
        disabled={!control.enabled}
        title={control.reason ?? undefined}
        aria-label={`${label} PR #${pr ?? ''}`}
        className="text-xs font-medium text-sky-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40 dark:text-sky-400"
      >
        {label}
      </button>
      {control.reason !== null && <span data-route-decide-disabled={decision} className="text-slate-400">{control.reason}</span>}
    </span>
  );

  return (
    <span data-route-decide="" className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 break-words">
      {button('accept', 'Accept', blockedControl(actions.accept, block))}
      {button('fixer', 'Send to fixer', blockedControl(actions.fixer, block))}
      {state.kind === 'failed' && <span data-route-decide-failed className="min-w-0 break-words text-rose-600 dark:text-rose-400">{state.message}</span>}
    </span>
  );
};
