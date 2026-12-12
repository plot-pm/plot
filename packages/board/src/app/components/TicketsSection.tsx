import { ticketsSection, TICKETS_ANCHOR, trackerReading } from '@plot-pm/domain';
import type { ReactNode } from 'react';
import type { DispatchInfo, IssueAbsenceKind, IssueAnswer, IssueRow } from '../../contract/schema.ts';
import type { CardFacts } from '@plot-pm/domain/entities/card-facts';
import { artifactTuple, tupleAgeText } from '../lib/tuple-row.ts';
import { IssueRowActions } from '../lib/agent-rows/menus.tsx';
import { headerControl, SectionEmptyFrame, SectionEmptyMark, SectionHead } from './SectionHead.tsx';
import { LinkTupleView } from './TupleRow.tsx';
import { ticketAnchor } from '../lib/agent-rows/delivery-view.ts';
import { sectionEmptyKind, type EmptyScope } from '../lib/agent-rows/section-empty.ts';
import type { DeliveryMine } from '@plot-pm/domain';

/** The hooks a Tickets row's ticket segment carries, the same on an anchor and on text. */
const TICKET_CONTROLS = [{ extraAttr: { link: { 'data-issue-link': '', 'data-issue-number': '' }, text: { 'data-issue-number': '' } } }];

/** The button class of a fold control: a link-looking button that stays in the tab order. */
const FOLD_CLASS = 'delivery-text-link';

/** The four tracks of a ticket row from 640 px — Kind, Ticket, Age, and the `⋯` last at `--delivery-menu-track`; below that the cells stack. */
const ROW_COLUMNS = 'grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem_var(--delivery-menu-track)] max-sm:grid-cols-1';

export interface TicketsSectionViewProps {
  issueAnswer: IssueAnswer | null | undefined;
  /** The kind of absence behind an `unsupported` answer (`Fleet.issueAbsenceKind`); absent reads as a bare `unsupported`. */
  trackerAbsence?: IssueAbsenceKind | null;
  /** The open, unplanned tickets assigned to the reader, newest first. */
  assigned: readonly IssueRow[];
  /** The open, unplanned tickets of nobody or of someone else, newest first. */
  others: readonly IssueRow[];
  /** `waiting.unassigned`; `null` where the read carries none. */
  unassigned: number | null;
  /** `waiting.hidden`; `0` where the read holds nothing back. */
  hidden: number;
  showAll: boolean;
  onToggleShowAll: () => void;
  /** The host's hidden-ticket sentence and the reader-match notice, where `waitingView` reports them. */
  hiddenSentence: string | null;
  notice: string | null;
  /** The sentence naming why the tracker gave no tickets; `''` where it answered. */
  absence: string;
  idea: DispatchInfo;
  /** Whether this board creates stories, and why not. */
  story: DispatchInfo;
  /** Each ticket's card facts, keyed by its number; a ticket with none has no entry. */
  facts?: ReadonlyMap<string, CardFacts>;
  /** Whether the section is folded to its header line. */
  folded: boolean;
  /** The header's summary while the section is folded; without one, a folded empty section shows its mark. */
  summary?: ReactNode;
  onToggleFold: () => void;
  /** Whether the rows behind `… n more · show` show; the Delivery tab holds it, so a jump can open it. */
  foldOpen: boolean;
  onToggleFoldOpen: () => void;
  /** The filters the empty frame names: the scope, the Mine mode, the tickets Mine hides and the setters. */
  filters?: TicketsFilters;
  /** The Delivered by the sprint and Found during the sprint groups, shown after the tickets no plan names whatever their state. */
  groups?: ReactNode;
}

interface TicketsFilters {
  scope: EmptyScope;
  mine: DeliveryMine;
  mineHidden: number;
  onMine?: () => void;
  onScopeOff?: () => void;
}

const NO_FILTERS: TicketsFilters = { scope: { kind: 'release', sprints: [] }, mine: 'off', mineHidden: 0 };

/**
 * The Delivery tab's Tickets section: the tickets no plan names, each with its `⋯` menu last, then the scope groups.
 *
 * Every count, fold and refusal is the domain's (`ticketsSection`, `rowMenuOf`);
 * this component renders them. The section carries the `tickets` anchor that the
 * Delivery tab's triage links scroll to.
 */
export function TicketsSectionView(props: TicketsSectionViewProps) {
  const { idea, story, issueAnswer = null, foldOpen } = props;
  const section = ticketsSection<IssueRow>({
    answer: trackerReading(issueAnswer, props.trackerAbsence),
    assigned: props.assigned,
    others: props.others,
    unassigned: props.unassigned,
    hidden: props.hidden,
    showAll: props.showAll,
    foldOpen,
  });
  const filters = props.filters ?? NO_FILTERS;
  const empty = sectionEmptyKind({
    section: 'tickets',
    state: section.state,
    count: section.rows.length,
    note: section.state === 'failed' && props.absence !== '' ? props.absence : null,
    absence: (section.state === 'unsupported' || section.state === 'no-tracker') && props.absence !== '' ? props.absence : null,
    scope: filters.scope,
    mine: filters.mine,
    hidden: filters.mineHidden,
  });
  return (
    <section id={TICKETS_ANCHOR} data-section="tickets" data-tickets-state={section.state} className="delivery-card space-y-2">
      <SectionHead
        section="tickets"
        label="Tickets"
        folded={props.folded}
        onToggle={props.onToggleFold}
        summary={!props.folded ? null : props.summary ?? (empty !== null ? <SectionEmptyMark empty={empty} /> : null)}
      >
        <h2 data-delivery-section="tickets" className="delivery-title flex items-baseline gap-1">
          Tickets
        </h2>
        {section.state === 'rows' && (
          <p data-tickets-header className="delivery-counts gap-x-1">
            <span>{section.header}</span>
            {section.showAllControl && (
              <>
                <span aria-hidden>·</span>
                <button
                  type="button"
                  {...headerControl}
                  data-tickets-show-all
                  aria-expanded={props.showAll}
                  onClick={(e) => { e.stopPropagation(); props.onToggleShowAll(); }}
                  className={FOLD_CLASS}
                >
                  show all
                </button>
              </>
            )}
          </p>
        )}
      </SectionHead>
      {props.folded ? null : empty !== null ? (
        <>
          {section.state === 'rows' && props.notice !== null && <p data-waiting-notice className="delivery-text-muted px-3 text-xs">{props.notice}</p>}
          {section.state === 'rows' && props.hiddenSentence !== null && <p data-waiting-hidden-text className="delivery-text-muted px-3 text-xs">{props.hiddenSentence}</p>}
          <SectionEmptyFrame
            section="tickets"
            empty={empty}
            onMine={filters.onMine}
            onScopeOff={filters.onScopeOff}
            attrs={section.state === 'rows' ? {} : { 'data-tickets-absent': section.state }}
            noteAttrs={section.state === 'failed' ? { 'data-issue-error': '' } : section.state === 'unsupported' || section.state === 'no-tracker' ? { 'data-issue-absence': '' } : {}}
          />
        </>
      ) : (
        <>
          {props.notice !== null && <p data-waiting-notice className="delivery-text-muted px-3 text-xs">{props.notice}</p>}
          {props.hiddenSentence !== null && <p data-waiting-hidden-text className="delivery-text-muted px-3 text-xs">{props.hiddenSentence}</p>}
          <ul role="grid" aria-label="Tickets" className="delivery-grid">
            <li role="row" className="hidden sm:grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem_var(--delivery-menu-track)] gap-x-3 px-3 delivery-thead">
              <span role="columnheader">Kind</span>
              <span role="columnheader">Ticket</span>
              <span role="columnheader">Age</span>
              <span role="columnheader">Do</span>
            </li>
            {section.rows.map((issue) => (
              <li
                key={issue.number}
                id={ticketAnchor(issue.number)}
                role="row"
                data-issue-row={issue.number}
                className={`${ROW_COLUMNS} delivery-row delivery-row-ruled items-baseline gap-x-3 px-3`}
              >
                <span role="gridcell" className="delivery-kind">Ticket</span>
                <span role="gridcell" className="flex min-w-0 items-center gap-1.5" title={`${issue.number}: ${issue.title}`}>
                  <LinkTupleView segments={artifactTuple({ what: 'ticket', label: `${issue.number}`, href: issue.url }, () => undefined)} controls={TICKET_CONTROLS} />
                  <span className="delivery-truncate">{issue.title}</span>
                </span>
                <span role="gridcell" className="delivery-text-muted sm:text-right">
                  {issue.ageMinutes === null ? '' : tupleAgeText(issue.ageMinutes)}
                </span>
                <span role="gridcell" data-row-cell="do" className="relative flex w-5 shrink-0 items-center justify-end">
                  <IssueRowActions issue={issue} idea={idea} story={story} issueAnswer={issueAnswer} facts={props.facts?.get(String(issue.number))} />
                </span>
              </li>
            ))}
            {section.foldLabel !== null && (
              <li role="row" className="delivery-row delivery-row-ruled delivery-text-muted px-3">
                <span role="gridcell">
                  <button
                    type="button"
                    data-tickets-fold
                    aria-expanded={foldOpen}
                    onClick={props.onToggleFoldOpen}
                    className={FOLD_CLASS}
                  >
                    {section.foldLabel}
                  </button>
                </span>
              </li>
            )}
          </ul>
        </>
      )}
      {!props.folded && props.groups}
    </section>
  );
}
