import { useContext, useState } from 'react';
import { ACTION_TIMEOUT_MS } from '../lib/bounded-fetch.ts';
import { boardUrl } from '../lib/board-path.ts';
import { WriteBlock } from '../lib/offline-copy.ts';
import { useReasonTooltip } from './ui/reason-tooltip.tsx';

/**
 * *Delete branch* — deletes the remote ref of a loose branch.
 *
 * Calls `POST /api/loose-delete`, which refuses a protected, named, held or claimed
 * branch, an open PR, a merged PR, an unpushed commit and a reading that does not
 * answer, pins the tip at `refs/plot/reaped/<branch>/<sha>`
 * and only then deletes. A refusal's `detail` is shown as the reason, and the ref is
 * untouched.
 *
 * Arm on the first click, act on the second: the act deletes a remote ref.
 */
export interface LooseDeleteButtonProps {
  /** The branch to delete — the POST body's `branch`. */
  branch: string;
  /** Injected by tests; the browser's `fetch` in the app. */
  fetcher?: typeof fetch;
  /** The idle label; `Delete branch` by default. */
  label?: string;
  /** The sentence shown while the button waits for its confirming click. */
  confirmText?: string;
}

type State =
  | { kind: 'idle' }
  | { kind: 'armed' }
  | { kind: 'running' }
  | { kind: 'deleted'; restore: string }
  | { kind: 'failed'; message: string };

export const LooseDeleteButton = ({ branch, fetcher = fetch, label: idle = 'Delete branch', confirmText }: LooseDeleteButtonProps) => {
  const [state, setState] = useState<State>({ kind: 'idle' });
  // The offline reason, while the page shows the service worker's copy.
  const block = useContext(WriteBlock);
  const tip = useReasonTooltip(block);

  const remove = async () => {
    setState({ kind: 'running' });
    try {
      const res = await fetcher(boardUrl('/api/loose-delete'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch }),
        signal: AbortSignal.timeout(ACTION_TIMEOUT_MS),
      });
      const body = (await res.json()) as { ok?: boolean; pin?: string; detail?: string; error?: string };
      if (res.ok && body.ok) setState({ kind: 'deleted', restore: `git branch ${branch} ${body.pin ?? ''}`.trim() });
      else setState({ kind: 'failed', message: body.detail ?? body.error ?? `HTTP ${res.status}` });
    } catch (e) {
      setState({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const onClick = () => {
    if (block !== null) {
      tip.show();
      return;
    }
    if (state.kind === 'running' || state.kind === 'deleted') return;
    if (state.kind === 'armed') void remove();
    else setState({ kind: 'armed' });
  };

  const label =
    state.kind === 'running' ? 'deleting…'
      : state.kind === 'armed' ? 'Confirm delete'
        : state.kind === 'deleted' ? 'Deleted'
          : idle;

  return (
    <>
      {state.kind === 'armed' && confirmText !== undefined && (
        <span data-loose-delete-confirm className="mr-2 block text-xs">{confirmText}</span>
      )}
      <span {...tip.wrapperProps}>
        <button
          {...tip.triggerProps}
          aria-disabled={block !== null || undefined}
          type="button"
          data-loose-delete
          onClick={onClick}
          disabled={state.kind === 'running' || state.kind === 'deleted'}
          aria-label={`Delete the branch ${branch}`}
          className={`text-xs font-medium text-rose-600 hover:underline disabled:opacity-40 dark:text-rose-400${block !== null ? ' cursor-not-allowed opacity-40' : ''}`}
        >
          {label}
        </button>
        {tip.tooltip}
      </span>
      {state.kind === 'deleted' && (
        <span data-loose-delete-done className="ml-2 font-mono text-xs text-emerald-700 dark:text-emerald-400">
          {state.restore}
        </span>
      )}
      {state.kind === 'failed' && (
        <span data-loose-delete-failed className="ml-2 text-xs text-rose-600 dark:text-rose-400">
          {state.message}
        </span>
      )}
    </>
  );
};
