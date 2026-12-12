import type { RunLogLine } from '../ports/run-log.ts';

/** An ISO-8601 UTC time as `Date.prototype.toISOString` writes it. */
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/**
 * The run-log outcome of a `notified` line: the send status, then the send time.
 *
 * @param status - `sent`, `unaskable` or `failed <code>`.
 * @param sentAt - when the notification was sent, ISO-8601.
 * @returns `<status>: <sentAt>`.
 */
export const encodeNotifiedOutcome = (status: string, sentAt: string): string => `${status}: ${sentAt}`;

/**
 * The send time of a `notified` run-log line.
 *
 * The line's `at` is the idle episode's start; the send time is the outcome's
 * payload after `: `.
 *
 * @param line - one run-log line.
 * @returns the ISO send time, or `null` where the line is not a `notified`
 *   line or its outcome holds no valid ISO time, as every line written with a
 *   bare status does.
 */
export const notifiedSentAt = (line: RunLogLine): string | null => {
  if (line.step !== 'notified') return null;
  const at = line.outcome.indexOf(': ');
  if (at < 0) return null;
  const payload = line.outcome.slice(at + 2);
  if (!ISO_UTC.test(payload) || Number.isNaN(Date.parse(payload))) return null;
  return payload;
};
