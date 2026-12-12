import type { FixerAttemptsRecord } from '../entities/fixer-attempts.ts';
import type { RouteDecisionFileReading } from '../entities/route-decision.ts';
import type { TicketRecord, TicketRoute } from '../entities/ticket-record.ts';
import { fixerAttemptsExhausted, fixerReroutedOn } from './fixer-attempts.ts';
import type { ReviewCounts } from './review-verdict.ts';

/** The commit-status context the review writes its verdict under. */
export const REVIEW_STATUS_CONTEXT = 'plot/review';

/** The longest commit-status description the host accepts, in characters. */
const DESCRIPTION_CAP = 140;

/**
 * One PR's ticket record read down to what the arms need, for one head.
 *
 * `pending` holds. `opened` carries the tracker's id and whether this head's
 * findings are already on the ticket.
 */
export type TicketReading =
  | { read: 'unread' }
  | { read: 'record'; ticket: 'none' }
  | { read: 'record'; ticket: 'pending' }
  | { read: 'record'; ticket: 'opened'; id: string; coversHead: boolean };

/**
 * Reads a decoded ticket record for one head.
 *
 * @param record - the decoded record, or `'none'`/`'unreadable'`.
 * @param head - the head SHA being asked about.
 * @returns `unread` for an unreadable record, otherwise the record's state.
 */
export const ticketReading = (record: TicketRecord | 'none' | 'unreadable', head: string): TicketReading => {
  if (record === 'unreadable') return { read: 'unread' };
  if (record === 'none') return { read: 'record', ticket: 'none' };
  if (record.ticket === 'pending') return { read: 'record', ticket: 'pending' };
  return { read: 'record', ticket: 'opened', id: record.id, coversHead: record.heads.includes(head) };
};

/**
 * Why a HIGH on one head may be accepted once a ticket covers the head.
 *
 * `budgetSpent` is true where the PR's HIGH fixer attempts are spent.
 * `personAccepted` is true where a person's `accept` decision names the head.
 * `rerouted` is true where the newest HIGH fixer attempt on the head that
 * carries a reroute rerouted it to `ticket`.
 */
export interface AcceptedReading {
  readonly budgetSpent: boolean;
  readonly personAccepted: boolean;
  readonly rerouted: boolean;
}

/**
 * Builds the accepted reading of one head.
 *
 * @param attempts - the decoded attempts record, or `'none'`/`'unreadable'`;
 *   both read as no attempt spent and no reroute.
 * @param head - the head SHA.
 * @param decision - the route decision file's reading, or `'unaskable'` where
 *   the read failed; an unreadable record and a failed read accept nothing.
 * @returns the reading.
 */
export const acceptedReading = (
  attempts: FixerAttemptsRecord | 'none' | 'unreadable',
  head: string,
  decision: RouteDecisionFileReading | 'unaskable',
): AcceptedReading => ({
  budgetSpent: fixerAttemptsExhausted(attempts, 'high'),
  personAccepted:
    decision !== 'unaskable' &&
    decision.kind === 'record' &&
    head !== '' &&
    decision.record.head === head &&
    decision.record.decision === 'accept',
  rerouted: fixerReroutedOn(attempts, head)?.route === 'ticket',
});

/**
 * Whether an accepted reading accepts the head.
 *
 * @param reading - the head's accepted reading.
 * @returns true where any term of the reading holds.
 */
export const isAccepted = (reading: AcceptedReading): boolean => reading.budgetSpent || reading.personAccepted || reading.rerouted;

/**
 * The `plot/review` state a review's counts earn once a ticket may carry a HIGH.
 *
 * A HIGH is accepted only when the ticket is confirmed AND covers this head
 * AND the accepted reading holds; either alone is not enough.
 *
 * @param counts - the verdict's severity counts.
 * @param ticket - the ticket record read for this head.
 * @param accepted - the head's accepted reading, from {@link acceptedReading}.
 * @returns the state and a description within the host's 140-character cap.
 */
export const reviewStatus = (
  counts: ReviewCounts,
  ticket: TicketReading,
  accepted: AcceptedReading,
): { state: 'success' | 'failure'; description: string } => {
  if (counts.high === 0) return { state: 'success', description: 'no HIGH findings' };
  const base = `${counts.high} HIGH finding${counts.high === 1 ? '' : 's'}`;
  if (isAccepted(accepted) && ticket.read === 'record' && ticket.ticket === 'opened' && ticket.coversHead) {
    return { state: 'success', description: `${base}; ticketed ${ticket.id}`.slice(0, DESCRIPTION_CAP) };
  }
  return { state: 'failure', description: base };
};

/** One head's route on a ticket and the reason it was given. */
export interface TicketHeadRoute {
  readonly route: TicketRoute;
  readonly reason: string;
}

/**
 * The body of a ticket's first issue or of a later head's comment: the same
 * shape as a review's findings comment, so a reader sees the count and the PR
 * without opening it.
 *
 * @param sha - the reviewed head.
 * @param prUrl - the PR's URL.
 * @param counts - the verdict's counts.
 * @param verdictText - the reviewer's verdict text.
 * @param route - the head's route and its reason; where absent, the body has no `Route:` line.
 * @returns the body.
 */
export const ticketFindingsBody = (
  sha: string,
  prUrl: string,
  counts: ReviewCounts,
  verdictText: string,
  route?: TicketHeadRoute,
): string =>
  [
    `The reviewer found HIGH ${counts.high}, MEDIUM ${counts.medium}, LOW ${counts.low} on ${prUrl} at ${sha}.`,
    ...(route === undefined ? [] : [`Route: ${route.route} — ${route.reason}`]),
    '',
    verdictText.trim(),
  ].join('\n');
