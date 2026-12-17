import type { MouseEvent } from 'react';
import { PlanTicketKeys } from './PlanTicketKeys.tsx';
import type { TupleLink, TupleSegment } from '../lib/tuple-row.ts';
import { splitBranch, LINK_ICON_PATH } from '../lib/tuple-row.ts';
import { boardUrl } from '../lib/board-path.ts';

/**
 * The tuple's tracks: marks, kind, item, where, status, by, age, do. `TupleRow.tsx` documents each track.
 */

export const TUPLE_TRACKS =
  'grid-cols-[1.5rem_4.5rem_minmax(12rem,auto)_1fr_8rem_minmax(0rem,auto)_4.5rem_var(--delivery-menu-track)]';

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
