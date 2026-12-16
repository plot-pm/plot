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
import { createContext, useContext, type ReactNode } from 'react';
import { TicketHrefContext } from './PlanTicketKeys.tsx';
import type { TierLabel } from '@plot-pm/domain/rules/sprint-tier-groups';
import type { TupleLink, TupleRow as TupleRowData } from '../lib/tuple-row.ts';
import { KIND_ICON_PATH,
  linkTuplesOf,
  workChipSegments,
  statusTone,
} from '../lib/tuple-row.ts';
import type { RowKind } from '../../contract/schema.ts';
import type { ActivityPace } from '../lib/agent-rows/activity.ts';
import { ActivitySlot } from '../lib/agent-rows/marks.tsx';
import { LinkTupleView, MARKS_CELL, TUPLE_TRACKS, TupleLinkView } from './LinkTuple.tsx';

export { LinkTupleView, linkLabel, MARKS_CELL, TUPLE_TRACKS, TupleLinkView, type SegmentControl } from './LinkTuple.tsx';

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
