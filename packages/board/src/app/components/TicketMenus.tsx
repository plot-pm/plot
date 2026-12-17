import type { ReactNode } from 'react';
import type { CardFacts } from '@plot-pm/domain/entities/card-facts';
import type { ScopeRowMenu } from '@plot-pm/domain/rules/scope-tickets';
import type { DispatchInfo, IssueAnswer, IssueRow } from '../../contract/schema.ts';
import { createPlanRefusal } from '../lib/card-presentation.ts';
import { boardUrl } from '../lib/board-path.ts';
import { itemsView, scopeTicketItems, ticketItems, type MenuItem, type TicketMenuAction } from '../lib/menu-items.ts';
import { CreatePlanButton } from './CreatePlanButton.tsx';
import { CreateStoryButton } from './CreateStoryButton.tsx';
import { ITEM_LINK, ItemMenu } from './ItemMenu.tsx';

/**
 * A ticket's actions, behind the SAME three-dot menu every other row wears.
 *
 * **The ticket kind, brought under the one grammar.** Until now the issue row
 * rendered `Create plan` inline while every branch and plan row put its actions
 * in `⋯` — the split `one-place-for-what-a-row-can-do` closed for the fleet
 * rows, reaching the one row it had not. The reader learns one place to look,
 * whatever the row is.
 *
 * Three items, the kind's own:
 *   - **Create plan** — the working action, `CreatePlanButton` verbatim, with
 *     its own refusals (a host that cannot be asked, a lookup that broke).
 *   - **Create story** — the working twin of *Create plan*, `CreateStoryButton`
 *     verbatim, with its own refusals (the binding, a host that cannot be asked)
 *     and the route's own for what only the repo knows: an unset `Story command`,
 *     or several declared story homes. It was offered-and-always-refused until
 *     2026-08-27, on a ground the skill it named contradicts.
 *   - **Open on host** — navigation to `issue.url`, no guard and no fetch, the
 *     same shape the fleet row's Open takes.
 *
 * The menu is ALWAYS present on a ticket: `Create story` and `Open` are there
 * whatever the binding, so a ticket row is never menuless — the motivating
 * defect, closed for this kind too.
 *
 * **It also frees the age column.** *Create plan* sat in the `1.25rem` menu
 * track — a slot sized for a glyph — so its text overflowed left across the
 * `2.5rem` age cell, and the issue rows read `1d`/`Create plan` overlapping. A
 * `⋯` fits the track it was given, and the menu floats absolutely over the grid
 * rather than in it, so the age beside it renders alone.
 */
export const IssueRowActions = (
  { issue, idea, story, issueAnswer, facts }:
  { issue: IssueRow; idea: DispatchInfo; story: DispatchInfo; issueAnswer: IssueAnswer | null; facts?: CardFacts },
) => {
  const view = itemsView(ticketItems({ kind: 'ticket', issue, idea, story, issueAnswer, facts }));
  const render = (item: MenuItem<TicketMenuAction>): ReactNode => {
    switch (item.action) {
      case 'create-plan':
        return <CreatePlanButton issue={issue} idea={idea} issueAnswer={issueAnswer} factsRefusal={createPlanRefusal(facts)} />;
      case 'create-story':
        return <CreateStoryButton issue={issue} story={story} issueAnswer={issueAnswer} />;
      case 'open-issue':
        return (
          <a href={boardUrl(issue.url)} target="_blank" rel="noreferrer" data-issue-open aria-label={`Open issue #${issue.number} on the host`} className={ITEM_LINK}>
            {item.label}
          </a>
        );
      default:
        return null;
    }
  };
  return (
    <ItemMenu
      view={view}
      trigger={{ 'data-issue-actions': String(issue.number), label: `Actions for issue #${issue.number}` }}
      render={render}
    />
  );
};

/**
 * The `⋯` menu of a Delivered by the sprint or Found during the sprint row.
 *
 * `scopeTicketItems` decides each item from the `menu` arms `scopeTickets` answered; a
 * `tickets` arm renders the Tickets row's own button.
 */
export const ScopeTicketActions = (
  { ticketKey, issue, menu, idea, story, issueAnswer, facts }:
  { ticketKey: string; issue: IssueRow | null; menu: ScopeRowMenu; idea: DispatchInfo; story: DispatchInfo; issueAnswer: IssueAnswer | null; facts?: CardFacts },
) => {
  const view = itemsView(scopeTicketItems({ kind: 'scope-ticket', issue, menu, idea, story, issueAnswer, facts }));
  const render = (item: MenuItem<TicketMenuAction>): ReactNode => {
    switch (item.action) {
      case 'create-plan':
        return issue === null ? null : <CreatePlanButton issue={issue} idea={idea} issueAnswer={issueAnswer} factsRefusal={createPlanRefusal(facts)} />;
      case 'create-story':
        return issue === null ? null : <CreateStoryButton issue={issue} story={story} issueAnswer={issueAnswer} />;
      case 'open-issue':
        return (
          <a href={boardUrl(menu.openOnHost.href)} target="_blank" rel="noreferrer" data-issue-open aria-label={`Open issue #${ticketKey} on the host`} className={ITEM_LINK}>
            {item.label}
          </a>
        );
      default:
        return null;
    }
  };
  return <ItemMenu view={view} trigger={{ 'data-scope-ticket-actions': ticketKey, label: `Actions for issue #${ticketKey}` }} render={render} />;
};
