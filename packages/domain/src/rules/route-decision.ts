import type { FixerAttemptsRecord } from '../entities/fixer-attempts.ts';
import type { RouteDecisionFileReading, RouteDecisionWord } from '../entities/route-decision.ts';

type AttemptsReading = FixerAttemptsRecord | 'none' | 'unreadable';

/**
 * A person's route decision read down to what `highArm` needs for one head.
 *
 * `open` names the head and the decision. `none` is a missing record, a record
 * for another head, or a closed `fixer` decision. `unread` is a record that
 * does not read, or a read that failed, and holds.
 */
export type RouteDecisionReading =
  | { readonly read: 'unread' }
  | { readonly read: 'none' }
  | { readonly read: 'open'; readonly head: string; readonly decision: RouteDecisionWord };

/**
 * The started HIGH fixer attempts on one head.
 *
 * An attempt with `start: 'failed'` started no agent and does not count.
 *
 * @param attempts - the decoded attempts record, or `'none'`/`'unreadable'`.
 * @param head - the head SHA.
 * @returns the count; `0` for a missing or unreadable record.
 */
export const highAttemptsOnHead = (attempts: AttemptsReading, head: string): number =>
  attempts === 'none' || attempts === 'unreadable'
    ? 0
    : attempts.attempts.filter((a) => a.headSha === head && a.finding.kind === 'high' && a.start !== 'failed').length;

/**
 * Reads a route decision record for one head.
 *
 * An `accept` decision is open while it names the head. A `fixer` decision is
 * open while it names the head and the head carries no more started HIGH
 * attempts than the record's `attempts`, read as 0 where absent.
 *
 * @param file - the decision file's reading, or `'unaskable'` where the read failed.
 * @param head - the PR's current head SHA.
 * @param attempts - the decoded attempts record, or `'none'`/`'unreadable'`.
 * @returns `unread` for an unreadable record or a failed read; `none` for no
 *   record, a record for another head or a closed decision; otherwise `open`.
 */
export const routeDecisionReading = (
  file: RouteDecisionFileReading | 'unaskable',
  head: string,
  attempts: AttemptsReading,
): RouteDecisionReading => {
  if (file === 'unaskable' || file.kind === 'unreadable') return { read: 'unread' };
  if (file.kind === 'absent') return { read: 'none' };
  const { record } = file;
  if (head === '' || record.head !== head) return { read: 'none' };
  if (record.decision === 'fixer' && highAttemptsOnHead(attempts, head) > (record.attempts ?? 0)) return { read: 'none' };
  return { read: 'open', head: record.head, decision: record.decision };
};
