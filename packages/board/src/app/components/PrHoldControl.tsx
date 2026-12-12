import { useContext, useState } from 'react';
import { prHoldAction, prHoldRowLine, type PrHoldRowFacts, type PrPersonHold } from '@plot-pm/domain/rules/pr-hold-person';
import { ACTION_TIMEOUT_MS } from '../lib/bounded-fetch.js';
import { boardUrl } from '../lib/board-path.js';
import { blockedControl, WriteBlock } from '../lib/offline-copy.js';

/** The props of {@link PrHoldControl}. */
export interface PrHoldControlProps {
  /** The PR number — the POST body's `pr`. */
  pr: number;
  /** The row's PR facts, from `prHoldFactsOf`. */
  facts: PrHoldRowFacts;
  /** The PR's hold from the board payload, or `null` where nothing holds it. */
  hold: PrPersonHold | null;
  /** Injected by tests; the browser's `fetch` in the app. */
  fetcher?: typeof fetch;
}

type State = { kind: 'idle' } | { kind: 'armed'; reason: string } | { kind: 'sending' } | { kind: 'failed'; message: string };

/**
 * The Hold / Lift control of one PR row: the domain's hold line and one button.
 *
 * `prHoldAction` decides the label and whether the button is enabled, and `prHoldRowLine` decides the line. Hold arms a reason field first and posts `POST /api/pr-hold`; Lift posts `POST /api/pr-hold-lift`. The board's next read shows the new hold, and a refusal's `detail` shows beside the button.
 */
export const PrHoldControl = ({ pr, facts, hold, fetcher = fetch }: PrHoldControlProps) => {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const action = blockedControl(prHoldAction(facts, hold, state.kind === 'sending'), useContext(WriteBlock));
  const line = prHoldRowLine(facts, hold);

  const send = async (path: string, body: Record<string, unknown>) => {
    setState({ kind: 'sending' });
    try {
      const res = await fetcher(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(ACTION_TIMEOUT_MS),
      });
      const answer = (await res.json()) as { ok?: boolean; reason?: string; detail?: string; error?: string };
      if (res.ok && answer.ok === true) setState({ kind: 'idle' });
      else setState({ kind: 'failed', message: answer.detail ?? answer.reason ?? answer.error ?? `HTTP ${res.status}` });
    } catch (e) {
      setState({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const onClick = () => {
    if (!action.enabled) return;
    if (action.control === 'lift') void send(boardUrl('/api/pr-hold-lift'), { pr });
    else if (state.kind === 'armed') void send(boardUrl('/api/pr-hold'), { pr, reason: state.reason });
    else setState({ kind: 'armed', reason: '' });
  };

  const label = action.control === 'hold' && state.kind === 'armed' ? 'Confirm hold' : action.label;

  return (
    <span data-pr-hold={action.control} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 break-words">
      {line !== null && <span data-pr-hold-line className="min-w-0 break-words">{line}</span>}
      {state.kind === 'armed' && (
        <input
          type="text"
          data-pr-hold-reason
          aria-label={`Reason to hold PR #${pr}`}
          placeholder="reason (optional)"
          value={state.reason}
          onChange={(e) => setState({ kind: 'armed', reason: e.target.value })}
          className="min-w-0 max-w-full rounded border border-slate-300 px-1 text-xs dark:border-slate-600 dark:bg-slate-800"
        />
      )}
      <button
        type="button"
        data-pr-hold-button
        onClick={onClick}
        disabled={!action.enabled}
        title={action.reason ?? undefined}
        aria-label={`${label} PR #${pr}`}
        className="text-xs font-medium text-sky-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40 dark:text-sky-400"
      >
        {label}
      </button>
      {action.reason !== null && <span data-pr-hold-disabled className="text-slate-400">{action.reason}</span>}
      {state.kind === 'failed' && <span data-pr-hold-failed className="min-w-0 break-words text-rose-600 dark:text-rose-400">{state.message}</span>}
    </span>
  );
};
