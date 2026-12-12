// ONE ROW COMPONENT FOR ALL SEVEN KINDS.
//
// The board reached seven kinds of row through three components and two
// competing grid definitions, and the third component — a TICKET — rendered
// through the tracks of a BRANCH: no slice, no worker, no branch, but wearing
// the columns of something it is not, because there was no third grid to give
// it. Three fill sites is how the two grids drifted apart, and a shared grid
// with three fillers would have kept that possible while adding a contract —
// which is why the collapse replaced the three rather than merging their
// grids.
//
// This renders a {@link TupleRow} — six slots, projected from whatever the kind
// is by `src/app/lib/tuple-row.ts`. `Row`, `PlanRow` and `IssueRowView` are
// GONE: the slice that landed this component deleted nothing on purpose, and the
// slice that deleted them moved rendering only, because the shape and the
// projection were already landed and tested.
//
// What the collapse added here is the pass-through set below — `id`, `rowAttr`,
// `highlighted`, `bordered`. Every one of them is a fact about WHERE A ROW SITS
// rather than what it says, which is why none of them reached the tuple: a
// scroll anchor, an arrival ring and a rule between groups are the section's
// business, and the six slots are the row's. They are props rather than
// hardcoded because the three call sites disagree about all four, and a
// component that guessed would be the fourth fill site this slice exists to
// remove.
import { createContext, useContext, type MouseEvent, type ReactNode } from 'react';
import { PlanTicketKeys, TicketHrefContext } from './PlanTicketKeys.tsx';
import type { TierLabel } from '@plot-pm/domain/rules/sprint-tier-groups';
import type { TupleLink, TupleRow as TupleRowData, TupleSegment } from '../lib/tuple-row.ts';
import { splitBranch, KIND_ICON_PATH,
  LINK_ICON_PATH,
  linkTuplesOf,
  workChipSegments,
  statusTone,
} from '../lib/tuple-row.ts';
import type { RowKind } from '../../contract/schema.ts';
import type { ActivityPace } from '../lib/agent-rows/activity.ts';
import { ActivitySlot } from '../lib/agent-rows/marks.tsx';
import { boardUrl } from '../lib/board-path.ts';

/**
 * The tuple's tracks — the marks lane and the Delivery tab's seven columns,
 * KIND, ITEM, WHERE, STATUS, BY, AGE, DO. Slot 3 (the NAME) is floor-and-grow,
 * slot 4 (the links) is the flexible one, and BY takes only the width of what
 * it holds.
 *
 * ```
 * 1.5rem  4.5rem  minmax(12rem,auto)  1fr    8rem    minmax(0rem,auto)  4.5rem  var(--delivery-menu-track)
 * marks   kind    item                where  status  by                 age     do
 * ```
 *
 * DO is the last track in every Delivery grid, so the `⋯` sits at one x in every
 * section. `--delivery-menu-track` (1.25rem, `delivery.css`) is its one width.
 *
 * **Slot 3 is `minmax(12rem, auto)`: 12rem is the floor, and it grows into the
 * slack slot 4 is not using.** The name is the row's most identifying value, and
 * on a plan-group head slot 4 is EMPTY — so a fixed 12rem name track clipped the
 * name while `1fr` absorbed width the name needed. The floor keeps a narrow
 * viewport unchanged (the name track is never below 12rem); the `auto` ceiling
 * lets a long name claim room a branch row's links would otherwise take.
 *
 * **The links track keeps `1fr`.** Slot 4 is still the zero-or-more slot — a PR
 * carries two links and a branch none — and it stays the one track that ABSORBS
 * the slack. Every other slot is bounded by what it holds: a kind is one word, a
 * status is one word, an age is four characters.
 *
 * ## Overridden 2026-08-23: edges no longer line up between rows
 *
 * Each row is its own CSS grid, so `auto` sizes to THAT row's content. A plan
 * head with a 44-char name grows slot 3 wider than a branch row beneath it whose
 * name is short — so the slot-4 edge no longer lines up between a plan head and a
 * branch row. That was the property `agent-rows-line-up` paid to establish, and
 * it is DELIBERATELY given up here. The operator decided on 2026-08-23 that
 * rendering the full name is worth the misalignment: a reader who cannot read the
 * name loses more than a reader whose columns do not align. Do NOT read this as a
 * regression and revert slot 3 to a fixed width to "restore" alignment — the
 * misalignment is the accepted cost of the fix, not an accident of it. (The marks
 * track, slot 1, is still 1.5rem-first and DOES stay aligned; only slots 3+ move.)
 *
 * The fixed tracks — every track but slot 3's grow and slot 4's `1fr` — plus
 * slot 3's 12rem FLOOR total 508 px, and the seven gaps and 24 px of padding add
 * 108, so the grid needs **616 px** before the links track gets a pixel — under
 * the 640 px `sm` breakpoint the rest of the board turns into cards at, with
 * 24 px to spare. `minmax` keeps the floor at 12rem, so the figure is unchanged
 * from the fixed-12rem grid this replaced; a later widening of a floor still has
 * to be checked against it.
 *
 * > These numbers read 496 / 580 / 60 until 2026-08-20, when the collapse gave
 * > the constant a test that computes them. The error was one uncounted GAP:
 * > `84` is five gaps plus padding, correct for six tracks, and this has seven.
 * > It shipped no defect — 604 is still under 640 — but the margin a later
 * > widening would have been checked against was overstated by 24 px, which is
 * > the same failure `ROW_TRACKS` records making and warns is *reassuring*.
 *
 * The MARKS track is 1.5rem and comes first, matching the existing rows, so the
 * activity marks of a tuple row and of a `Row` beside it stay in one vertical
 * line — the one part of `agent-rows-line-up` this change keeps.
 */
/** The verb and the consequence a You row shows in place of its kind word and its status. */
export interface YouLead {
  /** The Do cell: the verb control, in slot 2. */
  verb: ReactNode;
  /** The Waits cell: what the item holds up, in the status slot. */
  consequence: ReactNode;
}

/**
 * The lead of the You row being rendered. A `TupleRowView` inside a provider with a value shows `verb` in slot 2 and
 * `consequence` in the status slot; `null` keeps the kind word and the status.
 */
export const YouLeadContext = createContext<YouLead | null>(null);

/**
 * The tier label of the row being rendered, `tierLabelOf`'s answer for its plan under the sprint filter. A
 * `TupleRowView` inside a provider with a value shows the label beside the item's name; a `secondary` label hides
 * where the row's container is narrower than `delivery.css` allows. `null` shows none.
 */
export const TierLabelContext = createContext<TierLabel | null>(null);

export const TUPLE_TRACKS =
  'grid-cols-[1.5rem_4.5rem_minmax(12rem,auto)_1fr_8rem_minmax(0rem,auto)_4.5rem_var(--delivery-menu-track)]';

/**
 * A WORK ITEMS ROW's tracks, one per `WORK_ITEM_COLUMNS` entry after the marks: item, plan, status, by, age, menu.
 *
 * The item track is the one that gives way (`minmax(6rem, 1fr)`). Inside it the PR+branch chip does not shrink: its
 * branch is elided to `WORK_BRANCH_CHARS` (`WORK_BRANCH_BUDGET_REM`, 12rem) by `workChipSegments`, so the item's name
 * ellipsises first, and the chip ellipsises only where the cell is narrower than the chip. A larger item floor leaves
 * the status track short of 16rem at a 1024 px window, and its column edge then differs per row. The plan track keeps
 * 6rem for the plan name and grows to 12rem. The status track is at least its content (`max-content`), so no
 * pill is cut, and grows to 16rem where the row has room, so rows whose pills fit 16rem keep one column edge.
 */
export const WORK_GRID_TRACKS =
  'grid-cols-[1.5rem_minmax(6rem,1fr)_minmax(6rem,12rem)_minmax(max-content,16rem)_8rem_4.5rem_var(--delivery-menu-track)]';

/**
 * `true` inside the Work items section. A `TupleRowView` inside it lays its cells on `WORK_GRID_TRACKS`: no kind
 * cell, the PR+branch tuples beside the item's name, the plan tuples in their own cell, and the status cell at its
 * content's width.
 */
export const WorkGridContext = createContext(false);

/**
 * A TICKET ROW's tracks: the title gives way, the plan name keeps a floor.
 *
 * Slot 3 of `TUPLE_TRACKS` grows to the name's full width, so a long ticket
 * title took every pixel and left the inferred plan name in slot 4 with none —
 * six rows of nine showed only the plan icon (#1960, 2026-10-17). Here slot 3 is
 * `minmax(8rem, 1fr)` and truncates, and slot 4 is `minmax(6rem, auto)`: 6rem
 * holds about 14 characters of a slug, and the track grows to the full name
 * where the title leaves room.
 *
 * The floors are sized for 640 px, the `sm` breakpoint where rows become grids:
 * 640 − 24 padding − 84 gaps − 316 fixed tracks (24 + 72 + 128 + 20 + 72) leaves
 * 216 px, and 7.5rem + 6rem is 216 px.
 */
export const TICKET_TRACKS =
  'grid-cols-[1.5rem_4.5rem_minmax(7.5rem,1fr)_minmax(6rem,auto)_8rem_minmax(0rem,auto)_4.5rem_var(--delivery-menu-track)]';

/**
 * SLOT 1's CELL — the marks track, and it is declared HERE because the tuple is
 * what renders it.
 *
 * `activity.ts` re-exports it as `ACTIVITY_MARK_PLACE.row`, which is the name
 * the fleet's suites assert on. The ROW owns where its marks sit.
 *
 * Every clause is load-bearing and was paid for:
 *
 *   - **In the flow, not `absolute`.** `sm:absolute sm:left-0` put the mark at
 *     the row's edge — OUTSIDE the section's border, so every mark straddled
 *     the panel edge, and two marks on one row overlapped because absolute
 *     boxes do not make room for each other.
 *   - **`flex-col` with a gap**, so a row carrying several marks stacks them.
 *   - **No padding of its own.** The row already carries `py-2`; a second pair
 *     here made every row as tall as a two-line one — measured, a plain row and
 *     a row with a status line both came out at 60px, which would have made
 *     every alignment assertion hold on the defect too.
 *   - **`self-stretch`** takes the row's full height, so the height comes from
 *     the row's content and never from this cell.
 *   - **`justify-start`, not `justify-center`.** With `self-stretch` the cell is
 *     as tall as the row, and centring inside it floats the mark to the middle
 *     of a row that WRAPPED — measured 2026-08-20, an agent row at 56px against
 *     37px for the others, its activity dot half a line below the name it
 *     belongs to. The docstring defended centring as *"the marks centre against
 *     whatever the row grew to"*, which is right for a row that grew because its
 *     own content is two lines tall and wrong for one whose slot 4 wrapped: the
 *     mark marks the ROW, and the row starts at its first line.
 *   - **`pt-0.5`** so the glyph's box sits on the first line's baseline rather
 *     than a hair above it. The row is `items-baseline` and this cell is not
 *     (it is a flex column), so the optical alignment is bought back here.
 */
export const MARKS_CELL =
  'relative flex w-full shrink-0 flex-col items-start justify-start gap-1 self-stretch pt-0.5';

/**
 * The VALUE-carrying attribute a link keeps, beyond `data-tuple-link`.
 *
 * `data-tuple-link` says what SORT of thing a link points at, which is what the
 * tuple's own assertions read. These say WHICH one, and that is a different
 * question — `[data-branch="feature/x"]` is how a test finds one row among a
 * hundred, and it is the hook the fleet's suites were built on long before the
 * tuple existed.
 *
 * Both, because the collapse must not make the fleet's suites unwritable. The
 * alternative — rewriting 48 `data-branch` assertions onto
 * `[data-tuple-link="branch"]` with a text match — trades an exact attribute
 * lookup for a substring comparison, on names that share twenty-four characters
 * of prefix in this very fleet (`feature/opus5-hardening-*`). That is a worse
 * hook, bought with a large diff.
 *
 * ONLY where the value is an identity. A `plan` link's label is the plan's
 * slug and the row already carries `data-plan-row` where a plan is the subject;
 * a `pr` link's identity is its number, which `data-pr-link` marked on the
 * anchor rather than on the row.
 */
function valueAttr(link: TupleLink): Record<string, string> {
  if (link.what === 'branch') return { 'data-branch': link.label };
  // `wave` qualifies on the same test `branch` does: every `what: 'wave'` link
  // is a slice, on every kind, with no second thing wearing the value. Today it
  // has one producer — the slice a blocked slice waits on — and the hook is what
  // lets a test assert *the blocker is a REFERENCE* rather than matching the
  // sentence `blocked by Relocated` that this replaced.
  if (link.what === 'wave') return { 'data-slice-link': link.label };
  // A PR QUALIFIES ON THE SAME TEST, and the docstring above already said so —
  // *a `pr` link's identity is its number, which `data-pr-link` marked on the
  // anchor rather than on the row*. The stamp was missing while the sentence
  // describing it was not, which is the shape of a hook that used to be
  // supplied somewhere else.
  //
  // It was: the PR number lived on BRANCH rows, which stamp their own hooks at
  // the call site. A plan with one branch renders a plan head and a SLICE row
  // carrying that branch — no branch row at all — so the call site left the
  // path and took the hook with it. Measured: the slice row rendered `pr 157`
  // as text with `[data-pr-number]` and `[data-pr-link]` both absent.
  //
  // TWO HOOKS, and they answer different questions. `data-pr-number` says WHICH
  // PR and belongs on the element either way — a test asking that should not
  // have to know whether this one had an address. `data-pr-link` says the
  // number IS a link, which is a claim about the address and false when there
  // is none: a PR with no URL renders as TEXT through the branch below, and
  // *plain text, never a guessed address* is the rule the branch cell follows
  // for a merged branch.
  //
  // So only the identity is answered here, where the address is not in view.
  // The anchor's own call site adds `data-pr-link`, which is what makes the
  // pair mean *this is PR 157* and *157 is clickable* rather than one hook
  // saying both.
  if (link.what === 'pr') return { 'data-pr-number': link.label };
  // ONLY `branch`, and the omission of `ticket` is deliberate rather than an
  // oversight. `what: 'ticket'` is worn by TWO different things — an issue's
  // number-and-title, and an AGENT's session id — so a hook keyed on it would
  // stamp `data-issue-link` on an agent row. The kind is what tells them apart
  // and this function is not given it; the adapter is, so a ticket's hooks are
  // passed as `nameAttr` from the one call site that knows the row is a ticket.
  //
  // `branch` has no such ambiguity: every `what: 'branch'` link on every kind
  // is a branch, which is exactly why it can be answered here once for all
  // seven rather than at each of three call sites.
  return {};
}

/**
 * One linked name — or the same name as plain TEXT where there is no address.
 *
 * **A missing address renders as text, never as a dead control.** This board's
 * standing rule, stated at `AgentRow.pr.url` and at `IssueRow.url` for the same
 * reason: an invented URL is indistinguishable from a real one until it 404s,
 * and a control that goes nowhere is a control that lies.
 *
 * `data-tuple-link` carries WHAT the link points at, so a reader hovering and a
 * test asserting both get the association the plan requires — *each linked name
 * is visibly attached to the item it belongs to, so a reader knows what they are
 * about to open before they click.* The visible form of that association is the
 * prefix: a PR row's two artifact links read `plan …` and `branch …` rather than
 * as two interchangeable words.
 *
 * **`data-branch` rides along on a branch link, and it is not decoration.** It
 * is how twelve test files find *the row for this branch* among a hundred, and
 * the collapse had to decide whether that hook was a fact about `BranchName`
 * (which is gone) or about the branch name wherever it renders. It is the
 * second: the attribute names the VALUE, not the component that happened to
 * print it, so it moves to `valueAttr` below and every one of those assertions
 * keeps an owner.
 */

/**
 * A BRANCH NAME, folded in the MIDDLE when the slot cannot hold it.
 *
 * Two spans rather than one: the head clips (`truncate`, so the browser adds its
 * own ellipsis at exactly the width it has) and the tail does not (`shrink-0`),
 * which is middle-elision performed by the LAYOUT rather than by arithmetic.
 * See `splitBranch` for why the tail is the half that must survive — six
 * branches here share twenty-four characters of prefix, so end-truncation
 * renders them identically and reads as six duplicate rows.
 *
 * `aria-hidden` on the two halves, with the whole name supplied by the anchor's
 * own `title` and by `data-branch`. Measured: the halves are flex ITEMS, and the
 * accessible-name algorithm joins adjacent boxes with a space — the row
 * announced `feat ure/reviewed`, a branch name no host would recognise and one
 * no reader could search for. The fold is a fact about the slot's width, so it
 * belongs to the visual channel alone.
 *
 * ONLY a branch. A plan slug, a PR number and an issue title do not share long
 * prefixes with their neighbours, so they clip at the end like ordinary text —
 * which is what `truncate` alone does, and why this is a branch of the label
 * rather than the shape of every label.
 */
const BranchLabel = ({ name }: { name: string }) => <FoldedLabel {...splitBranch(name)} />;

/** A branch name as its two halves on one line at every width: `head` clips, `tail` never does. Both halves are `aria-hidden`. */
const FoldedLabel = ({ head, tail }: { head: string; tail: string }) => (
  <span aria-hidden className="flex min-w-0 font-mono text-[13px]">
    <span className="truncate">{head}</span>
    {tail && <span className="shrink-0">{tail}</span>}
  </span>
);

/** A segment's label, clipped as its `fit` says. An `elided` segment shows `head` and names the whole label as its `title`. */
const SegmentLabel = ({ segment }: { segment: TupleSegment }) => (
  segment.fit === 'middle' ? <FoldedLabel head={segment.head} tail={segment.tail} />
    : segment.fit === 'elided' ? <span data-elided-label title={segment.label} className={`min-w-0 truncate whitespace-nowrap${segment.what === 'branch' ? ' font-mono text-[13px]' : ''}`}>{segment.head}</span>
    : <span className={segment.fit === 'whole' ? 'shrink-0 whitespace-nowrap tabular-nums' : 'min-w-0 truncate'}>{segment.label}</span>
);

/**
 * The classes of one segment inside a link tuple: its padding, its tone and whether it may shrink.
 *
 * A segment is at least 24 px tall (`min-h-6`), the pointer target size `row-withholds.browser.test.ts` measures. A linked ticket segment takes the violet ticket tone; every other link is blue, and a segment with no address is
 * slate text.
 */
const segmentClass = (segment: TupleSegment): string => {
  const tone = !segment.href ? 'text-slate-600 dark:text-slate-300'
    : segment.what === 'ticket' ? 'bg-(--hue-violet-soft) text-(--hue-violet) hover:underline'
      : 'text-blue-600 hover:underline dark:text-blue-400';
  return `flex min-h-6 items-center gap-1 px-1.5 py-0.5 ${segment.fit === 'whole' ? 'shrink-0' : 'min-w-0'} ${tone}`;
};

/** The hooks a ticket segment carries: `data-title-number` on either shape, and `data-ticket-link` on a link. */
const ticketAttr = (segment: TupleSegment): Record<string, string> => (
  segment.ticketKey === undefined ? {}
    : { 'data-title-number': '', ...(segment.href ? { 'data-ticket-link': segment.ticketKey } : {}) }
);

/** What a call site adds to one segment of a link tuple: the hooks it stamps and what a click does. */
export interface SegmentControl {
  /** Attributes for the segment, as `extraAttr` on `TupleLinkView`. */
  extraAttr?: { link?: Record<string, string | undefined>; text?: Record<string, string | undefined> };
  /** Makes a segment with no address into a button, as `onActivate` on `TupleLinkView`. */
  onActivate?: () => void;
  /** Replaces a plain primary click on an in-page anchor, as `onFollow` on `TupleLinkView`. */
  onFollow?: () => void;
}

/**
 * A link tuple: one bordered pill holding its segments in order, each drawn by `TupleLinkView`.
 *
 * The pill is 26 px tall and takes 22 px of its line (`-my-0.5`), so a one-line row stays within 40 px.
 *
 * @param segments - one tuple from `linkTuplesOf` or `artifactTuple`.
 * @param onOpenPlan - opens an internal plan link as a modal, as on `TupleLinkView`.
 * @param controls - what the call site adds to each segment, by the segment's index; absent where it adds nothing.
 */
export const LinkTupleView = ({ segments, onOpenPlan, controls }: {
  segments: readonly TupleSegment[];
  onOpenPlan?: (planFile: string) => boolean;
  controls?: readonly (SegmentControl | undefined)[];
}) => (
  <span
    data-link-tuple
    className="inline-flex min-w-0 max-w-full items-stretch divide-x divide-slate-200 overflow-hidden -my-0.5 rounded-md border border-slate-200 align-middle dark:divide-slate-700 dark:border-slate-700"
  >
    {segments.map((segment, i) => (
      <TupleLinkView
        key={`${segment.what}:${segment.label}`}
        link={segment}
        showWhat
        onOpenPlan={onOpenPlan}
        extraAttr={controls?.[i]?.extraAttr}
        onActivate={controls?.[i]?.onActivate}
        onFollow={controls?.[i]?.onFollow}
      />
    ))}
  </span>
);

/** The glyph of what a link points at, from `LINK_ICON_PATH`; its title names the kind in a word. */
const WhatIcon = ({ what }: { what: TupleLink['what'] }) => (
  <svg
    aria-hidden
    data-tuple-what={what}
    viewBox="0 0 16 16"
    width="12"
    height="12"
    fill="currentColor"
    className="shrink-0 self-center text-slate-400 dark:text-slate-500"
  >
    <title>{what}</title>
    <path d={LINK_ICON_PATH[what]} />
  </svg>
);

/**
 * What a link ANNOUNCES — the kind of thing, then its name.
 *
 * `Pull request 158`, `Branch feature/x`, `Plan a-row-is-a-tuple`, `Wave Shaped`.
 *
 * Restoring an accessible name the collapse dropped, and it is an accessibility
 * loss rather than a test detail. `PrGlyph` carried `aria-label="Pull request"`
 * beside the number in slot 5; when the PR became an artifact link in slot 4 the
 * glyph went with it, and the link's accessible name became the bare number —
 * `158`, which tells a screen-reader user nothing about what it opens. Measured:
 * 15 browser tests looked for `link, name: "Pull request 158"` and found nothing,
 * which is what a reader using a screen reader would also have found.
 *
 * The `what` word is what SIGHTED readers get from the icon beside the label, so
 * this is the same two-channel rule slot 2 follows — the label says the kind and
 * the icon repeats it, neither alone.
 *
 * A branch announces its name ALONE, without the word, because `BranchLabel`
 * folds it into two `aria-hidden` spans and the label is the only thing left to
 * announce — the reason that case existed before this function did.
 */
export function linkLabel(link: TupleLink): string {
  const kind = link.what === 'pr' ? 'Pull request'
    : link.what === 'ticket' ? 'Ticket'
      : link.what === 'worktree' ? 'Worktree'
        : link.what === 'external' ? 'Link'
          : link.what.charAt(0).toUpperCase() + link.what.slice(1);
  return link.what === 'branch' ? link.label : `${kind} ${link.label}`;
}

export function TupleLinkView({
  link,
  showWhat = false,
  onOpenPlan,
  extraAttr,
  onActivate,
  onFollow,
}: {
  /** The link, or one segment of a link tuple, which then draws with the segment's fit, tone and padding. */
  link: TupleLink | TupleSegment;
  /** Whether to print what the link points at beside it. */
  showWhat?: boolean;
  /** Opens an internal plan link as a modal, where the board has the card. */
  onOpenPlan?: (planFile: string) => boolean;
  /**
   * Attributes the CALL SITE stamps, where `valueAttr` cannot answer.
   *
   * A ticket's `data-issue-link` is the case this exists for: `what: 'ticket'`
   * is worn by both an issue and an agent's session id, so the hook cannot be
   * keyed on the link's own fields — only the adapter knows which kind of row
   * it is building. Passed as a pair, one for each answer: the attribute for a
   * link and the attribute for the same name with no address.
   */
  extraAttr?: { link?: Record<string, string | undefined>; text?: Record<string, string | undefined> };
  /**
   * Makes a name with NO ADDRESS into a control.
   *
   * An agent's name is its session id, and the thing it opens is a local panel
   * rather than a URL — so it cannot be an anchor, and it must not be inert
   * either. Given this, the hrefless branch below renders a `<button>` instead
   * of a `<span>`: keyboard-reachable, announced as a control, and still not a
   * fabricated link.
   *
   * Only ever passed for a name, never for an artifact link — an artifact either
   * has an address or is text.
   */
  onActivate?: () => void;
  /**
   * Replaces a plain primary click on an in-page anchor, such as `#delivery-…`.
   *
   * Given this, the anchor opens in place rather than in a new tab, and a modified click keeps the browser's own
   * behaviour.
   */
  onFollow?: () => void;
}) {
  // A plan link with ticket keys: the glyph, each key as its own link to its
  // ticket, then the plan link, which prints the slug alone.
  const segment = 'fit' in link ? link : undefined;
  if (!('fit' in link) && link.keys !== undefined && link.keys.length > 0) {
    const { keys, ...plain } = link;
    return (
      <span className="flex min-w-0 items-baseline gap-1">
        {showWhat && <WhatIcon what={link.what} />}
        <PlanTicketKeys keys={keys}>
          <TupleLinkView link={plain} onOpenPlan={onOpenPlan} extraAttr={extraAttr} onActivate={onActivate} />
        </PlanTicketKeys>
      </span>
    );
  }
  const label = (
    <>
      {showWhat && (segment?.icon ?? true) && (
        // THE ICON SAYS WHAT IT POINTS AT, where a 10px uppercase word used to.
        //
        // `link.what` is `plan | branch | pr | ticket` — and every one of those
        // is a `RowKind` with a glyph in `KIND_ICON_PATH` already. So slot 4
        // borrows the vocabulary slot 3 established rather than keeping a second
        // one: a reader who learns the fork means *branch* learns it ONCE and
        // reads it in both columns. `BRANCH` the word and the fork the glyph were
        // two spellings of one fact, and the word was the one costing a reader
        // horizontal space on every link of every row.
        //
        // `data-tuple-what` is the hook, replacing an assertion on the rendered
        // word. The TITLE keeps the word, because that is the channel a glyph
        // cannot be the only carrier of — the same argument slot 2 wins with:
        // recognition must not DEPEND on decoding a symbol. Slot 2 states the
        // row's own kind in a word regardless, so the row is never iconography
        // alone.
        <WhatIcon what={link.what} />
      )}
      {segment ? <SegmentLabel segment={segment} /> : link.what === 'branch' ? <BranchLabel name={link.label} /> : (
        <span className="min-w-0 truncate">{link.label}</span>
      )}
    </>
  );
  // NO ADDRESS, so no anchor. `data-tuple-text` is what a test asserts is not
  // an `<a>` — the assertion that a name without a URL stays a name.
  if (!link.href) {
    // A BUTTON where the name opens something that is not a URL — see
    // `onActivate`. Still `data-tuple-text`, because the assertion that matters
    // is *this is not an anchor*: no address was invented, and a test reading
    // that hook keeps its meaning.
    if (onActivate) {
      return (
        <button
          type="button"
          data-tuple-text={link.what}
          {...valueAttr(link)}
          {...extraAttr?.text}
          onClick={(e) => { e.stopPropagation(); onActivate(); }}
          aria-label={segment ? linkLabel(link) : undefined}
          title={`${link.what}: ${link.label}`}
          // A segment button wears the tone of a linked segment, because it leads somewhere.
          className={segment ? `${segmentClass({ ...segment, href: '#' })} text-left`
            : 'flex min-w-0 items-baseline gap-1 text-left text-blue-600 hover:underline dark:text-blue-400'}
        >
          {label}
        </button>
      );
    }
    return (
      <span
        data-tuple-text={link.what}
        {...valueAttr(link)}
        {...(segment ? ticketAttr(segment) : {})}
        {...extraAttr?.text}
        // The same reason as on the anchor above: a folded branch name is two
        // `aria-hidden` spans, and this is where the unfolded one rides.
        aria-label={linkLabel(link)}
        title={`${link.what}: ${link.label}`}
        className={segment ? segmentClass(segment) : 'flex min-w-0 items-baseline gap-1 text-slate-600 dark:text-slate-300'}
      >
        {label}
      </span>
    );
  }
  // A real anchor either way, so cmd/ctrl/shift/middle-click open natively —
  // the property `PlanLink` established and the reason only a plain primary
  // click is ever intercepted.
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (onFollow) {
      e.preventDefault();
      onFollow();
      return;
    }
    if (!link.internal || !onOpenPlan || link.file === undefined) return;
    if (!onOpenPlan(link.file)) return;
    e.preventDefault();
  };
  return (
    <a
      href={boardUrl(link.href)}
      data-tuple-link={link.what}
      // THE NUMBER IS A LINK — said here and only here, because this branch is
      // the one with an address. `valueAttr` stamps `data-pr-number` on both
      // shapes (which PR), and this adds the second half (it is clickable) to
      // the shape that earned it.
      {...(link.what === 'pr' ? { 'data-pr-link': link.label } : {})}
      // THE WHOLE NAME, where the label is FOLDED. `BranchLabel` renders two
      // `aria-hidden` spans, so without this a branch link has no accessible
      // name at all — which is worse than the defect the hiding prevents.
      //
      // Measured on `BranchName`, the component this replaces: the two halves
      // are flex ITEMS and the accessible-name algorithm joins adjacent boxes
      // with a space, so the row announced `feat ure/reviewed` — a branch name
      // no host would recognise and one no reader could search for. Hiding the
      // halves fixes that and takes the name with it; the label puts it back,
      // whole, on the element that carries the destination.
      aria-label={linkLabel(link)}
      {...valueAttr(link)}
      {...(segment ? ticketAttr(segment) : {})}
      {...extraAttr?.link}
      onClick={handle}
      // An EXTERNAL link opens a new tab; an internal one navigates in place,
      // because the board is what serves it and the modal is what usually
      // catches it.
      target={link.internal || onFollow ? undefined : '_blank'}
      rel="noreferrer"
      title={`${link.what}: ${link.label}`}
      // 24 px TALL, by padding the row absorbs — and this is the one place it
      // now has to be said, which is the accessibility half of the collapse.
      //
      // WCAG 2.2 asks 24 px in both directions for a pointer target. The three
      // deleted components each grew their own anchor to reach it: `PrCell` and
      // `IssueRowView` both carried `-my-1 inline-block py-1`, measured at 35x16
      // on 2026-08-19 and fixed there. Three anchors, three fixes, and the next
      // link added would have needed a fourth.
      //
      // ONE anchor renders every linked name on every kind now, so the target
      // is answered once. `py-1 -my-1` grows the hit box by 8 px while the
      // negative margin gives the space back to the layout — the text does not
      // move and the line box is the height it was, which is what keeps a row
      // at 35-36 px and the marks beside it in line.
      className={segment ? segmentClass(segment) : '-my-1 flex min-w-0 items-baseline gap-1 py-1 text-blue-600 hover:underline dark:text-blue-400'}
    >
      {label}
    </a>
  );
}

/**
 * A row, as six slots.
 *
 * The two requirements every variation of this design is tested against, from
 * the plan that shaped it:
 *
 *   1. **The item is recognisable** — slot 1 and slot 2 say what kind of thing
 *      the row is, in a glyph and in a word, with NO hover required. That is
 *      what the four-meanings phase column failed at, and what a tooltip
 *      reading *Branch … on the git host* was doing a label's job for.
 *   2. **The artifact links are associated** — every linked name says what it
 *      points at, so three links on a PR row do not read as three
 *      interchangeable words.
 *
 * ## The props, and why there are so many of them
 *
 * Fifteen is a lot for one component, and the count is the price of ONE
 * component serving three call sites rather than a shared grid with three
 * fillers. They fall into three groups, and every one of them is in the third
 * or the second because it could not be in the first:
 *
 *   1. **The tuple** — `tuple`, and it answers all six slots. This is the whole
 *      of what a row SAYS, and it is data: `tuple-row.ts` carries no React, so
 *      the unit suite tests the slot rules without a browser. That property is
 *      why the collapse was cheap, and it is what the other two groups exist to
 *      protect.
 *   2. **What a kind adds INSIDE a slot** — `marks`, `beside`, `aside`,
 *      `statusExtra`, `statusAttr`, `nameAttr`, `ageTitle`, `menu`, `extra`.
 *      Each names the slot it lands in, and each is a React node or an
 *      attribute rather than a value, which is exactly why it cannot live in
 *      group 1. A slice badge, a `⋯` menu and a stuck row's second line are
 *      renderings; putting them in the projection would put React in the module
 *      that deliberately has none.
 *   3. **Where the row SITS** — `id`, `rowAttr`, `highlighted`, `bordered`. A
 *      scroll anchor, a test hook, an arrival ring and a rule between groups.
 *      All four are the section's business rather than the row's, and the three
 *      call sites disagree about all four — a component that guessed would be
 *      the fourth fill site this slice exists to remove.
 *
 * `marks` and `menu` in particular are passed in rather than built here. The
 * tuple says what a row IS; the menu says what can be DONE to it, and that
 * stays per kind where `the-menu-fits-the-kind` put it — which is also how a
 * RELEASE row offers no release action: it is handed no such item, and this
 * component invents none.
 */
/**
 * The kind's icon: inline SVG, one size, `currentColor`.
 *
 * SVG rather than a glyph because the first version mixed emoji with symbol
 * characters, and **emoji ignore CSS colour** — measured, three of seven rendered
 * yellow-orange while four were grey, and the emoji brought their own metrics so
 * the leading track changed width by kind.
 *
 * `aria-hidden` because slot 2 states the kind in a word: the icon is a second
 * channel and never the only one, which is the rule the tooltip-as-label defect
 * established. A screen reader reads the word and is not told a shape.
 *
 * Sized here rather than by a class so the size is one number in one place —
 * 14px, larger than the 13px the old glyphs used, because the icon is the mark a
 * reader finds the row by.
 */
function KindIcon({ kind, tone }: { kind: RowKind; tone?: string }) {
  return (
    <svg
      aria-hidden
      data-tuple-icon={kind}
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="currentColor"
      // `tone` COLOURS THE GLYPH where a kind has a variant worth telling apart —
      // today only a SPIKE slice, which is amber against the ordinary slate.
      //
      // Never the only channel: the row also carries the word (`spike` beside the
      // slice's name), because colour alone fails a reader who cannot see it and
      // the two-channel rule slot 2 established applies to a variant as much as
      // to a kind.
      className={`shrink-0 self-center ${tone ?? 'text-slate-400 dark:text-slate-500'}`}
    >
      <path d={KIND_ICON_PATH[kind]} />
    </svg>
  );
}

export function TupleRowView({
  tuple,
  onOpenPlan,
  marks = null,
  menu = null,
  extra = null,
  aside = null,
  beside = null,
  ageTitle,
  statusExtra = null,
  statusPace = null,
  onNameClick,
  iconTone,
  statusAttr,
  nameAttr,
  id,
  rowAttr,
  highlighted = false,
  bordered = true,
  tracks = TUPLE_TRACKS,
  by,
  pills,
  details,
  kindChip,
}: {
  tuple: TupleRowData;
  onOpenPlan?: (planFile: string) => boolean;
  /** The activity marks, in the first track — see `ACTIVITY_MARK_PLACE`. */
  marks?: ReactNode;
  /** The row's `⋯` menu, per kind. Nothing where the kind offers nothing. */
  menu?: ReactNode;
  /** A second line beneath the slots — a stuck status, an evidence line. */
  extra?: ReactNode;
  /**
   * What a kind adds INSIDE slot 4, after its artifact links.
   *
   * A branch row's SLICE badge and its `deferred` badge, both of which qualify
   * the branch name rather than pointing anywhere — a slice is a heading inside
   * a plan file and has no page of its own. They sit in the links slot because
   * that is what they are adjacent to and what they are about, which is the
   * association rule applied to a mark instead of to a link.
   *
   * NOT in the projection, because neither is a link and `tuple-row.ts` renders
   * nothing: it decides what a row SAYS, and a badge is how one call site says
   * it.
   */
  aside?: ReactNode;
  /**
   * What a kind adds INSIDE slot 3, beside the item's own name.
   *
   * A branch row's SLICE badge and its `deferred` badge, and the placement is
   * `a-branch-row-names-its-wave`'s (#275) decision, kept: *a fact about the
   * branch belongs beside the branch.* The slice qualifies THIS BRANCH, and the
   * association is positional and needs no rule — the way `deferred` beside it
   * qualifies the branch's state.
   *
   * NOT slot 4. An earlier draft of the collapse put both there on the reasoning
   * that slot 4 holds *things about the item*; a test measured the cost, and it
   * is one cell of distance between a word and the thing it is about. Slot 4
   * holds LINKS to other objects — a plan, a PR — and a slice is neither: it is
   * a heading inside a plan file with no page of its own.
   */
  beside?: ReactNode;
  /**
   * What slot 6's clock MEANS, in a sentence, where the label is not enough.
   *
   * `waiting` is the label; *"Approved this long ago, and nobody has started
   * it"* is the sentence, and the two are not the same thing. The label marks
   * the exception — this row is not aged from its last change — while the
   * sentence says what happened, which is the only form a reader can act on:
   * `22d` beside `waiting` still leaves *waiting for what?* unanswered.
   *
   * Per call site, because the answer differs: a PLAN's clock is its approval,
   * and a not-started BRANCH inherits that same clock from the plan above it.
   * Defaulted to the label-and-value form where a kind has nothing more to say.
   */
  ageTitle?: string;
  /** What a kind adds beside its status word — a draft badge, a note. */
  statusExtra?: ReactNode;
  /** The pace of the activity spinner in the reserved slot before the status word; `null` leaves the slot empty. */
  statusPace?: ActivityPace | null;
  /** Makes slot 3's name a control, where it opens a panel rather than a URL. */
  onNameClick?: () => void;
  /** Colours the kind glyph, for a variant worth telling apart — see `KindIcon`. */
  iconTone?: string;
  /** Attributes for slot 3's name — see `TupleLinkView.extraAttr`. */
  nameAttr?: { link?: Record<string, string>; text?: Record<string, string> };
  /**
   * The attribute the status WORD carries — `data-pr-state="conflicts"`.
   *
   * The word itself comes from the tuple; this says which vocabulary it was
   * drawn from, and it exists because a test asserting `conflicts` against a
   * row with three other words on it needs to name the one it means. Absent on
   * kinds whose status is not a PR's.
   */
  statusAttr?: Record<string, string>;
  /**
   * The element id a scroll target aims at — `agent-row-<branch>`, which is
   * what `App` calls `getElementById` with when the agent panel reveals a
   * branch. Absent on kinds nothing scrolls to.
   */
  id?: string;
  /**
   * The row-identity attribute this call site stamps — `data-agent-row`,
   * `data-plan-row="<plan>"`, `data-issue-row="<n>"`.
   *
   * IDENTITY, NOT LAYOUT, and the distinction is what survived the collapse.
   * `ROW_TRACKS` was a layout fact and it is gone; these are how a test finds
   * *the row for this branch* among a hundred, and 12 test files ask that
   * question. Passed as an object rather than derived from `tuple.kind`,
   * because a plan row's attribute carries the plan's NAME and a ticket's the
   * issue NUMBER — values the tuple deliberately holds as a link label and not
   * as a key.
   */
  rowAttr?: Record<string, string>;
  /** This row is the one just revealed from an agent panel — wear the ring. */
  highlighted?: boolean;
  /**
   * Whether this row draws its own rule.
   *
   * FALSE INSIDE A PLAN GROUP, where the rule belongs to the group: a plan and
   * its branches are one block, and a row drawing its own would put a line
   * between a plan and its first branch. The property `Row` carried as
   * `inPlanGroup`, kept because the defect it prevents is still reachable.
   */
  bordered?: boolean;
  /** The grid's tracks. Defaults to `TUPLE_TRACKS`; a ticket row passes `TICKET_TRACKS`. */
  tracks?: string;
  /** The BY cell: who acts on the item, or for an agent who started it. Empty where nobody read it. */
  by?: ReactNode;
  /** The status pills of a Work items row. Where set, they stand in the status cell instead of the status word. */
  pills?: ReactNode;
  /** The details popover's lines — pids, desk paths, extra branches. No popover where there are none. */
  details?: readonly string[];
  /** The chip that stands in slot 2 for the kind word, where the kind has a role to show. */
  kindChip?: ReactNode;
}) {
  const ticketHref = useContext(TicketHrefContext);
  const lead = useContext(YouLeadContext);
  const tier = useContext(TierLabelContext);
  const workGrid = useContext(WorkGridContext) && lead === null;
  const shownStatus = lead === null ? pills : lead.consequence;
  const tupleViews = (keep: (what: TupleLink['what']) => boolean, chip = false) => linkTuplesOf(tuple.links, ticketHref)
    .filter((segments) => keep(segments[0]?.what ?? 'external'))
    .map((segments) => (chip ? workChipSegments(segments) : segments))
    .map((segments) => (
      <LinkTupleView
        key={segments.map((s) => `${s.what}:${s.label}`).join('|')}
        segments={segments}
        onOpenPlan={onOpenPlan}
      />
    ));
  return (
    <li
      role="row"
      id={id}
      data-tuple-kind={tuple.kind}
      data-delivery-row=""
      data-tier-row={tier === null ? undefined : ''}
      data-highlighted={highlighted ? 'true' : undefined}
      {...rowAttr}
      // The ring is `-inset` so it hugs the row without a track of its own, and
      // it is the same blue the board's highlighted card wears — one arrival
      // colour across both tabs.
      className={`relative flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 delivery-row sm:grid ${workGrid ? WORK_GRID_TRACKS : tracks} sm:items-baseline sm:gap-x-3 ${
        bordered ? 'delivery-row-ruled' : ''
      } ${highlighted ? 'rounded-sm ring-2 ring-inset ring-blue-500' : ''} data-[link-target]:bg-amber-100 dark:data-[link-target]:bg-amber-900/40`}
    >
      {/* SLOT 1 — THE MARKS TRACK, AND NOTHING ELSE.
          It held the icon too until 2026-08-20, and the comment that lived here
          recorded the compromise that cost: *"where the two compete for this
          track, the icon gives way"* — so the icon was `absolute`-positioned out
          of the stack to stop its 12px box shifting every mark beside it, and a
          row with activity showed no icon at all.
          The icon now sits beside the item's name (see slot 3), which is where a
          mark on a thing belongs and how `⑂240` already reads elsewhere on this
          board. Two consequences, both wanted: the "gives way" rule is gone
          because nothing is left to give way to, and this track is FREE for what
          activity information actually needs. A track shared with something
          permanent cannot show a moment. */}
      <span role="gridcell" className={MARKS_CELL}>
        {marks}
      </span>
      {/* SLOT 2 — THE KIND, as a word, VISIBLE. Not a tooltip and not a badge to
          decode: the defect this replaces was a kind stated only on hover, and
          before that a column whose word meant four different things depending
          on the plan's slice count. `data-tuple-kind-label` is what a test reads
          to assert the kind is present without hovering.

          `data-kind` IS THE SAME CLAIM, and it is here because the fleet's
          suites were already asserting it — sixteen times, reading the WORD as
          this element's text. It was `Row`'s hook and `IssueRowView`'s, and the
          collapse had to decide whether it named the deleted components or the
          slot. The slot: `[data-kind]` means *where a row says what it is*, and
          that is exactly what slot 2 is, so the assertions keep an owner rather
          than being rewritten onto a synonym.

          The `sr-only` prefix survives BELOW `sm` and only there, exactly as it
          did before: a card has no columns for the header to name, so `Branch`
          would arrive with nothing saying what it is. Above `sm` the
          `columnheader` says `Kind` once for the whole grid.

          IT SITS OUTSIDE `[data-tuple-kind-label]`, and that is not tidiness.
          The hook's whole claim is *this is the kind, and a reader can SEE it*,
          which the suite asserts with `innerText` — a layout-computed reading
          that returns "" for a hidden box, so a kind moved into a tooltip
          fails. A screen-reader prefix inside the hook would be read by that
          same assertion, and it would pass or fail depending on whether a
          stylesheet had loaded rather than on whether the kind was visible.
          The two are different statements to two different readers; only one
          of them is what the hook names. */}
      {!workGrid && (
        <span
          role="gridcell"
          data-row-cell="kind"
          className="delivery-kind min-w-0 shrink-0 truncate"
        >
          <span className="sr-only sm:hidden">Kind: </span>
          <span data-tuple-kind-label={tuple.kind} data-kind={tuple.kind}>
            {lead?.verb ?? kindChip ?? tuple.kindLabel}
          </span>
        </span>
      )}
      {/* SLOT 3 — THE ITEM'S OWN NAME: what the reader is deciding about. A PR
          leads with the PR, a branch with the branch, a ticket with its title.
          `showWhat` is off here — the kind slot immediately left has already
          said what this is, and repeating it would be the same word twice. */}
      {/* IN THE WORK GRID the icon says the kind, so there is no kind cell, and the PR+branch tuple sits beside the
          name: its branch segment is the part of the row that gives way. */}
      <span role="gridcell" data-row-cell="item" className={`flex min-w-0 items-baseline gap-1.5 font-medium${workGrid ? ' overflow-hidden' : ''}`}>
        {/* THE ICON MARKS THE NAME, which is where a mark on a thing belongs and
            how `⑂240` and `⊙228` already read elsewhere on this board. It left
            the marks track on 2026-08-20 so that track could hold activity
            alone. `gap-1.5` rather than `gap-2`: the icon and the name are one
            unit, not two items in a row. */}
        <KindIcon kind={tuple.kind} tone={iconTone} />
        {/* IN THE WORK GRID the icon is the only visible kind, and it is `aria-hidden`: a screen reader hears the kind word here instead. */}
        {workGrid && <span className="sr-only" data-tuple-kind-label={tuple.kind}>{tuple.kindLabel}: </span>}
        <TupleLinkView link={tuple.name} onOpenPlan={onOpenPlan} extraAttr={nameAttr} onActivate={onNameClick} />
        {/* THE TALLY, beside the name and outside the link. `(3)` says how many
            rows this head covers — the fact a folded group otherwise withholds.
            Outside the anchor on purpose: inside it, `linkLabel` would fold the
            count into the link's accessible name and a reader would hear it as
            part of the destination. */}
        {tuple.tally ? (
          <span className="ml-1.5 font-normal text-slate-400 dark:text-slate-600">
            {tuple.tally}
          </span>
        ) : null}
        {beside}
        {tier !== null && (
          <span
            data-tier-label={tier.text}
            data-emphasis={tier.emphasis}
            className="delivery-tier-label min-w-0 truncate rounded-full bg-slate-100 px-1.5 py-0 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            title={`Tier ${tier.text} in the selected sprint`}
          >
            {tier.text}
          </span>
        )}
        {workGrid && (
          <span data-item-links className="flex min-w-0 max-w-full sm:shrink-0 items-baseline gap-x-2 text-xs font-normal">
            {tupleViews((what) => what !== 'plan', true)}
          </span>
        )}
      </span>
      {/* SLOT 4 — THE ARTIFACT LINKS, zero or more. Each says what it points at,
          which is what keeps a PR row's two from reading as interchangeable
          words. NOTHING where there are none: a branch row renders no empty
          artifact control, by the rule this board already applies to a PR cell
          with no PR. */}
      <span
        role="gridcell"
        data-row-cell={workGrid ? 'plan' : 'where'}
        className="flex w-full min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-xs sm:w-auto"
      >
        {tupleViews((what) => !workGrid || what === 'plan')}
        {aside}
      </span>
      {/* SLOT 5 — WHERE THIS STANDS. One slot whatever the kind: `conflicts`,
          `draft`, `thinking`, `no-checks` are all the same question. The prose
          notes that varied per kind become one value in one place.

          `statusExtra` is what a kind adds BESIDE the word, never instead of it
          — the draft badge a PR carries, the sentence a branch's note holds
          that no status word can say (*uncommitted work*, *blocked by an
          earlier slice*). It sits here rather than in the projection because a
          badge is a rendering and `tuple-row.ts` carries no React: that
          separation is what lets the unit suite test the slot rules as data. */}
      <span
        role="gridcell"
        data-row-cell="status"
        data-tuple-status
        className={`flex items-baseline gap-2 text-xs text-slate-500 dark:text-slate-400 ${workGrid ? 'max-sm:min-w-0 sm:whitespace-nowrap' : 'min-w-0 truncate'}`}
      >
        {/* THE LEAD SLOT comes first and is reserved while the row is idle: an activity mark stands before the
            status, never inside it, and the status text keeps its place when the spinner comes or goes. */}
        <ActivitySlot pace={statusPace} />
        {tuple.status && shownStatus === undefined && (
          // COLOUR REINFORCES THE WORD, never replaces it — see `statusTone`,
          // whose palette this restores from the `PrCell` the collapse deleted.
          <span
            {...statusAttr}
            className={`min-w-0 truncate ${statusTone(tuple.status)}`}
          >
            {tuple.status}
          </span>
        )}
        {statusExtra}
        {shownStatus}
      </span>
      {/* BY — who acts on the item; for an agent, who started it. Empty where
          nobody read it, never a default word. */}
      <span role="gridcell" data-row-cell="by" className="delivery-text-muted relative flex min-w-0 items-baseline gap-1.5 text-xs">
        {/* Below sm the text wraps, so a link in it takes its own line rather than passing the card's edge. */}
        {by !== undefined && by !== null && <span className="min-w-0 truncate max-sm:whitespace-normal">{by}</span>}
        {/* THE DETAILS POPOVER sits in this cell, so it costs the row no line of its own;
            it opens over the rows below. */}
        {details !== undefined && details.length > 0 && (
          <details data-row-details className="relative shrink-0">
            <summary aria-label="Details" className="cursor-pointer select-none list-none">ⓘ</summary>
            <ul className="absolute right-0 z-10 mt-1 w-max max-w-[80vw] rounded border border-slate-200 bg-white p-2 font-mono shadow-sm dark:border-slate-700 dark:bg-slate-900">
              {details.map((line) => <li key={line} className="break-all">{line}</li>)}
            </ul>
          </details>
        )}
      </span>
      {/* SLOT 6 — THE AGE, from the row's LAST CHANGE. Unlabelled, because that
          is the rule; the label appears exactly where the rule does not apply —
          a not-started row's approval clock, and an agent's session and idle —
          which is the inverse of the four-meanings column, unlabelled *because*
          its meaning varied. */}
      <span
        role="gridcell"
        data-row-cell="age"
        data-tuple-age
        data-tuple-age-label={tuple.age.label || undefined}
        title={ageTitle ?? (tuple.age.label ? `${tuple.age.label}: ${tuple.age.text}` : undefined)}
        className="shrink-0 text-right text-xs tabular-nums text-slate-500 dark:text-slate-400"
      >
        {tuple.age.label && (
          <span className="mr-1 text-[10px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
            {tuple.age.label}
          </span>
        )}
        {tuple.age.text}
      </span>
      {/* THE MENU — per kind, and passed in. The tuple says what a row IS; the
          menu says what can be DONE to it, and a kind with nothing to offer is
          handed nothing rather than a `⋯` that opens an empty list.

          THE CELL IS UNCONDITIONAL AND THE MENU INSIDE IT IS NOT — the same
          split the marks track makes, and for the same reason. A row whose kind
          offers nothing must still occupy the track, or every row that does
          offer something lands its six preceding cells one column adrift of it.
          That alignment is what the grid is for. It is the LAST cell, so the
          `⋯` keeps one x in every section.
          
          So the three menu components — `RowActions`, `PlanActions`,
          `IssueRowActions` — render their button and their popup and NOT a cell
          of their own: this is the cell, and a nested one is something the grid
          role does not admit. Each keeps its own `relative` box, which is what
          floats the popup out over the rows below. */}
      <span role="gridcell" data-row-cell="do" className="relative flex w-5 shrink-0 items-center justify-end">
        {menu}
      </span>
      {extra}
    </li>
  );
}
