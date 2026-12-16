import type { FixerAttemptsFacts, FixerFindingKind, FixerRerouteFacts } from '../entities/finding-facts.ts';

/** How many fixer attempts a PR may spend before the HIGH goes to a ticket instead. */
export const FIXER_ATTEMPTS_BUDGET = 2;

type AttemptsReading = FixerAttemptsFacts | 'none' | 'unreadable';

/**
 * How many attempts a PR has spent on one kind of finding.
 *
 * An attempt with `start: 'failed'` spent nothing. HIGH, CI-red and conflict
 * attempts count apart. A missing or unreadable record reads as zero.
 *
 * @param record - the decoded record, or `'none'`/`'unreadable'`.
 * @param kind - the finding kind to count.
 * @returns the number of attempts spent; `0` where there is nothing to count.
 */
export const fixerAttemptsSpent = (record: AttemptsReading, kind: FixerFindingKind): number =>
  record === 'none' || record === 'unreadable'
    ? 0
    : record.attempts.filter((attempt) => attempt.start !== 'failed' && attempt.finding.kind === kind).length;

/**
 * Whether a PR has spent its whole fixer budget for one kind of finding.
 *
 * @param record - the decoded record, or `'none'`/`'unreadable'`.
 * @param kind - the finding kind to check.
 * @returns true once {@link fixerAttemptsSpent} reaches {@link FIXER_ATTEMPTS_BUDGET}.
 */
export const fixerAttemptsExhausted = (record: AttemptsReading, kind: FixerFindingKind): boolean =>
  fixerAttemptsSpent(record, kind) >= FIXER_ATTEMPTS_BUDGET;

/**
 * The newest reroute a HIGH fixer attempt on `head` recorded.
 *
 * Only an attempt whose `headSha` is `head` and whose finding is `high` counts.
 *
 * @param record - the decoded record, or `'none'`/`'unreadable'`.
 * @param head - the PR's current head SHA.
 * @returns the reroute of the last such attempt that carries one; `undefined`
 *   for none, an empty `head`, or a missing or unreadable record.
 */
export const fixerReroutedOn = (record: AttemptsReading, head: string): FixerRerouteFacts | undefined => {
  if (record === 'none' || record === 'unreadable' || head === '') return undefined;
  return record.attempts.filter((a) => a.headSha === head && a.finding.kind === 'high' && a.rerouted !== undefined).at(-1)?.rerouted;
};
