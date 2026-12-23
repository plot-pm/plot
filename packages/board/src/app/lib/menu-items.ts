import type { CardFacts } from '@plot-pm/domain/entities/card-facts';
import { createFromIssueVerdict } from '@plot-pm/domain/rules/create-from-issue';
import { NO_TICKET_ROW_REASON, type ScopeRowMenu } from '@plot-pm/domain/rules/scope-tickets';
import type { DispatchInfo, IssueAnswer, IssueRow } from '../../contract/schema.ts';
import { createPlanRefusal } from './card-presentation.ts';
import { armedLabel as createPlanConfirm } from '../components/CreatePlanButton.tsx';
import { armedLabel as createStoryConfirm } from '../components/CreateStoryButton.tsx';

/** One item of a row's `⋯` menu. */
export interface MenuItem<A extends string = string> {
  action: A;
  label: string;
  /** Whether the item acts on a click; a disabled item stays listed with its `reason`. */
  enabled: boolean;
  /** The missing criterion in words; `null` where the item is enabled. */
  reason: string | null;
  /** The sentence the item shows before it acts; `null` for an item that acts on one click. */
  confirm: string | null;
}

/** A `⋯` menu that lists items. */
export interface ItemsMenuView<A extends string = string> {
  kind: 'items';
  items: MenuItem<A>[];
  /** `enabled` while the list holds an item, `none` for an empty list: the trigger never shows disabled. */
  trigger: 'enabled' | 'none';
}

/**
 * One menu item, enabled where `reason` is `null`.
 *
 * @param action - the item's action.
 * @param label - the item's words.
 * @param reason - the missing criterion; `null` where the item acts.
 * @param confirm - the sentence the item shows before it acts; `null` for one click.
 */
export const menuItem = <A extends string>(action: A, label: string, reason: string | null, confirm: string | null = null): MenuItem<A> =>
  ({ action, label, enabled: reason === null, reason, confirm });

/** The first refusal of `reasons`, or `null` where none refuses. */
export const firstReason = (...reasons: (string | null | undefined | false)[]): string | null =>
  reasons.find((r): r is string => typeof r === 'string' && r !== '') ?? null;

/** The menu of `items`, whose trigger shows only while the list holds an item. */
export const itemsView = <A extends string>(items: MenuItem<A>[]): ItemsMenuView<A> =>
  ({ kind: 'items', items, trigger: items.length > 0 ? 'enabled' : 'none' });

/** The actions a Tickets or scope group row's `⋯` lists. */
export type TicketMenuAction = 'create-plan' | 'create-story' | 'open-issue';

/** The Tickets row's facts. */
export interface TicketMenuFacts {
  kind: 'ticket';
  issue: IssueRow;
  idea: DispatchInfo;
  story: DispatchInfo;
  issueAnswer: IssueAnswer | null;
  /** The ticket's card facts; `undefined` where the row carries none. */
  facts?: CardFacts;
}

/** A scope group row's facts: the arms `scopeTickets` decided, and the Tickets facts its `tickets` arms read. */
export interface ScopeTicketMenuFacts {
  kind: 'scope-ticket';
  /** The ticket's row; `null` for a key-only row, whose Create plan and Create story `menu` disables. */
  issue: IssueRow | null;
  menu: ScopeRowMenu;
  idea: DispatchInfo;
  story: DispatchInfo;
  issueAnswer: IssueAnswer | null;
  facts?: CardFacts;
}

/** The items of a Tickets row: Create plan, Create story and Open on host. */
export const ticketItems = (f: TicketMenuFacts): MenuItem<TicketMenuAction>[] => {
  const verdict = createFromIssueVerdict(f.idea, f.issueAnswer, 'plan');
  const story = createFromIssueVerdict(f.story, f.issueAnswer, 'story');
  const refused = (v: typeof verdict) => (v.kind === 'refused' ? v.reason : null);
  const pending = f.issueAnswer === null ? 'the tracker has not been read yet' : null;
  return [
    menuItem('create-plan', 'Create plan',
      firstReason(refused(verdict), createPlanRefusal(f.facts), pending),
      createPlanConfirm(f.issue)),
    menuItem('create-story', 'Create story', firstReason(refused(story), pending), createStoryConfirm(f.issue)),
    menuItem('open-issue', 'Open on host', f.issue.url === '' ? 'no address' : null),
  ];
};

/**
 * The items of a scope group row: Create plan and Create story by `scopeTickets`' arm, where a `tickets` arm takes
 * the Tickets row's answer, and Open on host at the arm's address.
 */
export const scopeTicketItems = (f: ScopeTicketMenuFacts): MenuItem<TicketMenuAction>[] => {
  const tickets = f.issue === null ? null : ticketItems({ kind: 'ticket', issue: f.issue, idea: f.idea, story: f.story, issueAnswer: f.issueAnswer, facts: f.facts });
  const arm = (action: 'create-plan' | 'create-story', label: string, chosen: ScopeRowMenu['createPlan']): MenuItem<TicketMenuAction> =>
    chosen.kind === 'disabled' || tickets === null
      ? menuItem(action, label, chosen.kind === 'disabled' ? chosen.reason : NO_TICKET_ROW_REASON)
      : tickets.find((i) => i.action === action) as MenuItem<TicketMenuAction>;
  return [
    arm('create-plan', 'Create plan', f.menu.createPlan),
    arm('create-story', 'Create story', f.menu.createStory),
    menuItem('open-issue', 'Open on host', f.menu.openOnHost.reason),
  ];
};
