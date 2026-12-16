import { useCallback, useContext, useEffect, useState } from 'react';
import type { PasskeyRegistration } from '@plot-pm/domain/rules/passkey-settings';
import {
  releaseViewOf,
  type ReleaseViewAction,
  type ReleaseViewProgress,
  type ReleaseViewReading,
} from '@plot-pm/domain/rules/release-view';
import { approveReleaseView, readReleaseViewReading } from '../lib/release-view.ts';
import { finishReleaseVersion } from '../lib/release-finish.ts';
import { WriteBlock } from '../lib/offline-copy.ts';
import { boardUrl } from '../lib/board-path.ts';
import { useReasonTooltip } from './ui/reason-tooltip.tsx';

/** How often the section asks `GET /api/release-view` again, in milliseconds. */
export const RELEASE_SECTION_POLL_MS = 60_000;

/** One action: the button, and the disabled reason as its title, its reason tooltip and a caption under it. */
const ActionButton = ({ action, block, testId, onClick }: { action: ReleaseViewAction; block: string | null; testId: string; onClick: () => void }) => {
  const reason = block ?? (action.state === 'disabled' ? action.reason : '');
  const tip = useReasonTooltip(reason === '' ? null : reason);
  const inert = reason !== '';
  return (
    <span className="flex min-w-0 max-w-full flex-col items-start gap-1">
      <span {...tip.wrapperProps}>
        <button
          {...tip.triggerProps}
          type="button"
          data-testid={testId}
          aria-disabled={inert || undefined}
          title={reason || undefined}
          onClick={() => (inert ? tip.show() : onClick())}
          className={`rounded-md border border-slate-300 px-3 py-1 text-sm font-medium text-slate-800 dark:border-slate-600 dark:text-slate-100 ${
            inert ? 'cursor-not-allowed opacity-60' : 'hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {action.label}
        </button>
        {tip.tooltip}
      </span>
      {inert && <span data-testid={`${testId}-reason`} className="min-w-0 max-w-full break-words text-xs text-slate-500 dark:text-slate-400">{reason}</span>}
    </span>
  );
};

/**
 * The Planning tab's Release section: the open release PR, the unbooked release, and three actions —
 * approve with the passkey, Book as Released, and the hand merge command.
 *
 * Reads `GET /api/release-view` and no fleet payload. `releaseViewOf` decides every fact, label and
 * reason; the section only renders them. Every control always shows, and a disabled control is
 * `aria-disabled` and carries its reason as its title, its reason tooltip and a caption under it.
 *
 * @param passkey - the registration answer for the page's origin, `null` while unread.
 * @param initial - a reading to start from; the section reads the route where absent.
 */
export const ReleaseSection = ({ passkey, initial }: { passkey: PasskeyRegistration | null; initial?: ReleaseViewReading | null }) => {
  const [reading, setReading] = useState<ReleaseViewReading | null>(initial ?? null);
  const [progress, setProgress] = useState<ReleaseViewProgress>({});
  const [message, setMessage] = useState('');
  const block = useContext(WriteBlock);

  const refresh = useCallback(async () => {
    const next = await readReleaseViewReading();
    if (next !== null) setReading(next);
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), RELEASE_SECTION_POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const view = releaseViewOf(reading, passkey, typeof location === 'undefined' ? undefined : location.origin, progress);

  const run = async (running: 'approve' | 'finish', act: () => Promise<string>) => {
    setProgress({ running });
    setMessage('');
    try {
      setMessage(await act());
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setProgress({});
      void refresh();
    }
  };

  const approve = () => {
    const { pr, sha } = view.approve;
    if (block !== null || view.approve.state !== 'enabled' || pr === undefined || sha === undefined) return;
    void run('approve', () => approveReleaseView(pr, sha));
  };

  const finish = () => {
    const { version } = view.finish;
    if (block !== null || view.finish.state !== 'enabled' || version === undefined) return;
    void run('finish', () => finishReleaseVersion(version));
  };

  return (
    <section
      data-testid="release-section"
      aria-labelledby="release-section-title"
      className="mb-4 min-w-0 max-w-full overflow-hidden rounded-md border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900"
    >
      <h2 id="release-section-title" className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">Release</h2>
      <div className="flex min-w-0 flex-col gap-1 text-sm text-slate-700 dark:text-slate-300">
        <p data-testid="release-section-pr" className="min-w-0 break-words">
          {view.pr.state === 'open' ? (
            <>
              <a href={boardUrl(view.pr.url)} target="_blank" rel="noreferrer" className="font-medium underline">
                #{view.pr.number}
              </a>{' '}
              <span className="break-all">{view.pr.branch}</span>
              {view.pr.head !== '' && <> · <code>{view.pr.head}</code></>} · {view.pr.checks} · {view.pr.review}
            </>
          ) : (
            view.approve.reason
          )}
        </p>
        <p data-testid="release-section-unbooked" className="min-w-0 break-words">
          {view.unbooked.state === 'owed' ? (
            <>
              {view.unbooked.status}
              {view.unbooked.names !== '' && <> · {view.unbooked.names}</>}
            </>
          ) : (
            view.finish.reason
          )}
        </p>
      </div>
      <div className="mt-2 flex min-w-0 flex-wrap items-start gap-3">
        <ActionButton action={view.approve} block={block} testId="release-section-approve" onClick={approve} />
        <ActionButton action={view.finish} block={block} testId="release-section-finish" onClick={finish} />
      </div>
      <div className="mt-2 flex min-w-0 flex-col gap-1 text-xs text-slate-500 dark:text-slate-400">
        <span>{view.merge.label}</span>
        {view.merge.command !== '' && (
          <code data-testid="release-section-merge-command" className="min-w-0 max-w-full break-all rounded bg-slate-100 px-1 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {view.merge.command}
          </code>
        )}
        {view.merge.state === 'disabled' && <span data-testid="release-section-merge-reason" className="min-w-0 break-words">{view.merge.reason}</span>}
      </div>
      {message !== '' && <p data-testid="release-section-message" className="mt-2 min-w-0 break-words text-xs">{message}</p>}
    </section>
  );
};
