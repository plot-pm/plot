import type { FixerAttemptsRecord } from '../entities/fixer-attempts.ts';
import type { TicketRecord } from '../entities/ticket-record.ts';
import { fixerAttemptsExhausted } from './fixer-attempts.ts';
import { ticketReading } from './ticket.ts';

/** What the board knows of one Delivery row when it draws Accept and Send to fixer. */
export interface RouteDecideFacts {
  /** Whether the board runs under `PLOT_UNATTENDED=1`. */
  readonly unattended: boolean;
  /** Whether a route decision request of this PR is in flight. */
  readonly busy: boolean;
  /** Whether the row's PR holds as `route-next-sprint` on its head. */
  readonly held: boolean;
  /** Whether an opened ticket covers the head; absent where the board read no ticket record. */
  readonly ticketCovers?: boolean;
  /** Whether the PR's HIGH fixer budget is spent; absent where the board read no attempts record. */
  readonly budgetSpent?: boolean;
}

/** Whether one route decision control acts, and why not. */
export interface RouteDecideControl {
  readonly enabled: boolean;
  /** `null` where the control acts; otherwise the refusal it names. */
  readonly reason: string | null;
}

/** Both route decision controls of one row. */
export interface RouteDecideActions {
  readonly accept: RouteDecideControl;
  readonly fixer: RouteDecideControl;
}

const off = (reason: string): RouteDecideControl => ({ enabled: false, reason });
const on: RouteDecideControl = { enabled: true, reason: null };

/**
 * Whether the Accept and Send to fixer controls of one Delivery row act. Neither hides.
 *
 * Follows `routeDecide`'s refusals: `unattended`, then `sending` while a
 * request is in flight, then `not-held` for both where the row does not hold
 * as `route-next-sprint`. Accept then refuses `ticket-not-covering` where no
 * ticket covers the head; Send to fixer refuses `budget-spent` where the HIGH
 * budget is spent. A fact the board did not read disables its control with
 * `unread`.
 *
 * @param facts - the board's facts of the row.
 * @returns both controls, each enabled with `reason: null` or disabled with the first reason that holds.
 */
export const routeDecideAction = (facts: RouteDecideFacts): RouteDecideActions => {
  if (facts.unattended) return { accept: off('unattended'), fixer: off('unattended') };
  if (facts.busy) return { accept: off('sending'), fixer: off('sending') };
  if (!facts.held) return { accept: off('not-held'), fixer: off('not-held') };
  const accept =
    facts.ticketCovers === undefined ? off('unread') : facts.ticketCovers ? on : off('ticket-not-covering');
  const fixer = facts.budgetSpent === undefined ? off('unread') : facts.budgetSpent ? off('budget-spent') : on;
  return { accept, fixer };
};

/** The two row facts {@link routeDecideRowFacts} derives. */
export type RouteDecideRowFacts = Pick<RouteDecideFacts, 'ticketCovers' | 'budgetSpent'>;

/**
 * The ticket and budget facts of one held row, from the PR's two records.
 *
 * @param ticket - the decoded ticket record, `'none'`, `'unreadable'`, or `null` where the read failed.
 * @param attempts - the decoded fixer attempts record, `'none'`, `'unreadable'`, or `null` where the read failed.
 * @param head - the PR's head SHA.
 * @returns `ticketCovers`, true where an opened ticket covers the head; `budgetSpent`, true where the HIGH
 *   fixer attempts are spent. A fact whose record failed or does not read is absent.
 */
export const routeDecideRowFacts = (
  ticket: TicketRecord | 'none' | 'unreadable' | null,
  attempts: FixerAttemptsRecord | 'none' | 'unreadable' | null,
  head: string,
): RouteDecideRowFacts => {
  const facts: { ticketCovers?: boolean; budgetSpent?: boolean } = {};
  if (ticket !== null) {
    const read = ticketReading(ticket, head);
    if (read.read === 'record') facts.ticketCovers = read.ticket === 'opened' && read.coversHead;
  }
  if (attempts !== null && attempts !== 'unreadable') facts.budgetSpent = fixerAttemptsExhausted(attempts, 'high');
  return facts;
};
