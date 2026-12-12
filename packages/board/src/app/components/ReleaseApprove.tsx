import { useContext, useState } from 'react';
import type { ReleaseApprovable } from '@plot-pm/domain/rules/release-approvable';
import type { AgentRow } from '../../contract/schema.js';
import { approveRelease } from '../lib/release-approve.js';
import { WriteBlock } from '../lib/offline-copy.js';

/**
 * The Release group's "Approve release" button.
 *
 * The button always shows. `button` and `caption` come from `releaseStatusLine`, which also writes
 * the status line, so the button and the line cannot disagree. A disabled button's reason is its
 * title and the visible caption under it.
 * The click runs `approveRelease` over the bound row's own PR number and head: it holds merges,
 * runs the passkey ceremony and approves, and the server re-reads the head before it merges.
 * `onDone` runs after every click, so the group re-reads the passkey.
 */
export const ReleaseApprove = ({ button, caption, row, onDone }: { button: ReleaseApprovable; caption: string | null; row: AgentRow | null; onDone: () => void }) => {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pr = row?.pr ?? null;
  // The offline reason, while the page shows the service worker's copy.
  const block = useContext(WriteBlock);

  const click = async () => {
    if (block !== null || busy || button.state !== 'enabled' || pr === null || pr.headSha === undefined) return;
    const { number, headSha } = pr;
    setBusy(true);
    setMessage('');
    try {
      setMessage(await approveRelease(number, headSha));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      onDone();
    }
  };

  return (
    <span className="flex min-w-0 flex-col items-start gap-1" data-testid="release-approve">
      <button
        type="button"
        disabled={block !== null || button.state === 'disabled' || busy}
        title={block ?? (button.reason || undefined)}
        onClick={click}
        className="delivery-approve"
      >
        Approve release
      </button>
      {block !== null && <span data-release-approve-blocked className="min-w-0 break-words text-xs text-slate-400">{block}</span>}
      {caption !== null && <span data-release-caption className="delivery-text-muted min-w-0 break-words text-xs">{caption}</span>}
      {message && <span className="min-w-0 break-words text-xs" data-testid="release-approve-message">{message}</span>}
    </span>
  );
};
