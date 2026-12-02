// A ROW IS A TUPLE — the six slots every kind of row answers, and the
// projection of each kind into them.
//
// Why this is its own module, and not another function in `AgentList.tsx`: the
// projection is a pure decision about what a row SAYS, and the plan that
// introduced it names the file it would otherwise live in as the reason its
// last three attempts drifted — 5,664 lines, eleven commits on 2026-08-20
// alone, and a conflict on nearly every merge that day.
//
// THAT BET PAID. `Row`, `PlanRow` and `IssueRowView` are gone, and the slice
// that deleted them moved rendering ONLY: not one slot rule changed, because
// they were already landed, tested and stable here. What `AgentList.tsx` keeps
// are three ADAPTERS, each answering what only its call site knows — the marks,
// the menu, the second line a stuck branch takes.
//
// It carries no React, so the unit suite tests it as data — which is the other
// half of why the collapse was cheap: the hard decisions were testable without
// a browser, and the browser only had to confirm a layout.
import { GLYPH_PATH } from './glyphs.js';
import { elideMiddle, WORK_BRANCH_CHARS, isAgentFree, planIndexOf, planRefOfRow, planReference, releaseStageViewOf, supervisionCauseWord, type PlanIndex, type PlanLinkKey } from '@plot-pm/domain';
import type { LinkIconKind, PlanRef } from '@plot-pm/domain';
import { withLivenessBasis } from '@plot-pm/domain/rules/worker-liveness';
import type { AgentEntry, AgentRow, IssueRow, RowKind, SliceVerdict } from '../../contract/schema.js';

/** The index a caller with no cards or drafts in reach passes — resolves nothing, by design. */
const EMPTY_PLAN_INDEX: PlanIndex = planIndexOf({});

/**
 * One linked name in a row — slot 4, of which there may be several.
 *
 * `href` is "" where no honest address exists, and the consumer then renders
 * `label` as PLAIN TEXT rather than as a dead control. That is this board's
 * standing rule, stated at `AgentRow.pr.url` and again at `IssueRow.url`: a
 * fabricated URL is indistinguishable from a real one until it 404s.
 *
 * `what` names what the link POINTS AT — `plan`, `branch`, `pr`, `ticket`. It
 * is what makes a row of three links readable rather than three interchangeable
 * words: the requirement the plan states as *the artifact links are
 * associated*. A reader must know what they are about to open before they click.
 */
export interface TupleLink {
  /**
   * `wave` joined the four on 2026-08-20, and the reason is the defect it fixes.
   *
   * A blocked slice links the slice it waits on, and that link was typed
   * `what: 'plan'` — the nearest true value of the four — so it rendered the
   * checklist glyph and read as a link to the plan. Which is precisely the
   * failure the slice kind exists to end: **a slice rendered as something else
   * because no slot admitted it.** Every value here is a `RowKind`, and the
   * icon comes from `KIND_ICON_PATH[what]`, so a missing value is a wrong glyph
   * rather than a missing one — the kind of error that looks like a design.
   */
  what: 'plan' | 'branch' | 'pr' | 'ticket' | 'wave' | 'worktree' | 'release' | 'story' | 'sprint' | 'agent' | 'build' | 'external';
  label: string;
  href: string;
  /**
   * Whether the address is INTERNAL to the board — a plan file the board serves
   * at `/plan/<file>`, as against a page on the git host.
   *
   * Carried because the two want different anchors: an internal link opens a
   * modal on a plain click and navigates on a modified one, and an external one
   * always opens a new tab. Deriving it from the shape of `href` would be a
   * second parser for something the projection already knows.
   */
  internal?: boolean;
  /**
   * A plan link's own file — carried so the component that opens it needs no
   * second parse of `href` to recover what `planReference` already resolved.
   *
   * Only a `what: 'plan'` link ever sets this; every other kind's href is a
   * git-host or board URL with nothing to open as a modal.
   */
  file?: string;
  /**
   * A plan link's ticket keys, which render before the link, each as its own link to its ticket.
   *
   * Only a `what: 'plan'` link sets this; its `label` is then the slug alone.
   */
  keys?: readonly PlanLinkKey[];
}

/**
 * WHAT THE AGE MEANS — one clock, and the one exception that has to say so.
 *
 * Everything but an agent is aged from its LAST CHANGE, unlabelled, because
 * that is the rule. The schema had already reached half of this and written
 * down the reason: the comment on `AgentRow.waitingDays` argues that
 * *"overloading one field with two meanings is precisely the ambiguity that
 * makes `22d` (no commits for three weeks) unreadable beside `22d` (never
 * begun) — so the row labels it rather than merging it"*.
 *
 * The row did not label it. That is what `label` is for, and it is populated
 * exactly where the single rule does not apply:
 *
 *   - a NOT-STARTED row is aged from its plan's approval, which is not a change
 *     to the branch — nothing has changed, that is the point of the row;
 *   - an AGENT does not change, it ACTS, so there is no "last change" to read.
 *     It carries session age and idle, both labelled, because neither is a
 *     change either.
 *
 * So the label marks the exception rather than decorating the rule — the
 * inverse of the phase column, which was unlabelled *because* its meaning
 * varied.
 */
export interface TupleAge {
  /** The duration as the board says it — `45m`, `3h`, `2d`, `today`. */
  text: string;
  /** What clock it is, where that is not the rule. "" where it is. */
  label: string;
}

/**
 * The six slots, as data. One of these is what a tuple row renders.
 *
 * `[icon, kind, name, links*, status, age]` — and slot 4 is ZERO OR MORE, not
 * one. That is the one place the slot count bends, and it bends on purpose: a
 * branch carries no artifact link and a PR carries two (its plan and its
 * branch), so a fixed second slot would force a PR to drop one and the reader
 * would lose whichever lost. The plan states the requirement that outranks the
 * shape here — *every named thing in a row is a link, and there can be more
 * than two.*
 */
export interface TupleRow {
  kind: RowKind;
  /** Slot 2 — the kind, as a word a reader can see without hovering. */
  kindLabel: string;
  /**
   * Slot 3 — the item's own name, and slot 3 is what the row is DECIDING about.
   *
   * A PR's name is its number and its vehicle is the branch; a branch's name IS
   * the branch and its artifact slot is empty. That settles *subject versus
   * vehicle* by construction rather than as a table of cases per kind.
   */
  name: TupleLink;
  /**
   * A tally rendered BESIDE the name, never inside it — `(3)` for a plan row
   * heading three branches.
   *
   * Its own field rather than text appended to `name.label`, because the label
   * becomes the link's accessible name through `linkLabel`: a screen reader
   * would announce *Plan zucchini-glut (3)* as the destination, and the count is
   * a fact about the group rather than part of where the link goes.
   *
   * The `h3` this replaced kept it in a sibling `<span>` for the same reason.
   * Empty where there is nothing to count — a group of one states its size by
   * being one line.
   */
  tally?: string;
  /** Slot 4 — the related things, each linked and each saying what it is. */
  links: TupleLink[];
  /** Slot 5 — where this stands. One slot, whatever the kind. */
  status: string;
  /** Slot 6 — how long, and which clock where that is not the rule. */
  age: TupleAge;
}

/** The word slot 2 shows for each kind. */
export const KIND_LABEL: Record<RowKind, string> = {
  // `Ticket`, and it said `Story` until 2026-08-20. A story is a Plot artefact —
  // an umbrella over several plans, tracked in `docs/stories` — and this row is
  // an ISSUE on the git host that no plan references yet. Two different things,
  // and the row was labelled with the name of the other one.
  ticket: 'Ticket',
  plan: 'Plan',
  pr: 'PR',
  build: 'Build',
  agent: 'Agent',
  branch: 'Branch',
  release: 'Release',
  wave: 'Slice',
};

/**
 * The glyph slot 1 shows for each kind — a SECOND channel, never the only one.
 *
 * The icon exists so a reader recognises the kind at a glance; slot 2 states it
 * in a word so recognition never DEPENDS on decoding a symbol. Both, because
 * the defect this replaces was a kind stated in a tooltip — one channel, and a
 * hover-only one at that.
 */
/**
 * ONE CHARACTER SET, and the reason is measured. The first version mixed emoji
 * (`🎫 📋 🏷`) with symbol characters (`⇅ ⚙ ⬡ ⑂`), and emoji **render in system
 * colour and ignore CSS** — so three of seven appeared yellow-orange while four
 * were grey, and the emoji brought their own metrics so the leading track changed
 * width by kind. Reported from a screenshot, then reproduced on the mock.
 *
 * These are SVG path data rather than glyphs, so the icon takes its colour from
 * `currentColor` and its size from the markup. Shapes follow Octicons (MIT) —
 * a git host's vocabulary for a git host's objects, which a reader already knows:
 * the fork for a branch, the arrow pair for a pull request, the circle for an
 * issue. The paths live in `glyphs.ts`, the one table the cards read too.
 */
export const KIND_ICON_PATH: Record<RowKind, string> = GLYPH_PATH;


/**
 * The glyph a LINK wears for what it points at — slot 4's icons.
 *
 * Mostly `KIND_ICON_PATH`, because most `what` values name a kind and a reader
 * who learns the fork means *branch* should read it in both columns. **`worktree`
 * is the exception, and it is why this table exists**: a worktree is a PLACE on
 * this machine, not a board object, so it has no `RowKind`; its glyph is
 * `GLYPH_PATH.worktree`. It was
 * the first `what` that broke the coincidence `what ⊆ RowKind`, and TypeScript
 * said so rather than letting a row render a missing icon.
 */
export const LINK_ICON_PATH: Record<TupleLink['what'], string> = {
  plan: KIND_ICON_PATH.plan,
  branch: KIND_ICON_PATH.branch,
  pr: KIND_ICON_PATH.pr,
  ticket: KIND_ICON_PATH.ticket,
  wave: KIND_ICON_PATH.wave,
  worktree: GLYPH_PATH.worktree,
  release: GLYPH_PATH.release,
  story: GLYPH_PATH.story,
  sprint: GLYPH_PATH.sprint,
  agent: GLYPH_PATH.agent,
  build: GLYPH_PATH.build,
  external: GLYPH_PATH.external,
};

/** The tuple kind each link icon kind draws as. A slice is `wave`, the kind the tuple rows already use for it. */
const TUPLE_WHAT: Readonly<Record<LinkIconKind, TupleLink['what']>> = {
  plan: 'plan',
  slice: 'wave',
  branch: 'branch',
  pr: 'pr',
  ticket: 'ticket',
  story: 'story',
  sprint: 'sprint',
  release: 'release',
  worktree: 'worktree',
  agent: 'agent',
  build: 'build',
  external: 'external',
};

/**
 * The tuple kind of a link whose target `linkIconKind` named.
 *
 * @param kind - the icon kind of the link's target.
 * @returns the segment kind, or `null` where the target names no kind of place.
 */
export const tupleWhatOf = (kind: LinkIconKind | null): TupleLink['what'] | null => (kind === null ? null : TUPLE_WHAT[kind]);

/**
 * How many characters of a branch name are kept at the TAIL when the slot is
 * too narrow to hold all of it.
 *
 * Twelve, measured against the names this fleet actually carries:
 * `agent-rows-line-up` and `acting-buttons-pin-the-double-click` share the
 * prefix `feature/` and diverge immediately, but the six branches of
 * `feature/opus5-hardening-*` share twenty-four characters and differ only
 * after them — `challenge-budget`, `longhorizon`, and so on. Twelve is enough
 * to separate every pair of those six and short enough that it never eats the
 * head on a slot wide enough to matter.
 */
export const BRANCH_TAIL_CHARS = 12;

/**
 * Split a branch name into the part that may be clipped and the part that must
 * not be.
 *
 * The elision is in the MIDDLE, and that is the whole decision rather than a
 * detail of it. Branch names here share long prefixes and differ at the tail —
 * `feature/opus5-hardening-…` covers six branches — so end-truncation renders
 * all six identically, which reads as SIX DUPLICATE ROWS rather than as
 * truncation. That is worse than no truncation at all, because the reader
 * cannot tell that anything was hidden.
 *
 * Returned as two strings rather than one elided string, because the slot's
 * width changes with the window, and a character budget computed in JavaScript
 * would need a `ResizeObserver` on a view that already repaints every four
 * seconds and would be wrong for one frame on every load. The consumer renders
 * the head with `truncate` (which clips at whatever width the browser gives it,
 * adding its own ellipsis) and the tail with `shrink-0`, so the BROWSER decides
 * where the fold falls and the last twelve characters always survive.
 *
 * A name short enough to fit whole yields an empty tail, so a short branch never
 * gains an ellipsis it did not need.
 *
 * IT LIVES HERE, WITH THE SLOT RULES, since `one-component-renders-every-row`.
 * It was `BranchName`'s in `AgentList.tsx`, and the collapse deleted that
 * component — at which point this function had no caller for the length of one
 * commit, and the middle-elision it exists to provide was silently gone: a long
 * branch clipped at the END, which is the six-duplicate-rows defect its own
 * docstring names. A browser test caught it. The function is not the property;
 * *two names sharing a long prefix stay distinguishable* is, and that property
 * belongs to whatever renders a branch name.
 */
export function splitBranch(
  branch: string,
  tailChars: number = BRANCH_TAIL_CHARS,
): { head: string; tail: string } {
  // Nothing to protect: the whole name is shorter than the tail budget, so it
  // is all head and `truncate` has nothing to do.
  if (branch.length <= tailChars) return { head: branch, tail: '' };
  return {
    head: branch.slice(0, branch.length - tailChars),
    tail: branch.slice(branch.length - tailChars),
  };
}

/**
 * One segment of a link tuple: one linked name inside the tuple's bordered pill.
 *
 * `href` is "" where the payload holds no address, and the segment is then text.
 */
export interface TupleSegment {
  what: TupleLink['what'];
  label: string;
  href: string;
  /** Whether the address is a plan file the board serves, as on `TupleLink`. */
  internal?: boolean;
  /** A plan segment's own file, as on `TupleLink`. */
  file?: string;
  /** The tracker key a ticket segment links to; absent on every other segment. */
  ticketKey?: string;
  /** Whether the segment shows its kind's glyph. A ticket segment after another ticket segment shows none. */
  icon: boolean;
  /**
   * How the label gives way in a narrow slot: `whole` never truncates, `middle` keeps `tail` and clips `head`,
   * `end` clips at the end, and `elided` shows `head`, the label already shortened by `elideMiddle`.
   */
  fit: 'whole' | 'middle' | 'end' | 'elided';
  /** The part of the label that may clip; the shown text where `fit` is `elided`. The whole label otherwise. */
  head: string;
  /** The part of the label that never clips. "" where `fit` is not `middle`, or where the label is short. */
  tail: string;
}

/**
 * The segment a link draws as.
 *
 * A PR or ticket number never truncates; a branch folds in the middle, through `splitBranch`; every other label clips
 * at the end.
 *
 * @param link - the link, without its ticket keys.
 * @param tailChars - the branch tail budget, `BRANCH_TAIL_CHARS` by default.
 */
export const segmentOf = (link: TupleLink, tailChars: number = BRANCH_TAIL_CHARS): TupleSegment => {
  const plain = { what: link.what, label: link.label, href: link.href, internal: link.internal, file: link.file };
  if (link.what === 'branch') return { ...plain, icon: true, fit: 'middle', ...splitBranch(link.label, tailChars) };
  return { ...plain, icon: true, fit: link.what === 'pr' || link.what === 'ticket' ? 'whole' : 'end', head: link.label, tail: '' };
};

/**
 * A segment that shows `shown` in place of its label, and keeps the whole label for its title, its hooks and its link.
 *
 * @param segment - the segment, as `segmentOf` drew it.
 * @param shown - the text to show, such as `elideMiddle(segment.label, max)`.
 * @returns the segment unchanged where `shown` is the label, else the segment with `fit: 'elided'` and `head: shown`.
 */
export const elidedSegment = (segment: TupleSegment, shown: string): TupleSegment =>
  shown === segment.label ? segment : { ...segment, fit: 'elided', head: shown, tail: '' };

/**
 * A Work items chip's segments: a branch segment shows its name through `elideMiddle` at `WORK_BRANCH_CHARS`, and
 * every other segment stays as drawn.
 *
 * @param segments - one tuple from `linkTuplesOf`.
 * @returns the segments, with each branch segment elided.
 */
export const workChipSegments = (segments: readonly TupleSegment[]): TupleSegment[] =>
  segments.map((s) => (s.what === 'branch' ? elidedSegment(s, elideMiddle(s.label, WORK_BRANCH_CHARS)) : s));

/**
 * The tuple one artifact draws as on the Delivery tab: its segments, in order.
 *
 * A plan or story with ticket keys answers one ticket segment per key, then its own segment. Every other artifact
 * answers its own segment alone. An artifact with an empty `href` answers a text segment.
 *
 * @param artifact - the artifact's kind, label, address and, for a plan or story, its ticket keys.
 * @param ticketHref - resolves a tracker key to its address, or `undefined` where the board holds none.
 * @param tailChars - the branch tail budget, `BRANCH_TAIL_CHARS` by default.
 * @returns the segments of the one tuple.
 */
export const artifactTuple = (
  artifact: TupleLink,
  ticketHref: (key: string) => string | undefined,
  tailChars: number = BRANCH_TAIL_CHARS,
): TupleSegment[] => linkTuplesOf([artifact], ticketHref, tailChars)[0];

/**
 * Group a row's links into link tuples, each a list of segments in the order they draw.
 *
 * A PR and the branch right after it form one tuple, PR first. A plan link with ticket keys forms one tuple of one
 * ticket segment per key, then the plan segment. Every other link is a tuple of its own.
 *
 * A ticket segment's label is the printed key and never truncates. Its `href` is `ticketHref(key)`, or "" where that
 * answers nothing, so an unresolved key stays text.
 *
 * @param links - slot 4's links, in their row order.
 * @param ticketHref - resolves a tracker key to its address, or `undefined` where the board holds none.
 * @param tailChars - the branch tail budget, `BRANCH_TAIL_CHARS` by default.
 * @returns the tuples, in the order of `links`.
 */
export const linkTuplesOf = (
  links: readonly TupleLink[],
  ticketHref: (key: string) => string | undefined,
  tailChars: number = BRANCH_TAIL_CHARS,
): TupleSegment[][] => {
  const tuples: TupleSegment[][] = [];
  for (let i = 0; i < links.length; i += 1) {
    const link = links[i];
    const next = links[i + 1];
    if (link.what === 'pr' && next?.what === 'branch') {
      tuples.push([segmentOf(link, tailChars), segmentOf(next, tailChars)]);
      i += 1;
      continue;
    }
    const tickets = (link.keys ?? []).map(({ key, text }, n): TupleSegment => ({
      what: 'ticket', label: text, href: ticketHref(key) ?? '', ticketKey: key,
      icon: n === 0, fit: 'whole', head: text, tail: '',
    }));
    tuples.push([...tickets, segmentOf(link, tailChars)]);
  }
  return tuples;
};

/**
 * Minutes as the board says them: `45m`, `3h`, `2d`, `5mo`.
 *
 * THE MONTHS ARM IS NOT A NEW RULE — it is this estate's existing one, reaching
 * the last clock that lacked it. Three things age a duration here: `humanAge`
 * writes the server's prose notes, `waitingLabel` writes the waiting column, and
 * this writes the row's age cell. `waitingLabel` already scales, and its
 * docstring names the defect — *"waiting 180d is arithmetic the reader has to
 * do"* — with a test titled *"scales the unit so a wait never reads 180d"*. The
 * rule was stated and ratified for the sibling clock; this one was left behind.
 *
 * Measured on this estate 2026-08-28, 27 remote branches: nine under a day and
 * eleven past thirty, tailing to 165 days. Rendered in days that column reads
 * `119d 120d 92d 165d` — four three-digit numbers a reader decodes one at a
 * time, which is the plan's own *"noise at 80"* arriving at 31 rows. Scaled, an
 * idle branch differs from an active one in the character the eye lands on
 * first, which is what *at a glance* means.
 *
 * SIXTY DAYS, matching `waitingLabel` to the day. Any other threshold would put
 * a third scale in a column whose whole argument is one vocabulary — the reason
 * `statusTone` keys on the word rather than the state.
 *
 * It also fixes a latent overflow: `TupleRow` budgets slot 6 as *"an age is four
 * characters"* and the cell is `shrink-0`, so a fifth character pushes the grid
 * rather than truncating. Days already broke that budget — every branch past
 * 999 days rendered `1000d` and shifted its row one column wide.
 *
 * The new tail is bounded but not infinite: `100mo` is five characters again at
 * 3000 days, which is 8.2 years against a repository whose first commit is
 * 2026-02-07. `waitingLabel` carries the identical unbounded tail, and a fourth
 * unit to close it would restore the extra vocabulary this arm exists to avoid.
 */
export function tupleAgeText(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 60) return `${d}d`;
  return `${Math.floor(d / 30)}mo`;
}

/** Days in the unit that reads: `today`, then days, then months. */
export function tupleWaitText(days: number): string {
  if (days < 1) return 'today';
  if (days < 60) return `${days}d`;
  return `${Math.floor(days / 30)}mo`;
}

/**
 * The colour slot 5 wears for a status, or "" for the ordinary tone.
 *
 * **Restored 2026-08-20** — it was lost in `one-component-renders-every-row`,
 * which replaced three row components with one grid and kept the WORDS while
 * dropping the tones. Reported from a screenshot; measured, `conflicts`, `green`
 * and `no checks` all rendered the identical grey.
 *
 * The palette is the deleted `PrCell`'s, verbatim, and so is its rule: **the
 * state is a WORD and colour only reinforces it**, for the two values a reader
 * acts on. Everything else keeps the ordinary tone — a third and fourth colour
 * would make the column a legend to learn rather than a word to read, and
 * `unknown` renders no word at all for the reason stated at `prStatus`.
 *
 * Keyed on the WORD rather than on `pr.state`, because slot 5 holds one string
 * whatever the kind: a slice's `blocked`, a worker's `failed` and a PR's
 * `conflicts` are all *something is wrong here*, and a reader scanning the
 * column should see one vocabulary. That is the collapse's own argument applied
 * to colour — one grid, one status slot, one tone rule.
 */
export function statusTone(status: string): string {
  // The bad news: a conflict, a failing build, a worker that died, a slice that
  // cannot start. `blocked` is deliberately NOT here — an earlier slice holding
  // this one back is the system working, not a fault, and its note already
  // carries the dimmed `time` tone.
  if (/^(conflicts|checks failing|failed|stalled)/.test(status)) {
    return 'text-rose-700 dark:text-rose-400';
  }
  // The good news, and the only other colour: green checks, finished work, and
  // a branch that can be started — the state a reader ACTS on.
  //
  // `start work` joins this branch for the reason `green` is here: the rule is
  // *colour what a reader acts on*, not *colour the problem*, and a PR you can
  // merge and a branch you can start are the same prompt in one column. Still
  // two colours, not three — a word moves into a group that exists.
  //
  // `eligible` remains here for SLICE rows, which still display the slice verdict.
  // Branch rows no longer display `eligible` — they display `start work` instead
  // — but slice rows still show the slice-ordering verdict, and an eligible slice
  // is green news: `an-eligible-wave-takes-the-actionable-tone` settled that.
  if (/^(green|delivered|finished|start work|eligible)/.test(status)) {
    return 'text-emerald-700 dark:text-emerald-500';
  }
  return '';
}

/**
 * The status word for a row's PR condition — slot 5's vocabulary for a PR.
 *
 * `unknown` yields "" rather than the word *unknown*: the host could not report
 * it, and a row that prints its own ignorance as a status has said nothing in
 * a slot a reader scans. Absent renders as absent.
 */
export function prStatus(pr: NonNullable<AgentRow['pr']>): string {
  // `draft` IS NOT A STATE, and the collapse is what forced that distinction.
  //
  // This returned `'draft'` before consulting the state, on an argument that was
  // sound while slot 5 was the ONLY place a PR's condition appeared: *is this
  // offered for review* outranks *what is it waiting for* in one slot, because
  // a draft is not yours to look at yet whatever its CI says.
  //
  // The row now has two places. `PrCell` used to render draft and state as two
  // badges — deliberately, and `agents-tab` pins it: *folding draft into the
  // state would rebuild the short-circuit that kept WAITING ON A MACHINE empty
  // for three releases*, since the classifier used to return on every draft
  // before the checks were read. The collapse kept that badge, beside slot 5.
  //
  // So the precedence has nothing left to arbitrate: the draft flag has its own
  // element and slot 5 carries the CHECK STATE, which is the fact no other
  // element on the row states. Two facts, two places — which is what the
  // independence argument asked for all along, and what one slot could not give
  // it.
  switch (pr.state) {
    case 'green': return 'green';
    case 'pending': return 'CI running';
    case 'failing': return 'checks failing';
    case 'none': return 'no checks';
    case 'conflicts': return 'conflicts';
    // ABANDONED, and the word says what happened rather than what the checks
    // said when it stopped. `green` on a closed PR is the row claiming *ready*
    // about work somebody decided against.
    case 'closed': return 'closed';
    default: return '';
  }
}

/**
 * The state a PR object reports, as the wire carries it — `AgentRow.pr.state`.
 *
 * Named so the fold below can take a list of them without spelling the enum
 * twice; `PrStateSchema` in the contract is the one authority for the values.
 */
export type PrState = NonNullable<AgentRow['pr']>['state'];

/**
 * What a FOLDED PLAN says about the PR states beneath it — one worst-case word,
 * with a count where more than one branch carries it.
 *
 * A collapsed plan head shows its phase and nothing about the branches under it,
 * so a folded group gives a reader no reason to open it even when a PR two rows
 * down is red. Reported from the live board as *"Wo ist 304?"* — a failing PR
 * sitting under a plan row that read only `Discovery`. This is that orientation:
 * the plan is canonical and slot 5 keeps its phase; this rides BESIDE it.
 *
 * ## The precedence — `conflicts > failing > pending > (green/quiet)`
 *
 * `conflicts` outranks `failing` for the reason `rowKind` already gives it
 * precedence: no PR resolves a conflict, so the errand is a REBASE and it is the
 * reader's, where a failing check is the machine's report on work already
 * pushed. A plan carrying both should send the reader to the harder errand.
 *
 * `pending` is included — a running build is not an errand, but *a machine is
 * working here* is worth a folded reader knowing. The consumer renders it
 * DIMMER than the two actionable words; this function only reports which word.
 *
 * ## What earns NO word — the quiet states, and why they are one set here
 *
 * `green`, `none`, `unknown` and `closed` all return `null`: nothing to act on.
 * A badge on every plan is a badge nobody reads, and *green plans get no badge*
 * is the decision this enforces. `none`/`unknown` are the host declining to
 * answer — a row printing its own ignorance in a slot a reader scans has said
 * nothing, the rule `prStatus` states for `unknown`. `closed` is abandoned
 * work, not a state a reader chases.
 *
 * A branch with NO PR at all contributes no state — a plan of unstarted
 * branches folds to nothing, which is right: there is no PR errand to hide.
 *
 * ## The WORD, not `pr.state`
 *
 * It returns `prStatus`'s vocabulary (`conflicts`, `checks failing`, `CI
 * running`) rather than the raw enum, so slot 5 reads ONE vocabulary whether the
 * word came from a single branch or a fold of five — the collapse's own argument
 * for `statusTone` being keyed on the word.
 */
export function planPrAggregate(
  states: readonly (PrState | null | undefined)[],
): { word: string; count: number; state: PrState } | null {
  // The order IS the precedence — the first state present in the fold wins, and
  // its count is how many branches carry exactly it. `green`/`none`/`unknown`/
  // `closed` are absent from this list on purpose: they earn no word, so a fold
  // of only those states falls through and returns null.
  const RANKED: PrState[] = ['conflicts', 'failing', 'pending'];
  for (const state of RANKED) {
    const count = states.filter((s) => s === state).length;
    if (count > 0) {
      // The WORD from the same table a single-row plan reads, so the fold and a
      // lone branch say the same thing for the same state. `prStatus` takes a PR
      // object; only `state` decides the word, so a minimal one suffices.
      return { word: prStatus({ number: 0, url: '', draft: false, state, states: [state], author: '' }), count, state };
    }
  }
  return null;
}

/**
 * A plan reference, resolved through `index`, as the `TupleLink` the row
 * renders — or null where the reference is itself null.
 *
 * INTERNAL always: every address this produces is the board's own
 * `/plan/<file>` route. `href: ''` where `planReference` resolves no file —
 * a planless branch, or a plan neither the reference nor the index can name —
 * and the name then travels as text, by the rule at the top of this file.
 */
function planTupleLink(ref: PlanRef | null, index: PlanIndex): TupleLink | null {
  if (ref === null) return null;
  const answer = planReference(ref, index);
  return {
    what: 'plan',
    label: answer.slug,
    keys: answer.keys,
    href: answer.href ?? '',
    internal: true,
    // `href` is `/plan/<encoded basename>` or `''`; decoding its one segment
    // recovers the basename `onOpenPlan` takes, with no second resolution.
    file: answer.href !== null ? decodeURIComponent(answer.href.replace(/^\/plan\//, '')) : undefined,
  };
}

/**
 * The plan link a row carries, resolved through `index` — or null where the
 * row names no plan.
 */
function planLink(row: AgentRow, index: PlanIndex): TupleLink | null {
  return planTupleLink(planRefOfRow(row), index);
}

/** The branch link a row carries. `branchUrl` is "" for a merged ref. */
function branchLink(row: AgentRow): TupleLink {
  return { what: 'branch', label: row.branch, href: row.branchUrl };
}

/**
 * Project a server row into its six slots.
 *
 * READS `row.kind`, never re-decides it. The kind is the server's judgement —
 * see `RowKindSchema` for why — and this function's job is to lay out the slots
 * that judgement implies, not to form a second opinion about it. A row arriving
 * with a kind this function does not expect still renders: the `default` arm
 * treats it as a branch, which is what an unrecognised row most nearly is, and
 * it is the same fallback the schema's own default states.
 *
 * The three arms differ in ONE decision — which fact is the item and which are
 * artifacts — and that is the whole content of *subject versus vehicle*:
 *
 *   - a `pr` names the PR and links its plan and its branch (three links);
 *   - a `release` names its version if the row knows one, else its PR, and
 *     links the branch;
 *   - a `branch` names the branch and links its plan.
 */
/**
 * Slot 5's word, qualified by WHY the supervisor left the desk without a worker.
 *
 * A SECONDARY WORD ON AN EXISTING STATUS, never a replacement for one — the
 * shape `worker_activity` already set: *"the enum is untouched, and only the
 * rendered word differs."* The status keeps deciding what it decided; this adds
 * the fact that made three of those statuses indistinguishable.
 *
 * THE DEFECT THIS RENDERS, measured 2026-09-27. A desk deferred on
 * `no-headroom`, a desk the fleet is restarting after `no-progress`, and a desk
 * that has spent its correction budget all look the same on the board — a desk,
 * a claim, no live pid — and `/api/fleet` carried no cause at all. An operator
 * intervened on two such desks that day; the fleet had already restarted one and
 * correctly deferred the other.
 *
 * READ, NEVER DERIVED. The word comes from `supervisionCauseWord` in the domain
 * and the cause from the daemon's tick. This function chooses only WHERE it
 * shows, which is the one thing a projection may decide.
 *
 * IT MOVES NO ROW AND CHANGES NO SECTION. Placement reads `AgentState` through
 * `isBrokenState`, which this does not touch: the plan gates any placement change
 * on a payload reading showing a row misplaced, and the measured distribution
 * found none.
 *
 * NULL FALLS STRAIGHT THROUGH, so a row from an older server, a desk the tick
 * did not judge, and a report too old to count all render exactly as the board
 * did before the field existed.
 *
 * @param status - the word slot 5 had already settled on.
 * @param cause - the cause the tick reported, or null where it judged no desk.
 * @returns the status, qualified where there is a cause to qualify it with.
 */
export function statusWithCause(status: string, cause: AgentRow['supervisionCause']): string {
  if (!cause) return status;
  const word = supervisionCauseWord(cause);
  // NO STATUS TO QUALIFY IS THE COMMON CASE, and it is the population this
  // exists for. `workerStatus` answers "" for `none` and `elsewhere` — a desk
  // with no live worker, which is every desk the supervisor defers or gives up
  // on — so the cause becomes the whole word rather than a suffix on nothing.
  if (status === '') return word;
  // THE CAUSE IS NOT REPEATED BACK AT A STATUS THAT ALREADY SAYS IT. A live
  // worker renders `working` from both sides, and `working · working` is a row
  // that looks broken to the reader it was meant to inform.
  if (status === word) return status;
  return `${status} · ${word}`;
}

export function tupleFromRow(row: AgentRow, agent?: AgentEntry | null, index: PlanIndex = EMPTY_PLAN_INDEX): TupleRow {
  const age: TupleAge =
    // A NOT-STARTED row is aged from its plan's approval, and it says so. The
    // rule is *since last change*, and nothing has changed here — that is what
    // the row reports. So this is an exception and wears its label, exactly as
    // the agent's two clocks do.
    row.ageMinutes === null && row.waitingDays !== null
      ? { text: tupleWaitText(row.waitingDays), label: 'waiting' }
      : { text: row.ageMinutes === null ? '' : tupleAgeText(row.ageMinutes), label: '' };
  const plan = planLink(row, index);
  // THE SUPERVISION CAUSE QUALIFIES WHATEVER SLOT 5 SETTLED ON, at the ONE point
  // that decides it for every kind. Applied here rather than inside `stateStatus`
  // because that function owns a PRECEDENCE — startability, then quiet kind, then
  // the git state — and the cause competes with none of them: it says why a desk
  // has no worker, which is a different question from what the branch is.
  const status = statusWithCause(
    row.pr ? prStatus(row.pr) : stateStatus(row),
    row.supervisionCause,
  );
  // THE KIND FALLS BACK TOO, and it used to be the only one of the three that
  // did not. `icon` and `kindLabel` each guarded against a kind this projection
  // does not know while `kind` itself passed the raw value through — so a row
  // arriving WITHOUT the field rendered a branch's glyph and a branch's word
  // beside `data-tuple-kind` and `data-kind` attributes that were absent
  // entirely, which is a row that looks right and cannot be found.
  //
  // `RowKindSchema.default('branch')` fills it for every row that comes through
  // the parser, and that is most of them. It is not all of them: a suite that
  // fulfils `/api/fleet` from a literal serves rows the schema never saw, and
  // twelve of this estate's browser tests do exactly that. The fallback belongs
  // where the other two already are — one place that answers *what is this row
  // when the field is missing*, rather than two that answer it and one that
  // does not.
  //
  // `'branch'` because that is the value the contract names, for the reason it
  // names: an unrecognised row most nearly IS a branch. This is emphatically
  // not the renderer-side derivation the contract declines — it does not look
  // at `row.pr`, `row.issue` or `row.planFile`, and it cannot reclassify a row
  // the server DID label. It fills one absent field with the one value the
  // contract says an absent field means.
  const kind: RowKind = row.kind && row.kind in KIND_LABEL ? row.kind : 'branch';
  const base = { kind, 
    kindLabel: KIND_LABEL[kind] ?? KIND_LABEL.branch, status, age };

  if (kind === 'pr' && row.pr) {
    // THREE LINKS, and this is the row the varying slot count exists for. The
    // PR is the item; its plan and its branch are both artifacts, both worth
    // opening, and both already on the row — measured on the live pulse, a PR
    // row carries `plan`, `planFile`, `branch`, `branchUrl` and `pr`. Nothing
    // new is fetched; what was missing is that only some of them rendered, and
    // only one of those was a link.
    return {
      ...base,
      name: prLink(row.pr),
      // AND ITS SLICE, where the branch belongs to one — the same artifact the
      // agent row carries, and present on the row all along as `row.wave`.
      //
      // Not every PR has one: a PR on a planless branch reaches the board
      // through a different loop (`changeset-release/main` and `idea/*` come
      // that way) and carries `wave: ''`. So the slot is zero-or-more here too,
      // and the mock holds one of each.
      //
      // NARROWEST FIRST, CONTAINER LAST — slice → branch → plan.
      //
      // This read plan → slice → branch until 2026-08-22, described as *the
      // chain narrowing*. Both orders are internally coherent; what settled it
      // is which end of the chain the reader is looking for. Slot 4 is read
      // beside a NAME that is already the widest thing on the row, so opening
      // with the plan spends the first position on context the row has given —
      // and the plan is the one artifact every kind shares, so leading with it
      // made the column start the same way on every row.
      //
      // The specific thing first means slot 4 differs where the rows differ,
      // and the plan closes each list as the answer to *and what is this part
      // of*. Applied to every arm, so the column reads one direction throughout.
      links: [
        ...(row.wave ? [{ what: 'wave' as const, label: row.wave, href: '' }] : []),
        branchLink(row),
        ...(plan ? [plan] : []),
      ],
    };
  }

  if (kind === 'release') {
    // A release NAMES ITS VERSION where the row knows one, and its PR number
    // otherwise. The version is the thing a reader is deciding about — *is
    // 2.7.0 ready* — and the PR is how it gets there; where no version has
    // been read, the number is the honest name rather than an invented tag.
    //
    // THE FALLBACK SAYS SO WITH A `#`. A bare `300` where a version usually sits
    // reads like a version — a truncated `3.0.0`, a major nobody typed — and the
    // one row this matters most on (`changeset-release/main`, the control a person
    // reaches for at the end of a sprint) is the one that must never be decoded.
    // The `#` is the universal mark for a PR reference, so `#300` cannot be read
    // as the version the slot otherwise holds; the version case stays UNPREFIXED
    // because it IS a version, not a reference to one. This is the plan's last
    // test: *falls back to the PR number and says so, rather than showing a
    // number that reads like a version*.
    const version = releaseVersion(row);
    const stage = releaseStageViewOf(row.releaseStage);
    return {
      ...base,
      status: stage === null ? base.status : stage.label,
      name: version && row.pr
        ? { what: 'pr', label: version, href: row.pr.url }
        : row.pr
          ? { what: 'pr', label: `#${row.pr.number}`, href: row.pr.url }
          : { what: 'branch', label: row.branch, href: row.branchUrl },
      // THE PR IS AN ARTIFACT, and this is where it belongs. A release row
      // rendered `no checks 240` — the number inside the STATUS cell, which is
      // the *"you cannot put the links to associated artifacts into the status
      // row"* defect. Where the version names the row the PR is a second
      // destination; where the PR already names it, only the branch is left.
      links: row.pr
        ? (releaseVersion(row) ? [prLink(row.pr), branchLink(row)] : [branchLink(row)])
        : [],
    };
  }

  if (kind === 'plan') {
    // A PLAN AWAITING APPROVAL, on its own `idea/` branch — the one plan row the
    // SERVER emits. Every other plan row is assembled by the client from the
    // branches under it (`tupleFromPlan`); this one exists because an idea
    // branch's PR *is* the plan, and `rowKind` says so.
    //
    // The plan is the subject, so slot 3 names it and the PR and branch are its
    // artifacts — the same split a PR row makes, with the roles exchanged: there
    // the PR is the item and the plan is where it came from; here the plan is the
    // item and the PR is how it gets approved.
    //
    // `planFile` is the branch's own plan, which the plan route can read — so
    // the name links where it resolves and stays text where it does not, by the
    // rule `planLink` states.
    return {
      ...base,
      name: plan ?? branchLink(row),
      // THE PHASE WINS SLOT 5, and this arm is where that rule was missing.
      //
      // Measured on the live board 2026-09-09: `PLAN
      // an-adopting-repo-installs-its-gates  865  green  draft  46m`, three
      // Draft plans each reporting their PR's CI. `base` computes `row.pr ?
      // prStatus(row.pr) : stateStatus(row)`, and an idea branch's PR *is* the
      // plan — so `row.pr` is always truthy and the ternary never reaches
      // `stateStatus`. Slot 5 held a fact about a build, on a row about a
      // decision nobody has taken.
      //
      // `tupleFromPlan` states the rule this restores — *"the phase belongs
      // HERE, and this is the object it describes"*, written to move the phase
      // off 71 branch rows and on to the plan row. It succeeded for the rows
      // the CLIENT assembles and never reached this arm, so the estate's own
      // principle was violated by the same shape that fixed it.
      //
      // BOTH ARMS READ `AgentRow.phase`. `rows.tsx` feeds the client arm
      // `group.rows[0]?.phase ?? ''` — the identical field — which is what
      // makes *the two arms agree* a property rather than two fixtures that
      // happen to match. The word is `Discovery`, not `Draft`: `phase` is the
      // board's five-column partition, derived from the pair of plan phase and
      // branch git state, never from the plan file's lifecycle state alone.
      //
      // NULL FALLS BACK TO THE PR, and that is a decision rather than an
      // oversight. `phase` is nullable — *"null where no phase can honestly be
      // named"* — and absent is not false: null means UNKNOWN, so deferring to
      // the PR's state declines to overwrite a known fact with an unknown one.
      // An unconditional assignment would blank a cell that says `green`
      // today, which is a regression a reader reports, and the contract's
      // *renders empty* is about the phase FACT rather than about the slot.
      //
      // THE CI STATE IS DEMOTED, NOT DELETED — a red plan PR blocks its own
      // approval, so it stays worth reaching. It needs nothing here: the PR is
      // already an artifact link below, and `Row` renders its state and draft
      // flag as badges beside slot 5, the same `statusExtra` shape
      // `rows.tsx:715` argues for the client arm's PR fold — *"a second
      // element in the same cell, so `tupleFromPlan`'s phase is never at
      // risk"*. `TupleRow.status` is a `string`; a second element is the
      // rendering layer's concern and not this projection's.
      status: row.phase ?? base.status,
      // PR THEN BRANCH — narrowest first, container last.
      //
      // Reported from the live board: *"Plan shows PR before Branch, but Wave
      // shows Branch before PR — how do we align that"*, on a screen holding
      // both. `PLAN the-plan-is-the-wave  305  idea/the-plan-is-the-wave` sat
      // four rows above `WAVE Modelled  feature/a-wave-is-a-kind  304`, the
      // same two artifacts in opposite orders.
      //
      // The rule is stated on the `pr` arm — *"ordered plan → wave → branch,
      // which is the chain narrowing: the plan holds the wave, the wave holds
      // the branch"* — and the `wave` arm adds where the PR falls: *"AND ITS
      // PR, last — the destination a reader goes to in order to act"*. Both
      // halves put the container before the thing it contains and the ACTION
      // at the end. This arm was the only one ordered against them, and no
      // argument for it was ever recorded.
      links: [...(row.pr ? [prLink(row.pr)] : []), branchLink(row)],
    };
  }

  if (kind === 'build') {
    // A BUILD IS THE RUN, not the branch it ran on — and its artifacts are
    // *branch and optionally PR*, which is the rule the plan settled.
    //
    // This arm did not exist until 2026-08-20, and `tupleFromBuild` beside it
    // had **no caller**: a build row arrives from the server as an `AgentRow`,
    // so it fell through to the branch fallback below. Measured on the mock, the
    // row read `BUILD  feature/a-build-is-running  | CI is running for PR #283 |
    // CI running 283` — the branch as the subject, a sentence where the
    // artifacts belong, and the PR number inside the status cell.
    //
    // ## The name should link to the pipeline run, and CANNOT yet
    //
    // *"Build hat name mit link auf Jenkins oder Github pipeline"* — right, and
    // the address is **not on the wire**. `AgentRow.pr` carries `number`, `url`,
    // `draft` and `state`; nothing carries a checks or run URL, and the host
    // adapter is not asked for one.
    //
    // So the name renders as TEXT, by the rule this board applies without
    // exception: a fabricated URL is indistinguishable from a real one until it
    // 404s, and `CardPrSchema` states the same refusal for the same reason —
    // *"the same arithmetic produces a confidently wrong link for GitHub
    // Enterprise or a self-hosted Bitbucket"*. Guessing
    // `<repo>/pull/<n>/checks` would be that guess.
    //
    // `CI 283` names the run by the PR it ran for, which is the only identity
    // this row holds. An invented `CI:1860` is what `tupleFromBuild`'s own
    // fixture used and what nothing can supply.
    //
    // What is missing to finish it: a `checksUrl` on the PR object, filled by
    // the git-host adapter on the SERVER — GitHub answers it per PR, Jenkins per
    // job. Then this becomes `href: row.pr.checksUrl` and nothing else here
    // changes, because the address arrives on the row like every other fact.
    //
    // (Naming that script here would trip the gate one file over, which forbids
    // its name in this module by scanning the source text. The gate is right and
    // the wording bends: it cannot tell a call from a mention, and the property
    // it protects — *the projection never asks the host anything* — is exactly
    // what makes `checksUrl` a SERVER field rather than a lookup here.)
    return {
      ...base,
      name: row.pr
        ? { what: 'pr', label: `CI ${row.pr.number}`, href: '' }
        : branchLink(row),
      // PR, SLICE AND BRANCH. The PR first, because a run reports to it and that
      // is where a reader goes to read the result; the slice where the branch
      // belongs to one, for the reason the PR arm carries it — a branch cut for
      // a slice keeps that membership through review AND through CI; the branch
      // last, being what was built.
      //
      // The slice is the optional middle here as it is on a PR: a build on
      // `changeset-release/main` belongs to no slice.
      // slice → PR → branch, narrowing outward-in like every other arm. The run
      // itself is the NAME, so slot 4 opens with the slice it ran for, names
      // the PR it reports to, and ends on the branch that was built.
      links: [
        ...(row.wave ? [{ what: 'wave' as const, label: row.wave, href: '' }] : []),
        ...(row.pr ? [prLink(row.pr)] : []),
        branchLink(row),
      ],
    };
  }

  if (kind === 'agent') {
    // AN AGENT IS A WHO, and its artifacts are what it is working ON — the
    // branch, its slice, and the plan. Same gap as `build`: `tupleFromAgent`
    // existed with no caller, so an agent row named its BRANCH and read
    // `AGENT  feature/an-agent-is-working  | plan … worker running | open`.
    //
    // `open` was the branch's state, which says nothing about an agent — an
    // agent's status is what it is DOING. The row's `worker` field is that, and
    // it is the one fact no other row carries.
    //
    // ## Its artifacts are SLICE, BRANCH and WORKTREE
    //
    // *"ein AGENT hat als zu bearbeitende artefakte eine wave (mit branch),
    // worktree, plan und einen status"* — and all of it is on the wire, on two
    // objects that join by branch: `AgentRow` holds `wave` and `branch`, while
    // `fleet.agents` holds `session`, `worktree` and `command`. That join is
    // what `tupleFromAgent` was written for and why it never had a caller.
    //
    // The registry half arrives as `agent`, passed by the adapter — this
    // projection is given a row and cannot look anything up.
    //
    // The NAME is the session id, shortened, with no href: the overlay is a
    // local panel the ROW opens, not an address. `href: ''` renders it as text
    // and the adapter makes it a control — which is why the row, not the
    // projection, owns the click.
    //
    // `Inverted` used to render as the old slice BADGE beside the branch name;
    // it is an artifact link now, like every other named thing on the row.
    return {
      ...base,
      // QUALIFIED LIKE `base.status` IS, because this arm computes its own word
      // and would otherwise be the one row kind that drops the cause — and the
      // agent row is where an operator looks first. `base.status` is already
      // qualified, so the fallback needs nothing.
      // A desk with no liveness token says so beside its status (`withLivenessBasis`).
      status: withLivenessBasis(
        statusWithCause(workerStatus(row.worker, row.worker_activity), row.supervisionCause) || base.status,
        row.worker_basis,
      ),
      name: agent?.session
        ? { what: 'ticket', label: shortSessionId(agent.session), href: '' }
        : branchLink(row),
      // worktree → branch → slice → plan, narrowest first like every other arm.
      // A worktree is one checkout OF a branch, a branch is one slice of a
      // slice, and the plan closes the list.
      links: [
        // THE WORKTREE — where the agent is actually working, and the one
        // artifact no other kind has. Text, not a link: it is a local path and
        // a browser cannot open one. Basename only, because the full path is
        // `/Users/…/plot-wt-<branch>` and the leading half repeats on every row;
        // the panel shows it in full and copyable.
        ...(agent?.worktree
          ? [{ what: 'worktree' as const, label: worktreeName(agent.worktree), href: '' }]
          : []),
        branchLink(row),
        ...(row.wave ? [{ what: 'wave' as const, label: row.wave, href: '' }] : []),
        ...(plan ? [plan] : []),
      ],
    };
  }

  // A BRANCH names itself, and its artifact slot holds the plan that governs it
  // — or NOTHING, where no plan does. Nothing renders as nothing: an empty slot
  // is not a dead control, the rule this board already applies to a PR cell
  // with no PR.
  return {
    ...base,
    name: branchLink(row),
    // AND ITS PR, where it has one. A branch row is a branch row precisely when
    // the PR cannot resolve it (a merge conflict), so the branch is the SUBJECT
    // — but the PR is still a destination, and `fleet.ts` carries the warning
    // about erasing it: *a branch started and then shelved read as never begun,
    // with its age and its PR erased*. Leading with the branch was about which
    // fact is the subject; it was never an argument for dropping the other.
    //
    // It used to reach the reader as a badge in SLOT 5, beside the status — an
    // artifact in the status cell, which is the defect the tuple exists to end.
    // PR THEN PLAN — the narrow thing first, the container that answers *part
    // of what* last, the order every arm here uses.
    links: [...(row.pr ? [prLink(row.pr)] : []), ...(plan ? [plan] : [])],
  };
}

/**
 * The worktree as a row shows it — its last path segment.
 *
 * A dispatch worktree is `<parent>/plot-wt-<branch>`, so the leading half is
 * identical on every agent row and the branch name is already in slot 4 beside
 * it. The basename is what distinguishes one from another; the agent panel shows
 * the full path, copyable, which is where a reader who needs to `cd` goes.
 */
export function worktreeName(path: string): string {
  return path.replace(/[/\\]+$/, '').split(/[/\\]/).pop() ?? path;
}

/** The PR as an artifact link — slot 4's form of a pull request. */
function prLink(pr: NonNullable<AgentRow['pr']>): TupleLink {
  return { what: 'pr', label: `${pr.number}`, href: pr.url };
}

/**
 * What an AGENT is doing, as slot 5's word — from `worker`, not from `state`.
 *
 * `state` is the branch's; an agent row showing `open` was reporting that
 * nobody had taken the branch, on a row about the agent that had. The eight
 * worker states are the answer, and the two TASK states matter most: every
 * worker exits 0, so `waiting` and `stalled` are the only way the row can say
 * the work did not finish with the process.
 *
 * "" where the worker state says nothing about activity (`none`, `elsewhere`),
 * so the caller falls back to the branch's state rather than printing a word
 * about a worker this machine cannot see.
 *
 * A RUNNING WORKER SAYS WHICH KIND OF RUNNING. `running` is honest and coarse —
 * it covers a worker mid-thought and a worker whose child crashed hours ago
 * while the loop waited on it — so the `activity` cue splits the two: a busy
 * child keeps the plain `working`, and a frozen one reads `idle`. This is a
 * SECONDARY word on an existing state, not a sixth `worker` value: the enum is
 * untouched, and only the rendered word differs. Where the cue is "" (a running
 * worker whose CPU could not be sampled — an older pulse, a platform without
 * `ps -o time`), it falls back to `working` so the cue never HIDES a running
 * worker; absence of the measurement is not evidence the child is idle.
 */
export function workerStatus(
  worker: AgentRow['worker'],
  activity: AgentRow['worker_activity'] = '',
): string {
  switch (worker) {
    case 'running': return activity === 'idle' ? 'idle' : 'working';
    case 'finished': return 'finished';
    case 'failed': return 'failed';
    case 'ended': return 'ended';
    case 'waiting': return 'waiting on you';
    case 'stalled': return 'stalled';
    default: return '';
  }
}

/**
 * The display word for an agent's registry state.
 *
 * All FIVE registry states render with their own labels — the plan
 * `the-working-section-shows-every-worker` settles that. `running` says
 * `running`, in the same vocabulary its four siblings use; an idle, stalled,
 * finished or unrecognised worker says its own condition plainly, because a row
 * whose usual state is a lie teaches its reader to ignore the row. It once said
 * *someone is on it* — a reassurance about a person, not a state — which read
 * identically on every WORKING row and so described nothing;
 * `a-state-is-a-word-not-a-sentence` withdrew it.
 *
 * This differs from `workerStatus`, which reads a ROW's `worker` field —
 * that field carries what the scan saw *on the branch*, while this reads
 * what the registry saw *in the worktree*. The registry's vocabulary is
 * the five-way enum; the row's is the seven-way one with `failed` and
 * `ended`.
 *
 * @param state The agent registry state — `running`, `waiting`, `stalled`,
 *              `finished`, or `unknown`.
 * @returns The status word to display in the WORKING section row.
 */
export function agentStateStatus(state: AgentEntry['state']): string {
  switch (state) {
    case 'running': return 'running';
    case 'waiting': return 'waiting on you';
    case 'stalled': return 'stalled';
    case 'finished': return 'finished';
    case 'unknown': return 'unknown';
    default: return '';
  }
}

/**
 * Whether this agent can take the next slice — the SECOND question about a
 * registry row, and the one its state cannot answer.
 *
 * `DESIGN-agent.md:483` names the gap: *"The process states do not say whether
 * an agent is free."* Both words a reader reaches for are wrong on their own.
 * **`running` is not busy** — an agent between slices is running with no branch
 * and is available, so it renders `running` from {@link agentStateStatus} and
 * `free` from here at the same time, and both are true. **`finished` is not
 * free** — its worker exited, so there is nothing to hand work to.
 *
 * THE DERIVATION IS THE DOMAIN'S. This asks `isAgentFree` and chooses a word;
 * a `free` computed here could only be tested by rendering, which is the
 * Layering Rule's own example of what not to do.
 *
 * A SEPARATE FUNCTION RATHER THAN A WIDER {@link agentStateStatus}, because the
 * two answer different questions from different inputs. The state word reads
 * `state` alone — what the process is doing — while availability needs the
 * slice too. Collapsing them would make a row that says *what is it doing?*
 * depend on a fact about the fleet's merges, and there is no word that says
 * both.
 *
 * @param agent The registry entry — its state and the branch it holds.
 * @param sliceHasMerged Whether the branch it holds has landed; the caller
 *                       sources this from the pulse, never from the host.
 * @returns `'free'` when the agent can take a slice, else `''`.
 */
export const agentAvailability = (
  agent: Pick<AgentEntry, 'state' | 'branch'>,
  sliceHasMerged: boolean,
): string => (isAgentFree({ state: agent.state, branch: agent.branch, sliceHasMerged }) ? 'free' : '');

/**
 * The version a release row is about, or "" — read from the branch, never
 * invented.
 *
 * **`row.version` now, and the field is READ from `package.json` on the release
 * branch.** This used to test whether the plan SLUG looked like a version, which
 * was true for no row this board has ever rendered: changesets names its branch
 * `changeset-release/<base>`, so the slug carries the base and the fallback to
 * the PR number fired every single time — measured, `RELEASE 240` where the
 * release is 2.7.0.
 *
 * The refusal that shaped the old version stands and is worth keeping straight:
 * *deriving* `2.7.0` by reading and summing pending changeset bumps is *what
 * would this ship*, a question this board must not answer. But on a
 * `changeset-release/*` branch that sum is already computed and written down by
 * the tool whose job it is — verified 2026-08-20,
 * `origin/changeset-release/main:package.json` reads `2.7.0` where `main` reads
 * `2.6.0`. Reading a file is not deriving a decision.
 *
 * The slug test is KEPT as a second source, because it costs nothing and a repo
 * that names a plan after a version is a repo where that is the answer.
 */
export function releaseVersion(row: AgentRow): string {
  if (row.version) return row.version;
  return /^\d+\.\d+\.\d+/.test(row.plan) ? row.plan : '';
}

/**
 * THE STARTABILITY VERDICT AS A DISPLAY WORD — what a row says about whether
 * it can be started.
 *
 * `startability` is computed server-side from four facts (plan phase, branch
 * state, slice verdict, brief state) and carried on the row. This renders it as
 * the word a reader sees — readable English rather than a wire value.
 *
 * THE ROW RENDERS THIS, NOT `eligible`. `eligible` answered *has every prior
 * slice landed*, a question about slice ordering that was true on 26 rows and
 * actionable on 5. This answers *can I start this*, and every value is either
 * actionable or explicitly closes the question.
 *
 * NULL RENDERS NOTHING — not a fallback to `eligible`, which is the word this
 * plan exists to remove. A merged branch has no startability verdict because
 * finished work is not someone working; a blocked branch waits on an earlier
 * slice; and a null from an older server says nothing rather than guessing.
 *
 * @returns The display word, or "" where none applies.
 */
export function startabilityWord(startability: AgentRow['startability']): string {
  switch (startability) {
    case 'start-work': return 'start work';
    case 'needs-brief': return 'needs a brief';
    case 'waiting-on-approval': return 'waiting on approval';
    case 'someone-is-on-it': return 'someone is on it';
    case 'no-known-worker': return 'no known worker';
    default: return '';
  }
}

/**
 * Slot 5's word for a branch NOBODY IS ON — see `AgentRow.quietKind`.
 *
 * A RENDERING AND NOTHING ELSE, the shape `startabilityWord` sets: the server
 * asked `quietKind` in the domain and the answer travels on the row, so this
 * maps four values to four words and decides nothing.
 *
 * `abandoned` and `declined` ARE THE WORDS A READER ACTS ON. The states they
 * replace — *in progress* on four-month-old commits, *claimed* on a branch
 * nobody started — each described a mechanism rather than a situation, and both
 * read as work under way.
 *
 * `orphaned-claim` reads `claimed elsewhere` where this machine holds no
 * worktree for the branch (`worker: 'elsewhere'`), the words the server's note
 * already uses, and `stale claim` otherwise. Both say the branch holds a claim:
 * the earlier word `unclaimed` contradicted the note beside it. The note says
 * the full sentence — *claimed, no work committed*.
 *
 * `quiet` KEEPS THE WORD, because the fallthrough kind is a real answer for a
 * branch nothing else describes and renaming it would only move the ambiguity.
 *
 * @param kind - the kind the server read from the rule.
 * @param worker - the row's worker state; it decides the word of an orphaned claim.
 * @returns the display word.
 */
export function quietKindWord(kind: NonNullable<AgentRow['quietKind']>, worker?: AgentRow['worker']): string {
  switch (kind) {
    case 'merged': return 'merged';
    case 'closed-pr': return 'declined';
    case 'orphaned-claim': return worker === 'elsewhere' ? 'claimed elsewhere' : 'stale claim';
    case 'abandoned': return 'abandoned';
    case 'quiet': return 'quiet';
  }
}

/**
 * Slot 5 for a row with no PR — its git state, as a word.
 *
 * The row's `note` is deliberately NOT used. It is a sentence composed by the
 * server for a reader, and this slot holds one value a reader scans down a
 * column; the standing rule stated at `ELIGIBLE_NOTE` is that nothing new may
 * be built on matching prose, and picking a status out of a note is exactly
 * that. `state` is the field that answers this.
 */
export function stateStatus(row: AgentRow): string {
  // STARTABILITY OUTRANKS THE GIT STATE, where the field is present. This is
  // the shift `the-row-says-whether-you-can-start-it` exists to make: a branch
  // no longer renders `open` when the plan is Draft, or when the brief is
  // missing — it renders *waiting on approval* or *needs a brief*, which are
  // the answers to the question a reader asked.
  //
  // The gate is the four actual verdicts, not truthy: a null from an older
  // server, or a merged branch with no startability question, falls through
  // and renders its git state as before.
  if (row.startability) {
    return startabilityWord(row.startability);
  }
  // WHICH KIND OF QUIET OUTRANKS THE GIT STATE, and it has to, because the git
  // state is what got this wrong. `wip` renders *in progress* below — a branch
  // whose last commit was four months ago, on an estate running zero workers,
  // read as work under way. `claimed` renders *claimed*, which says a ref
  // exists and not that nobody ever started.
  //
  // READ, NEVER DERIVED. `AgentRow.quietKind` is the server's answer from
  // `quietKind` in the domain, carried onto the row for exactly this: the
  // Layering Rule puts the deciding in the rule and leaves the rendering here.
  // Null falls straight through, so a payload from an older server renders its
  // git state exactly as it did.
  //
  // `group === 'quiet'` IS REQUIRED, AND THE TWO POPULATIONS NOW OVERLAP.
  // `rowQuietKind` also stamps a kind on rows OUTSIDE QUIET that read `someone
  // is on it` on purpose: a fresh claim or fresh `wip` branch of a Draft or
  // Design plan (`draftPlacement`), and a `claimed` branch with an open PR.
  // Those rows carry `orphaned-claim` or `abandoned` too, and without the
  // group check a branch claimed two minutes ago would read `unclaimed`
  // instead of `someone is on it`. Only a row QUIET actually placed may read
  // its kind word here.
  //
  // BELOW `startability`, which still leads. That field answers *can I start
  // this* and its four verdicts are about a branch a person may take; this
  // answers *what is this branch* for one nobody is on.
  if (row.group === 'quiet' && row.quietKind) {
    return quietKindWord(row.quietKind, row.worker);
  }
  switch (row.state) {
    // `delivered`, not `merged` — Plot's own word for the transition, and the
    // one its lifecycle names: a plan goes Draft → Approved → **Delivered** →
    // Released, and `/plot-deliver` is what performs it. `merged` describes what
    // git did to a ref; `delivered` describes what happened to the work, which is
    // what a reader of the DONE section is looking at.
    //
    // A DISPLAY word only. `BranchStateSchema` keeps `merged`, because that is
    // the scan's vocabulary and the state IS the ref's — the same split
    // `prStatus` makes between `pr.state` and the words it prints.
    case 'merged': return 'delivered';
    case 'claimed': return 'claimed';
    case 'deferred': return 'deferred';
    case 'wip': return 'in progress';
    case 'open': return 'open';
    default: return '';
  }
}

/**
 * Project a tracker issue into the six slots.
 *
 * The NAME IS TEXT and stays text where the tracker gave no address — and the
 * name is the TITLE rather than the number, because the title is what a reader
 * decides about. The number rides in the link slot, pointing at the tracker,
 * which is where a reader goes to read it: item and artifact, the same split
 * every other kind makes.
 *
 * **The age is carried.** A ticket open for three weeks is exactly what WAITING
 * ON YOU orders by, so dropping it would make the section's own sort key
 * invisible on one of its four kinds.
 *
 * `kindLabel` defaults to `Ticket` — the label every other call site wants —
 * and is suppressed with `showKindLabel: false`, the one call site being the
 * *Waiting on you* block, which says it once in its own sub-header instead of
 * on every row underneath it.
 */
export function tupleFromIssue(issue: IssueRow, opts: { showKindLabel?: boolean } = {}): TupleRow {
  const { showKindLabel = true } = opts;
  return {
    kind: 'ticket',
    kindLabel: showKindLabel ? KIND_LABEL.ticket : '',
    name: { what: 'ticket', label: `${issue.number}: ${issue.title}`, href: issue.url },
    links: [],
    // THE TRACKER'S OWN WORD, and the read path is what changed rather than
    // this line's judgement.
    //
    // This was the literal `open`, argued as *the only status an unplanned
    // issue has: the tracker reports open issues and this list is filtered to
    // the ones no plan references.* **That reasoning was true for GitHub and
    // false for Jira** — `gh issue list --state open` really does return only
    // open issues, while Jira's default JQL asks for `resolution = EMPTY`,
    // which is UNRESOLVED and a far wider set than *not started*. Measured on
    // #849: four tickets in *Internal Approving*, *In Progress* and
    // *Reviewing* all rendered `open`, and twelve rendered it twelve times.
    //
    // So the word is read now, not assumed. The NAME rather than
    // `statusCategory`: the name is what a person reads in a column they scan,
    // and the category is the stable vocabulary a board would GROUP on — a
    // distinction the payload keeps precisely so this slot need not choose
    // between informing and deciding.
    //
    // `''` FALLS STRAIGHT THROUGH, and that is the answer rather than a gap.
    // A Bitbucket `WONTFIX` is terminal without being done, so the read path
    // gives it no category deliberately; a fallback here — `unknown`, or back
    // to `open` — would re-open a question already closed and would print a
    // guess in the one slot a reader trusts. Absent renders as absent, the rule
    // `prStatus` states for `unknown`.
    //
    // A COLLISION IS ACCEPTED KNOWINGLY: `statusTone` keys on the word, so a
    // tracker workflow named *Failed* or *Stalled* takes the rose fault tone.
    // It is left alone. Suppressing it would mean widening the shared row's
    // contract for one kind — the very mistake this row was fixed for — and a
    // tracker calling its own ticket failed is not obviously the wrong colour.
    status: issue.status,
    age: {
      text: issue.ageMinutes === null ? '' : tupleAgeText(issue.ageMinutes),
      label: '',
    },
  };
}

/**
 * What a tuple row needs about a PLAN — the client's own grouping, not a server
 * row.
 *
 * A plan row is assembled from the branches beneath it (`groupByPlan`), so
 * there is no `AgentRow` for it and nothing to read `kind` off. The kind is
 * stated at THIS construction site instead, which is the same rule: the kind is
 * declared where the row is created, never sniffed from another row's fields.
 */
export interface PlanRowFacts {
  /** How many rows this plan heads, where it heads more than one. */
  rowCount?: number;
  plan: string;
  planFile: string;
  /**
   * The tracker keys the plan answers, printed before the slug as the ticket
   * row printed them: `1089`, `EWZKUS-3430`. Empty prints the slug alone.
   */
  issues: readonly string[];
  /** The plan's phase, which is slot 5 — this is the object it belongs to. */
  phase: string;
  /** Days since approval, or null. A plan's clock is its approval. */
  waitingDays: number | null;
  /** The branch this plan's work sits on, where the row names one. */
  branch?: string;
  branchUrl?: string;
  /** The plan's own PR — the idea-branch PR it was reviewed through, where one exists. */
  pr?: AgentRow['pr'];
}

/**
 * Project a plan into the six slots.
 *
 * **The phase belongs HERE**, and this is the object it describes. 71 branch
 * rows printed their plan's phase — 36 `Development`, 26 `Testing`, 9 `Design`
 * — a fact about the plan on a row about something else. Slot 5 on the PLAN row
 * is where that fact is true.
 *
 * The age is `waitingDays`, labelled. A plan's branches have no tip, so the
 * commit clock has nothing to say and the approval clock is the only one
 * running — which is not a change to the plan, so it wears its label like every
 * other exception.
 *
 * @param index - the plan index the row's own label and link resolve against; an empty index falls back to the facts' own file and issues.
 */
export function tupleFromPlan(facts: PlanRowFacts, index: PlanIndex = EMPTY_PLAN_INDEX): TupleRow {
  return {
    kind: 'plan',
    kindLabel: KIND_LABEL.plan,
    // planTupleLink only answers null for a null ref; this ref is never null.
    name: planTupleLink({ file: facts.planFile, slug: facts.plan, issues: facts.issues }, index)!,
    links: [
      ...(facts.pr ? [prLink(facts.pr)] : []),
      ...(facts.branch ? [{ what: 'branch' as const, label: facts.branch, href: facts.branchUrl ?? '' }] : []),
    ],
    ...(facts.rowCount != null && facts.rowCount > 1
      ? { tally: `(${facts.rowCount})` }
      : {}),
    status: facts.phase,
    age: {
      text: facts.waitingDays === null ? '' : tupleWaitText(facts.waitingDays),
      label: facts.waitingDays === null ? '' : 'waiting',
    },
  };
}

/** The name the board shows for a slice the plan file did not name. */
// Re-exported from the contract, where the ONE definition lives — the
// server writes this value and both clients test for it.
/**
 * The name a slice with no `###` heading shows — a LITERAL here, deliberately.
 *
 * The one definition lives in the contract as `UNNAMED_SLICE`, and this module
 * cannot import it: a gate asserts *"One import from the contract, and it is
 * its types"*, because the projection must not reach for the contract's
 * behaviour. That gate is right, and a string is not worth bending it for.
 *
 * This is a DISPLAY fallback. Nothing compares against it — the server decides
 * which slices are unnamed and the contract holds the value both sides test.
 */
const UNNAMED_SLICE_LABEL = '(unnamed)';

/**
 * What a tuple row needs about a SLICE — one part of a plan, with its own verdict.
 *
 * **A slice HAS branches; a branch does not have a slice.** The scan has emitted
 * `{name, verdict, branches}` per slice since slices existed. The board read the
 * name onto the branch row as a string, dropped the verdict onto that same row
 * as a nullable field nothing rendered, and then rebuilt the verdict as ENGLISH
 * in `blockedNote()`. Every piece was already on the wire.
 *
 * Client-assembled, like `PlanRowFacts` and for the same reason: the server
 * emits one row per branch, and the slice is the group those rows fall into. So
 * this is facts-in rather than a row-in, and the kind is declared here at the
 * construction site.
 */
export interface SliceRowFacts {
  /** The slice's name, or "" where the plan file named none. */
  name: string;
  /** The plan the slice belongs to — for the row's identity, not for a link. */
  plan: string;
  /**
   * The scan's verdict — slot 5. `null` where the scan reported none, and then
   * the status is "" rather than a guessed word.
   *
   * `SliceVerdict` RATHER THAN THE WORDS SPELLED OUT AGAIN. This was a
   * hand-written union repeating `SliceVerdictSchema`'s three members, and when
   * the scan learned a fourth (`unapproved`) the copy is what failed to compile
   * — the one place in the chain that had restated the contract instead of
   * importing it. The verdict is rendered verbatim into slot 5, so this type is
   * the list of words a reader can see.
   */
  verdict: SliceVerdict | null;
  /** Whether every unsettled branch waits on an open `waits:`; slot 5 then reads `waiting`. */
  held?: boolean;
  /** The branches this slice holds — slot 4, and there may be five. */
  branches: { branch: string; branchUrl: string }[];
  /**
   * The slice holding this one back, by name — `null` where nothing is.
   *
   * **A REFERENCE, and it renders AS AN INFO MARK IN SLOT 5**, beside the status
   * it explains, with the slice named on hover and in its accessible label.
   *
   * Two other placements were tried and measured first, both failing because the
   * reference is a SENTENCE and no slot on this row is spare: slot 4 put a
   * pointer *up* among links pointing *down*, and beside the name in slot 3 the
   * blocker text won the width fight against the name itself — `Relocated`
   * rendered as `R…` and `Moved` as `M`, so the row lost the one thing it exists
   * to say. `blocked` is the fact a reader scans down the column; *which slice*
   * is a follow-up about one row, and a follow-up belongs behind a disclosure.
   *
   * The server has carried this as `blockedBy`
   * all along while the board rendered the same fact as English:
   * `blocked by Relocated — 1 outstanding`, composed by `blockedNote()` and
   * printed into the note column. That sentence is three facts, and each has a
   * slot:
   *
   *   `blocked`        the verdict         → slot 5, with the count
   *   `by Relocated`   a reference         → slot 5, as an info mark
   *   `1 outstanding`  a count             → the RELOCATED row, not this one
   *
   * Carried on the facts rather than read by `tupleFromSlice`, because slot 3's
   * `beside` belongs to the renderer: the projection decides what a row SAYS
   * and `TupleRowView` decides what sits inside a slot. `SliceRow` passes it.
   *
   * The third fact is the one that says why this had to move at all. It counts
   * what is unfinished in the BLOCKER, so a slice holding three others back
   * printed `1 outstanding` three times, once on each waiting row, describing a
   * row the reader had to find by name. It belongs on the slice it is about.
   */
  blockedBy: string | null;
  /**
   * How many of this slice's branches the SECTION is counting, and the word for
   * what the count means — `null` where the verdict is what slot 5 should say.
   *
   * It REPLACES the verdict: `3 to review`, `2 stalled`, `2 delivered`. The
   * verdict answers *may this slice be started*, and every slice grouped this way
   * already was — measured, `opus5-longhorizon-hardening :: Implementation`
   * reads `blocked` with five landed branches, so the verdict would tell a
   * reader to wait while five reviews wait on them.
   */
  groupedCount?: number | null;
  /** The word for what `groupedCount` counts — `to review`, `stalled`, … */
  groupedWord?: string;
  /**
   * The status of the ONE branch this slice holds — outranks the verdict, because
   * a slice of one has no fold and so no second row to carry it.
   *
   * `conflicts` and `checks failing` are the host's answer about that branch, and
   * no verdict computed from ordering can express either.
   */
  soleStatus?: string;
  /**
   * The PR and the plan of the ONE branch this slice holds — its ARTIFACT LINKS,
   * which a branch row carried and a slice of one must therefore carry too.
   *
   * A slice of one has no fold, so this row is the only row that branch gets.
   * Measured when they were absent: `expected 'Kind: Slice w branch
   * feature/phone…' to contain 'lonely-plan'` — the plan link, gone from a row
   * that had it. `SliceRow` was written for NOT STARTED, where a branch has
   * neither; every other section's branches have both.
   *
   * Ordered plan → slice's branches → PR in the projection, the same chain a PR
   * row reads.
   */
  solePr?: { number: number; url: string } | null;
  solePlan?: { slug: string; file: string } | null;
  /**
   * How many of THIS slice's branches are still unfinished — `null` where the
   * question does not apply.
   *
   * Its own count, on its own row: `Relocated` says how much is left in
   * `Relocated`. That is what makes it a fact rather than a note, and it is why
   * the row waiting on it needs only the reference.
   */
  outstanding: number | null;
  /** Minutes since the slice last changed, or null. */
  ageMinutes: number | null;
  /** Days since the plan's approval, where that is the only clock running. */
  waitingDays: number | null;
}

/**
 * Project a slice into the six slots.
 *
 * **Its links are its BRANCHES, and they carry no `PLAN` prefix — because they
 * are not its provenance.** A slice contains its work; it did not come from it.
 * The plan is what the slice sits UNDER, and that nesting is the statement, which
 * is why the plan is absent from the links entirely rather than present without
 * a prefix. Measured on the mock before this existed: `PLAN fleet-scan-asks-the-host`
 * rendered three times directly beneath the plan row heading those three rows.
 *
 * **The name is text, never a link.** A slice is a heading inside a plan file and
 * has no page of its own — the same reason the slice badge it replaces was a mark
 * rather than an anchor. Linking it to the plan file would make three sibling
 * slices three links to one document.
 *
 * **`(unnamed)` renders rather than failing.** Six of this estate's 71 slices
 * predate the naming convention and the server already substitutes for them at
 * `fleet.ts`. Refusing to render them would make six real slices invisible to
 * punish six old plan files, and the board is not where an authoring convention
 * is enforced.
 */
export function tupleFromSlice(facts: SliceRowFacts, index: PlanIndex = EMPTY_PLAN_INDEX): TupleRow {
  return {
    kind: 'wave',
    kindLabel: KIND_LABEL.wave,
    name: { what: 'plan', label: facts.name || UNNAMED_SLICE_LABEL, href: '' },
    // SLOT 4 HOLDS WHAT THE SLICE CONTAINS, and only that. Its branches, and
    // nothing pointing the other way.
    //
    // The blocker lived here for one commit, first in the list, on the argument
    // that *why can I not start this* outranks *what is in it*. Rendered, that
    // put a reference pointing UP among links pointing DOWN — `wave Relocated`
    // ahead of two branch links, in a column headed `Related` whose every other
    // kind reads one direction. The blocker qualifies the NAME, so it goes
    // beside the name: *Moved, blocked by Relocated*. Same positional rule the
    // slice badge followed beside a branch — adjacent to the thing it is about.
    // PR → branch → plan, narrowest first, like every other kind.
    //
    // The PR led this list until 2026-08-22 argued from the other end — *AND
    // ITS PR, last, the destination a reader goes to in order to act*. That is
    // true of the PR and does not settle the ORDER: acting is what the reader
    // does after finding the row, and slot 4 is what they scan while finding
    // it. Scanning wants the distinguishing thing first.
    links: [
      // THE PR, where this slice stands in for a single branch that has one.
      ...(facts.solePr ? [{
        what: 'pr' as const,
        label: `${facts.solePr.number}`,
        href: facts.solePr.url,
      }] : []),
      ...facts.branches.map((b) => ({
        what: 'branch' as const,
        label: b.branch,
        href: b.branchUrl,
      })),
      // AND THE PLAN LAST, where this slice stands in for a single branch that
      // named one. Absent on a multi-branch slice: there the plan is the row
      // above and the nesting states it, which is the rule this kind was built
      // on — and the reason the container closes the list rather than opening
      // it, since a list that ENDS in the plan can simply stop where the
      // nesting already answers.
      ...(facts.solePlan ? [planTupleLink({ file: facts.solePlan.file, slug: facts.solePlan.slug }, index)!] : []),
    ],
    // THE VERDICT THE SCAN ALREADY COMPUTED, and nothing derived beside it.
    // `open` was what these rows showed — the branch's `state`, which is a fact
    // about a branch and says nothing about whether the slice can be started.
    // "" for a null verdict, by the rule `prStatus` states for `unknown`: a row
    // printing its own ignorance in a column a reader scans has said nothing.
    // THE VERDICT, AND THIS SLICE'S OWN COUNT WITH IT. `blocked` alone does not
    // say how much is left, and `2 left` alone does not say whether anyone may
    // start it — so slot 5 carries the verdict and the size of what remains,
    // which are both facts about THIS slice.
    //
    // Only where there is more than one, since `1 left` beside a single branch
    // link in slot 4 states what that link already shows. The count earns its
    // place exactly when the branches are folded out of sight.
    status: facts.held
      ? 'waiting'
      : facts.soleStatus
      ? facts.soleStatus
      : facts.groupedCount != null
      ? `${facts.groupedCount} ${facts.groupedWord || 'to review'}`
      : facts.verdict
        ? (facts.outstanding !== null && facts.outstanding > 1
            ? `${facts.verdict} · ${facts.outstanding} left`
            : facts.verdict)
        : '',
    age: facts.ageMinutes !== null
      ? { text: tupleAgeText(facts.ageMinutes), label: '' }
      : facts.waitingDays !== null
        ? { text: tupleWaitText(facts.waitingDays), label: 'waiting' }
        : { text: '', label: '' },
  };
}

/**
 * What a tuple row needs about a BUILD — a CI run the board reports on.
 *
 * No row is emitted for a build today, and the kind is designed anyway: the
 * slot list is a shape, and a shape admitting only what exists has to be
 * reopened per kind — which is how three components and two grids happened.
 * The facts are already on a row (`pr.state`, and the failing checks `stuck`
 * carries), so this is a projection waiting for a caller rather than a source
 * waiting to be fetched.
 */
export interface BuildRowFacts {
  /** What the run is called — `CI:1860`, or the check's name. */
  name: string;
  /** Where the run can be read, or "". */
  url: string;
  /** The PR the run is for, and the link back to it. */
  prNumber: number | null;
  prUrl: string;
  /** Where it stands — `running`, `failing`, `green`. */
  status: string;
  /** Minutes since the run last changed. */
  ageMinutes: number | null;
}

/** Project a CI run into the six slots. */
export function tupleFromBuild(facts: BuildRowFacts): TupleRow {
  return {
    kind: 'build',
    kindLabel: KIND_LABEL.build,
    name: { what: 'pr', label: facts.name, href: facts.url },
    // The build points BACK along the chain at the PR it ran for, where a
    // ticket points forward at the plan it became. Direction is a property of
    // the pair rather than a rule the reader has to hold, because both slots
    // are linked and each says what it is.
    links: facts.prNumber === null
      ? []
      : [{ what: 'pr', label: `PR ${facts.prNumber}`, href: facts.prUrl }],
    status: facts.status,
    age: {
      text: facts.ageMinutes === null ? '' : tupleAgeText(facts.ageMinutes),
      label: '',
    },
  };
}

/**
 * What a tuple row needs about an AGENT.
 *
 * **The name is the SESSION ID**, shortened for display — never an invented
 * handle. The plan that proposed this kind wrote `@Dev-Agent` in its example,
 * and that name was dropped as a placeholder that was never a fact: agents
 * already have a real identity, the session id the runtime writes as its
 * transcript filename, which is what the agent manifest keys on *because it
 * survives the branch*. See `transcriptFile`, which already resolves a session
 * by that id.
 *
 * No agent row is emitted today — the registry is not merged — and this is the
 * kind whose absent data the plan names as a risk rather than discovers later.
 */
export interface AgentRowFacts {
  /** The session id, as the runtime writes it. */
  sessionId: string;
  /** The branch the agent holds, and its address. */
  branch: string;
  branchUrl: string;
  /** What it is doing — `thinking`, `waiting`, `stalled`. */
  status: string;
  /** Seconds since the run began, or null. */
  sessionSeconds: number | null;
  /** Seconds since the transcript last moved, or null. */
  idleSeconds: number | null;
}

/**
 * How much of a session id a row shows.
 *
 * Eight characters, the same prefix length git uses for an abbreviated hash and
 * for the same reason: enough to tell two apart at a glance, short enough to
 * sit in a slot. The FULL id stays available to the caller — this shortens for
 * display and discards nothing.
 */
export const SESSION_ID_CHARS = 8;

/** The displayed form of a session id — shortened, never renamed. */
export function shortSessionId(id: string): string {
  return id.slice(0, SESSION_ID_CHARS);
}

/**
 * Project an agent into the six slots.
 *
 * **The age slot carries TWO labelled clocks, and the agent is the only kind
 * that does.** An agent does not change, it acts — so the single rule (*since
 * last change*) has nothing to read. What a reader wants instead is *how long
 * has this run been going* and *how long has it been silent*, and the second is
 * the one that says whether it is stuck. Both are labelled, because neither is
 * a change to the agent:
 *
 *     ⬡ agent  f30b27a3   feature/x   thinking   27m · idle 4m
 */
export function tupleFromAgent(facts: AgentRowFacts): TupleRow {
  const session = facts.sessionSeconds === null
    ? '' : tupleAgeText(Math.floor(facts.sessionSeconds / 60));
  const idle = facts.idleSeconds === null
    ? '' : tupleAgeText(Math.floor(facts.idleSeconds / 60));
  return {
    kind: 'agent',
    kindLabel: KIND_LABEL.agent,
    // The session id, and nothing else. It is not a link: the transcript is a
    // local file, and the board's own agent panel is what opens it — reached
    // from the row's menu, where actions live.
    name: { what: 'ticket', label: shortSessionId(facts.sessionId), href: '' },
    links: [{ what: 'branch', label: facts.branch, href: facts.branchUrl }],
    status: facts.status,
    age: {
      text: [session, idle && `idle ${idle}`].filter(Boolean).join(' · '),
      // BOTH clocks are labelled, and the label says which is which. `session`
      // is the run's age and `idle` is its silence; the text carries the second
      // word inline because the two numbers sit side by side and a single
      // trailing label could only name one of them.
      label: session ? 'session' : '',
    },
  };
}
