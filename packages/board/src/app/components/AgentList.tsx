import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AmendReadingsContext } from './AmendControls.tsx';
import {
  type AgentRow,
  type Fleet,
  type FleetSprint,
  type Slice,
  UNNAMED_SLICE,
  isOneSlicePlan,
  FLEET_CONTROLS_DEFAULT,
} from '../../contract/schema.ts';

const MACHINE_DOT_CLASS: Record<MachineDot, string> = {
  green: 'delivery-hue-green',
  amber: 'delivery-hue-amber',
  red: 'delivery-hue-red',
  grey: 'delivery-hue-slate',
};

/** The Machine section: one header line, and a Resource · Now · Effect table only where a resource limits the fleet. */
const MachineSection = ({ machine }: { machine: MachineHealth }) => (
  <div data-machine-line={machine.dot} className="px-3 text-[13px] text-(--card-body)">
    <p className="flex flex-wrap items-center gap-x-1.5">
      <span role="img" aria-label={machine.word} data-machine-dot={machine.dot} className={`delivery-dot ${MACHINE_DOT_CLASS[machine.dot]}`} />
      <span className="font-medium">{machine.word}</span>
      {machine.line !== '' && <span>· {machine.line}</span>}
    </p>
    {machine.rows.length > 0 && (
      <table data-machine-rows className="mt-1 w-full text-left">
        <thead>
          <tr className="delivery-text-muted text-xs"><th className="pr-3 font-normal">Resource</th><th className="pr-3 font-normal">Now</th><th className="font-normal">Effect</th></tr>
        </thead>
        <tbody>
          {machine.rows.map((r) => (
            <tr key={r.resource}><td className="pr-3 align-top">{r.resource}</td><td className="pr-3 align-top">{r.now}</td><td className="align-top">{r.effect}</td></tr>
          ))}
        </tbody>
      </table>
    )}
  </div>
);

/**
 * A fleet's controls, or the declared default where the payload carries none.
 *
 * THE CLIENT CASTS THE FLEET, it does not parse it — so the schema's
 * `.default()` never runs here and `fleet.fleetControls` is genuinely
 * `undefined` on any payload written before the field existed (a stubbed
 * fixture, a board mid-upgrade, a cached response). Reading through it threw
 * and took the whole Delivery tab down with it.
 *
 * `absent is not false`: an absent control block is *unknown*, and the safe
 * reading of unknown here is the same one the schema declares — a fleet that
 * dispatches nothing.
 */
function fleetControlsOf(fleet: Fleet): { autoDispatch: boolean; parallelAgents: number; working?: number; autoAdmit?: boolean } {
  return fleet.fleetControls ?? FLEET_CONTROLS_DEFAULT;
}
import { DeliveryHeader } from './DeliveryHeader.tsx';
import { deliveryHeaderOf } from '../lib/agent-rows/delivery-header.ts';
import { AutoDispatchSwitch, AutoSwitch, ParallelAgentsStepper, WorkingCounts, FleetAlert } from './FleetControls.tsx';
import { FleetAgentHeader, FleetAgentRow } from './FleetAgentRow.tsx';
import { MasterAgentLine, RowCell, scrollToAnchor, StatusPills, type LinkHandlers } from './DeliveryRows.tsx';
import { detailLines } from '../lib/agent-rows/delivery-link-targets.ts';
import { headerOf, itemRowFactsOf, rowFormsOf, switchesOf } from '../lib/agent-rows/delivery-row-facts.ts';
import { StatusPanel, type BoardStatus } from './StatusPanel.tsx';
import { ReleasePersonCards } from './ReleasePersonCards.tsx';
import { LinkTupleView, MARKS_CELL, TUPLE_TRACKS, TierLabelContext, WorkGridContext, YouLeadContext, type YouLead } from './TupleRow.tsx';
import { LINE_TRACKS, LineLinks, LineSlice, LineState, PlanOwner, PhaseChip, PlanName, PlanStrip, PlanTableHead, PLAN_TRACKS, ReleaseHeaderCounts, ReleaseLine } from './ReleasePlanParts.tsx';
import { CleanUpMenu } from './CleanUpMenu.tsx';
import { UnbookedRelease } from './UnbookedRelease.tsx';
import { MainRunBlocked } from './MainRunBlocked.tsx';
import { defaultBranchStatus } from '@plot-pm/domain/rules/default-branch';
import { releaseHoldStatus } from '@plot-pm/domain/rules/release-hold-person';
import { checkoutHealthStatus } from '@plot-pm/domain/rules/checkout-health';
import {
  bundleDriftDetected,
  bundleDriftEntry,
  spawnerStatus,
  spawnerStatusEntry,
} from '@plot-pm/domain/rules/spawn-contract';
import { DeliveryFilters } from './DeliveryFilters.tsx';
import { readList, sprintMembershipLookup, writeList } from '../lib/filters.ts';
import {
  rowInSprintSelection,
  rowIsSprintExempt,
  sanitizeSelection,
  showsSprintSlug,
  slugPassesSprintFilter,
} from '@plot-pm/domain/rules/sprint-selection';
import { chipReadings } from '../lib/agent-rows/chip-readings.ts';
// THE BOARD'S ONE AGE DIALECT, borrowed rather than reimplemented. A second
// formatter would drift from this one the first time either changed — the same
// reason `ageLabel` was split out of `age` so an issue row and a branch row
// cannot render one duration two ways.
// THE TUPLE — one component and one grid for all seven kinds, and the
// projection that fills its six slots.
//
// `Row`, `PlanRow` and `IssueRowView` used to live in this file, on TWO grid
// definitions between the three of them — and the third, a TICKET, rendered
// through the tracks of a BRANCH: no slice, no worker, no branch, wearing the
// columns of something it is not. Three fill sites is how the two grids drifted
// apart, and a shared grid with three fillers would have kept that possible
// while adding a contract.
//
// What remains here are three ADAPTERS, and the distinction is the whole shape
// of the collapse. An adapter answers *what does this call site have to hand,
// and which marks and menu belong to it* — questions about the SECTION. The six
// slots are answered once, in `tuple-row.ts`, for every kind. So a new kind
// costs a projection and no rendering at all, which is what the deleted three
// could never do.
import { artifactTuple, splitBranch, tupleWhatOf } from '../lib/tuple-row.ts';
// RE-EXPORTED, not redefined. `splitBranch` moved to the module that owns the
// slot rules when the collapse deleted `BranchName`; the unit suite imports it
// from here, and a second definition is exactly the drift this slice removed.
export { splitBranch };
import { isFoldable, isFolded, readCollapsed, writeCollapsed } from '../lib/agent-rows/collapse.ts';
import {
  readMineOnly,
  readMineStrict,
  agentsForReader,
  readerFrom,
  ticketPlanOwners,
  ticketsForReader,
  writeMineOnly,
  writeMineStrict,
} from '../lib/agent-rows/mine-filter.ts';
import { readingAgeLabel } from '@plot-pm/domain/rules/stale-reading';
import { deliveryScope, mineMode, placeDelivery, planHeadAdds, planHeadLines, REASON_DO, rowSprintMembership, youFooter, youRowCells, type Cell, type VerbTone, ticketsSection, planIndexOf, workItemCells, YOU_GROUP_MARKERS, fleetSwitchRow, type DeliverySection, type YouGroup, type YouMarker } from '@plot-pm/domain';
import { ActivityEcho, ChangeMarks, type WatchedState, activeRowKeys, changedRows, groupPace, headingPace } from '../lib/agent-rows/activity.ts';
import { ActivitySpinner } from '../lib/agent-rows/marks.tsx';
import { FleetAgentMenu, fleetAgentMenuFacts, PlanActions, SliceLineActions } from '../lib/agent-rows/menus.tsx';
import { planWaitingDays, sliceKeyOf } from '../lib/agent-rows/sections.ts';
import { countedPlanFactsOf, deliveryMapping, deliveryMineOf, rateLimitOf, releaseCardsOf, releaseGroupOf, sprintReleases } from '../lib/agent-rows/delivery-readings.ts';
import { ReleaseGroup } from './ReleaseGroup.tsx';
import {
  anchorOwner,
  groupAnchor,
  placeMapping,
  planBlockFold,
  releasePlanAnchor,
  FLEET_CONTROLS_ANCHOR,
  UNPLACED_ANCHOR,
  sectionAnchor,
  sectionGlyph,
  sectionHiddenCounts,
  ticketAnchor,
  type AnchorContext,
  type BlockView,
  type DeliveryView,
  type Jump,
  type LinkView,
  type PlacedAgentView,
  type PlacedItemView,
  type LooseGroupBlockView,
  type PlanBlockView,
  type SliceBlockView,
  type UnplacedView,
  type WiderView,
} from '../lib/agent-rows/delivery-view.ts';
import { shrinkNote } from '../lib/agent-rows/actions.ts';
import { footerFact, unplacedDetails } from '../lib/agent-rows/footer-fact.ts';
import { hostAnswer, issueNote, prStatusEntry, scanHostNote, trackerReadingOf } from '../lib/agent-rows/host-notes.ts';
import { machineHealth, type MachineDot, type MachineHealth } from '../lib/agent-rows/machine-health.ts';
import { rowKey } from '../lib/agent-rows/row-identity.ts';
// THE ROW ESTATE, in three modules beside this one. `AgentList` is the shell:
// it reads the fleet, decides the sections, and mounts the rows — the rows,
// their marks and their menus are declared next door.
import { splitTicketRows, waitingView } from '../lib/agent-rows/waiting-view.ts';
import { TicketsSectionView } from './TicketsSection.tsx';
import { ScopeTicketGroups } from './ScopeTicketGroups.tsx';
import { TicketHrefContext } from './PlanTicketKeys.tsx';
import { scopeTickets } from '@plot-pm/domain/rules/scope-tickets';
import type { PlanTicketRow } from '../../contract/schema.ts';
import { headerControl, SectionEmptyFrame, SectionHead } from './SectionHead.tsx';
import { SectionSummary } from './SectionSummary.tsx';
import { sectionSummariesOf } from '../lib/agent-rows/section-summary.ts';
import { deliveryEmpties, EMPTY_MARK, offersScopeOff } from '../lib/agent-rows/section-empty.ts';
import { youHeaderOf } from '../lib/agent-rows/you-header.ts';
import type { SliceGroup } from '../lib/agent-rows/slices.ts';
import { HeaderRow, IssueRowView, PlanRow, Row, SliceRow, sliceNoteOf, type AgentListProps } from '../lib/agent-rows/rows.tsx';
import { workingAgentRows, draftPlanRows, fleetRowFacts, notWorkingEntries } from '../lib/agent-rows/working-agents.ts';
import { DraftPlanRowView } from '../lib/agent-rows/draft-plan-row.tsx';
import { planFileFromFleet, verificationRows } from '../lib/agent-rows/plan-level-row.tsx';
import { specRows } from '../lib/agent-rows/spec-row.ts';
import { prHoldFactsOf } from '../lib/agent-rows/pr-hold-facts.ts';
import { prHoldViewOf } from '@plot-pm/domain/rules/pr-hold-person';
import { PrHoldControl } from './PrHoldControl.tsx';
import { RouteDecideControl } from './RouteDecideControl.tsx';
import { TicketPlanRetryControl } from './TicketPlanRetryControl.tsx';
// RE-EXPORTED, not redefined — the same allowance `splitBranch` above is given.
// These moved out of this file when the row estate was split into three
// modules; the unit suite and `App.tsx` import them from here, and a second
// definition is exactly the drift the split removed.
export { noActionReason, offersOpen, openLabel, openTarget, runLinkLabel, showsWorkerLog, storyRefusal } from '../lib/agent-rows/menus.tsx';
export { inferredPlanName, isReleaseBranch, isUnpushed, rowSubject, startableNote } from '../lib/agent-rows/rows.tsx';
export type { AgentListProps };

/** The colour class of a You row's verb, by its tone. */
const VERB_TONE_CLASS: Record<VerbTone, string> = {
  red: 'text-red-700 dark:text-red-400',
  amber: 'text-amber-700 dark:text-amber-400',
  grey: 'text-slate-600 dark:text-slate-400',
};

/**
 * The Do cell of a You row: the verb as a button that opens the row's own `⋯` menu, so the verb offers the same
 * choice and runs nothing.
 *
 * @param verb - the verb `youRowCells` or `looseGroupRow` gave.
 * @param tone - the verb's tone from `REASON_DO`.
 */
const YouVerb = ({ verb, tone, reason }: { verb: string; tone: VerbTone; reason: string | null }) => (
  <button
    type="button"
    data-you-verb={tone}
    disabled={reason !== null}
    aria-disabled={reason !== null || undefined}
    title={reason ?? undefined}
    data-you-verb-reason={reason ?? undefined}
    onClick={(e) => {
      e.stopPropagation();
      const row = e.currentTarget.closest('[data-delivery-row]');
      const trigger = row?.querySelector<HTMLElement>('[data-row-actions], [data-row-menu] button[aria-haspopup]');
      trigger?.click();
    }}
    className={`text-xs font-semibold ${reason === null ? 'hover:underline' : 'cursor-not-allowed opacity-60'} ${VERB_TONE_CLASS[tone]}`}
  >
    {verb} ›
  </button>
);

/** The reason the verb of a Draft plan row shows disabled: the row draws no ⋯ to open. */
const DRAFT_VERB_REASON = 'no actions on a Draft plan row; open the plan';

/** The colour class of each You marker: Blocks delivery red, Input to the fleet blue, Unblock grey. */
const YOU_MARKER_CLASS: Record<YouMarker, string> = {
  'blocks-delivery': 'text-red-600 dark:text-red-400',
  input: 'text-blue-600 dark:text-blue-400',
  'clean-up': 'text-slate-500 dark:text-slate-400',
};

/** The group heading each section draws: tagged in You, plain in Work items and Fleet. */
const GROUP_HEADING_CLASS: Record<DeliverySection, string> = {
  'release-delivery': 'delivery-group-plain',
  you: 'delivery-group-tagged',
  'work-items': 'delivery-group-plain',
  fleet: 'delivery-group-plain',
  machine: 'delivery-group-plain',
};

/** The stored key of the Release delivery section's fold, the same under both scope toggle states. */
const RELEASE_DELIVERY = 'release-delivery';

/** The colour of a header count's number, by section and count key; a count not named here takes the body colour. */
const COUNT_HUE: Readonly<Partial<Record<DeliverySection, Readonly<Record<string, string>>>>> = {
  'release-delivery': { delivered: 'delivery-hue-green', blocked: 'delivery-hue-red' },
  you: { 'blocks-delivery': 'delivery-hue-red', 'input-to-the-fleet': 'delivery-hue-blue' },
  'work-items': { 'at-a-gate': 'delivery-hue-amber', 'being-built': 'delivery-hue-blue' },
  fleet: { working: 'delivery-hue-green', blocked: 'delivery-hue-amber' },
};

const countHue = (section: DeliverySection, key: string): string => COUNT_HUE[section]?.[key] ?? '';

/** A header count: the number in bold, then its words. A count the board could not read shows its words only. */
const CountWords = ({ count, words, hue }: { count: number | null; words: string; hue: string }) => (
  <>
    {count !== null && <><b className={`delivery-count-n ${hue}`}>{count}</b>{' '}</>}
    {words}
  </>
);

/**
 * The pid `spawnerStatus` is called with from this component, for both its
 * `identity.pid` and `runningPid` arguments. The wire payload's
 * `spawnContract` is this board's own live reading of itself, not a record
 * read off disk, so there is no stale-process case to distinguish here — the
 * match is certain by construction. This constant exists only to satisfy
 * `spawnerStatus`'s shared signature from a call site that has no real pid to
 * compare.
 */
const WIRE_IDENTITY_PID = 1;


/**
 * Find the sole slice for a plan, if the plan has exactly one slice.
 *
 * Returns the slice object when `planSliceCount === 1`, null otherwise.
 * Used to decide whether a plan row should carry the slice's status —
 * which it does when the slice adds no information beyond what the plan
 * row already says.
 *
 * Looks up by the plan's DISPLAY name (the basename with date stripped),
 * matching what `deriveSlices` writes into `Slice.plan`.
 */
export function soleSliceFor(planName: string, slices: Slice[] | undefined): Slice | null {
  if (!slices) return null;
  // A plan may have multiple slices. Find ANY slice for this plan and check
  // its planSliceCount — every slice of a plan shares the same count.
  const w = slices.find((wave) => wave.plan === planName);
  return w && isOneSlicePlan(w) ? w : null;
}

/**
 * Are a `planHeads` plan group's slice rows on the page?
 *
 * ONE EXPRESSION, THREE READERS, and they MUST agree or the board contradicts
 * itself: the plan row's caret says one thing, the content another, and the plan
 * row's verdict duplicates a row it believes is hidden. Two readers were already
 * required to agree by a comment; the verdict made a third, and three copies of
 * a four-term boolean is where drift starts.
 *
 * AN EXCEPTION OPENS THE FOLD BY DEFAULT AND DOES NOT LOCK IT. A plan group
 * with an exception among its rows is open until a person shuts it, and its
 * caret toggles `shut:`; a folded head still names the exception in its
 * `exceptionSummary`. Without an exception, a plan of several slices is folded
 * until opened (`open:`) and a plan of one is open until shut (`shut:`), so one
 * Set holds overrides rather than states. `planBlockFold` answers the fold and
 * the key together from the domain's `planHeadFold`.
 *
 * @param planHeads Whether this section draws plan heads at all. Where it does
 *   not, the rows are never folded and this is trivially true.
 */

/**
 * What the server writes where a plan divides its work into no slices at all.
 *
 * `sliceLabel` declines to print it, and this is why the string is named rather
 * than inlined: it is a value the SERVER writes (`wave.name || '(unnamed)'`),
 * so the client is matching a protocol constant and not a display choice.
 */
// The ONE definition lives in the contract — the server writes this value and
// both clients test for it. Imported for local use and re-exported, because
// modules already import it from here.
export { UNNAMED_SLICE };




/**
 * Which rows are currently wearing a change marker.
 *
 * The memory is a REF, not state: it is the board's record of what it last saw,
 * and writing it must not itself cause a render. What renders is the set of lit
 * keys beside it.
 *
 * **Per client, and one value deep.** Nothing is persisted and no contract field
 * is added — so a reload starts silent (the honest answer to *has anything
 * changed since I started looking?* is *I have only just started looking*), two
 * tabs mark independently, and a backgrounded tab accumulates nothing. The
 * marker is not a log.
 *
 * **Each key's timer is its own, and a second change RESTARTS it.** The marker
 * claims *something is happening here*, and two changes in quick succession make
 * that more true, not less: letting the first timer expire un-extended would
 * hide the second change behind the first and imply nothing further happened —
 * exactly the false statement the marker exists to prevent. So a repeat change
 * clears the pending timeout before setting a new one.
 *
 * Each marker clears ITSELF on its own timer rather than waiting for the next
 * pulse, which is what keeps a board that lost its server from sitting lit.
 */
function useChangeMarks(rows: readonly AgentRow[]): ReadonlySet<string> {
  const prior = useRef<Map<string, WatchedState> | null>(null);
  const [lit, setLit] = useState<ReadonlySet<string>>(() => new Set());
  const marks = useRef<ChangeMarks | null>(null);
  marks.current ??= new ChangeMarks(setLit);

  useEffect(() => {
    // The FIRST pulse has no prior map at all, so `changedRows` sees an empty
    // memory, marks nothing, and simply records — the fresh-mount case, which
    // fires on every page load.
    const { changed, next } = changedRows(prior.current ?? new Map(), rows);
    prior.current = next;
    if (changed.size > 0) marks.current!.mark(changed);
  }, [rows]);

  // Unmounting with markers lit would otherwise leave timeouts holding a
  // setState against a gone component.
  useEffect(() => () => marks.current?.dispose(), []);

  return lit;
}

/**
 * Which rows are currently being written to — this pulse's signals, widened by
 * the locks recently seen.
 *
 * A REF for the echo's bookkeeping and STATE for what renders, the same split
 * `useChangeMarks` uses: the record of what was seen must not itself cause a
 * render, and the set of lit keys must.
 *
 * The echo is fed from every pulse, including the first: unlike a change
 * marker, a lock seen on the very first pulse is a real observation rather than
 * a first sighting of something that might always have been true. There is no
 * "starts silent" rule here, because nothing is being compared to a previous
 * value — the field says *a write is happening*, and it says it on its own.
 */
function useActivity(rows: readonly AgentRow[]): ReadonlySet<string> {
  const [echoing, setEchoing] = useState<ReadonlySet<string>>(() => new Set());
  const echo = useRef<ActivityEcho | null>(null);
  echo.current ??= new ActivityEcho(setEchoing);

  useEffect(() => {
    // Only what was SEEN locked. Rows without a lock are not mentioned at all,
    // which is what keeps the echo from ever being extended or contradicted by
    // an observation that found nothing.
    echo.current!.seen(rows.filter((r) => r.localLocked).map(rowKey));
  }, [rows]);

  // Unmounting with echoes running would otherwise leave timeouts holding a
  // setState against a gone component.
  useEffect(() => () => echo.current?.dispose(), []);

  // THE SECTION HAS THE LAST WORD — here rather than inside `activeRowKeys`,
  // and rather than at the eight places the set is read.
  //
  // `activeRowKeys` answers *is something being written to this row*, from the
  // row's own signals and the echo. That is a question about the BRANCH, its
  // tests pin it as one, and the echo's three bounds are stated in those terms.
  // Whether the mark may be DRAWN is a second question, about the section, and
  // folding it into the first would have made a predicate about local signals
  // silently depend on grouping.
  //
  // Applied here because this hook is what every render site reads through —
  // including the plan and slice HEADS, which aggregate with `rows.some(...)`
  // and would otherwise need the guard spelled twice more.
  const active = activeRowKeys(rows, echoing);
  const keys = new Set<string>();
  for (const row of rows) {
    const key = rowKey(row);
    if (active.has(key)) keys.add(key);
  }
  return keys;
}
















/**
 * What a board that has NOT completed a scan should say — or `null` where it
 * has, and the ordinary view takes over.
 *
 * Exported and pure because the bug was a CONDITION, not a layout: the render
 * asked `!ready && !error`, so any failure skipped the never-scanned branch and
 * fell through to the ordinary view — every section rendering `none` under an
 * amber "Last scan failed" line, which at a glance is a healthy board over an
 * empty estate. Three cases, and two of them produced the same screen.
 *
 * Measured 2026-08-28 against a board installed from npm: the truth for ten
 * seconds, then indistinguishable from a working board, forever.
 */
export function coldState(
  ready: boolean,
  error: string | undefined | null,
): { headline: string; failure: string } | null {
  // A board that HAS scanned is not cold, whatever it is now doing. Staleness
  // and a failing re-scan are different statements and the ordinary view owns
  // both — merging them would make an empty view claim data it never held.
  if (ready) return null;
  if (!error) return { headline: 'Waiting for the first fleet scan…', failure: '' };
  return {
    // What the reader is looking at, THEN why. The emptiness is the fact they
    // most need and the one the old render never stated.
    headline: 'This board has never completed a scan, so it has nothing to show.',
    // Verbatim. A friendlier message that dropped `bash exited 127` would have
    // made the 2026-08-28 diagnosis impossible.
    failure: `The last attempt failed: ${error}`,
  };
}

export function AgentList({
  fleet,
  pollSeconds,
  staleSeconds = null,
  onOpenPlan,
  cardForPlanFile,
  planFileForSlug,
  cards,
  dispatch,
  approve,
  reslice,
  deliver,
  implement,
  drop,
  continueWith,
  restartWith,
  idea,
  story,
  ticketFacts,
  phaseMap,
  stories,
  pulse = 0,
  onStarting,
  onRevealBranch,
  highlightBranch = '',
  revealNonce = 0,
  server,
  defaultBranch,
  checkoutClean,
  spawnContract,
  passkey = null,
  lastRelease = null,
  releaseHold,
  prHolds,
  mainRunBlocked,
}: AgentListProps) {
  // THE BOARD'S PLAN INDEX — every card and draft plan, keyed by file
  // basename and by slug, built once here and threaded to every row builder
  // that names a plan. `cards` is the board's own Planning cards; drafts and
  // the fleet plan index come from the fleet payload `AgentList` already
  // reads — `fleetPlans` is what lets the index resolve while `/api/board` is
  // slow or `null`, so the Delivery tab's prefix does not wait on it.
  const planIndex = useMemo(
    () => planIndexOf({ cards: cards ?? [], drafts: fleet?.draftPlans ?? [], fleetPlans: fleet?.plans ?? {} }),
    [cards, fleet?.draftPlans, fleet?.plans],
  );
  // Whether the server is answering at all. Not the same question as
  // `fleet.error`, which is a server that answered to say its scan failed.
  const stale = staleSeconds !== null;

  // Which rows changed their PR status in the last few seconds. Fed the WHOLE
  // fleet rather than one group's rows: a change frequently moves a row between
  // sections, and a memory scoped to a section would lose the prior value in
  // exactly that case — the case it most exists for.
  const marked = useChangeMarks(fleet.rows);

  // Which rows something is being written to. Fed the WHOLE fleet for the same
  // reason the change marks are: a row's signals do not decide its group, but
  // the group can change under it for other reasons, and a memory scoped to one
  // section would lose a running echo the moment its row moved.
  const active = useActivity(fleet.rows);

  // Which groups are folded. Seeded from `localStorage` on the first render
  // rather than in an effect: an effect would paint the crowded view once and
  // then fold it, which is a jump on every reload of a board that gets reloaded
  // several times an hour.
  //
  // Never derived from the ROWS. Collapsing is manual, always — an earlier idea
  // was to fold groups holding nothing actionable, dynamically, and the pulse
  // re-scans every five seconds, so rows would appear and vanish under the
  // cursor while the page jumped. A view meant to sit beside your work must not
  // move its own furniture. The same rule is why a row falling into a folded
  // group changes the count and nothing else: whoever folded `quiet` was asking
  // not to be interrupted by it.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => readCollapsed());
  const toggle = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeCollapsed(next);
      return next;
    });
  };
  // The plan rows of Release delivery are collapsed one by one; the reader's opened plans.
  const [openReleasePlans, setOpenReleasePlans] = useState<Set<string>>(() => new Set());
  const toggleReleasePlan = (plan: string) =>
    setOpenReleasePlans((prev) => {
      const next = new Set(prev);
      if (next.has(plan)) next.delete(plan);
      else next.add(plan);
      return next;
    });
  // The Tickets rows behind `… n more · show`; held here so a jump to a hidden ticket can open them.
  const [ticketsFoldOpen, setTicketsFoldOpen] = useState(false);
  // Opens the given sections and groups where the reader folded them, and persists that.
  const openKeys = (keys: readonly string[]) =>
    setCollapsed((prev) => {
      if (!keys.some((key) => prev.has(key))) return prev;
      const next = new Set(prev);
      for (const key of keys) next.delete(key);
      writeCollapsed(next);
      return next;
    });
  // The view and context of the last render, which the jump reads; the footer and the reveal effect sit outside it.
  const jumpState = useRef<{ view: DeliveryView | null; context: AnchorContext }>({ view: null, context: {} });
  // The one jump of the tab: opens the section, group and plan row that hold the anchor, then scrolls once it is
  // mounted. Opening is a `setState`, so it retries for 10 frames, then falls back to the plan row and the section.
  const jump: Jump = (anchor, options = {}) => {
    const { view, context } = jumpState.current;
    const owner = view === null ? null : anchorOwner(anchor, view, context);
    if (owner?.hidden === 'filter') return;
    if (owner !== null) {
      openKeys(owner.group === null ? [owner.section] : [owner.section, owner.group]);
      if (owner.plan !== null) setOpenReleasePlans((prev) => (prev.has(owner.plan!) ? prev : new Set(prev).add(owner.plan!)));
      if (owner.hidden === 'inner-fold') setTicketsFoldOpen(true);
    }
    const find = options.find ?? (() => document.getElementById(anchor));
    const show = options.show ?? (() => scrollToAnchor(anchor));
    let framesLeft = 10;
    const land = () => {
      const el = find();
      if (el !== null) {
        show(el);
        options.done?.();
        return;
      }
      if (framesLeft-- > 0) {
        requestAnimationFrame(land);
        return;
      }
      const fallbacks = [anchor, owner?.plan != null ? releasePlanAnchor(owner.plan) : null, owner !== null ? sectionAnchor(owner.section) : null];
      const fallback = fallbacks.find((id) => id !== null && document.getElementById(id) !== null);
      if (fallback != null) scrollToAnchor(fallback);
      options.done?.();
    };
    land();
  };

  // Scrolls to a revealed branch's row through the jump, so a folded section or group opens first. Keyed on
  // `revealNonce`, so a repeated reveal of the same branch fires again. The `fleet` dependency lands a reveal whose
  // row arrives in a later pulse; once landed, a pulse does not scroll again.
  const revealed = useRef('');
  useEffect(() => {
    const key = `${revealNonce}:${highlightBranch}`;
    if (highlightBranch === '' || revealed.current === key) return;
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const id = requestAnimationFrame(() =>
      jump(`agent-row-${highlightBranch}`, {
        show: (el) => {
          el.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
          revealed.current = key;
        },
      }),
    );
    return () => cancelAnimationFrame(id);
  }, [highlightBranch, revealNonce, fleet]);

  // Whether the reader asked to see only their own work.
  //
  // Seeded from `localStorage` in the initializer rather than in an effect, for
  // the reason the fold above is: an effect paints the unfiltered view and then
  // removes rows from under the cursor, on a board reloaded several times an
  // hour.
  //
  // OFF unless the reader turned it on — see `MINE_ONLY_BY_DEFAULT`. The
  // identity it filters against is the BOARD's, which arrives on a separate
  // fetch, so an unknown reader hides nothing rather than emptying the view.
  const [mineOnly, setMineOnly] = useState<boolean>(() => readMineOnly());
  // THE STRICTER "HIDE UNKNOWN TOO" CONTROL, parallel to `mineOnly` above and
  // read/written the same way. The stored string or `undefined`, never a
  // boolean: `mineMode` tells an absent key from a stored `'0'`.
  const [mineStrict, setMineStrict] = useState<string | undefined>(() => readMineStrict());
  // THE *SHOW EVERY TICKET* CONTROL — client state only, off on every load.
  const [showEveryTicket, setShowEveryTicket] = useState<boolean>(false);
  const toggleMineOnly = () => {
    setMineOnly((prev) => {
      const next = !prev;
      writeMineOnly(next);
      return next;
    });
  };


  // A PLAN HEAD'S FOLD OVERRIDES, keyed `open:<block>` and `shut:<block>` —
  // see `planBlockFold`. Not persisted: opening one plan's slices is a
  // momentary question, and a board reloaded several times an hour must not
  // restore it.
  const [openPlans, setOpenPlans] = useState<Set<string>>(() => new Set());
  const togglePlan = (key: string) => {
    setOpenPlans((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  // A MULTI-BRANCH SLICE'S FOLD, keyed `plan\0slice` (`sliceKeyOf`). Folded by
  // default and not persisted, for the reason the plan fold is not.
  const [openSlices, setOpenSlices] = useState<Set<string>>(() => new Set());
  const toggleSlice = (plan: string, wave: string) => {
    setOpenSlices((prev) => {
      const key = sliceKeyOf(plan, wave);
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // THE SAME FOLD, ONE LEVEL DOWN — a slice's branches, where it holds more than
  // one. Every argument above applies unchanged: collapsed by default, not
  // persisted, never derived from the rows.
  //
  // A SEPARATE SET rather than a shared one, keyed `plan\0wave`. Slice names
  // repeat across plans — `Shaped` and `Sized` each appear in several of this
  // estate's plans, and `Says` in three — so one namespace would fold every
  // `Shaped` in the section on one click. The NUL separator cannot occur in
  // either name, so the key is unambiguous where `plan/wave` would not be
  // (branch-shaped slice names exist).
  /**
   * The agent registry, by branch — the join `fleet.agents` never had.
   *
   * The scan collects it, the contract carries it, and until 2026-08-20 the
   * client's only mention of it was a comment: measured, zero readers. So an
   * agent row had no session id, no worktree and no command, and named its
   * BRANCH instead — which is why `tupleFromAgent` sat uncalled beside it.
   *
   * A Map rather than a `find` per row: WORKING holds one row per agent today,
   * but the lookup runs on every row of every section on every pulse.
   */
  const agentByBranch = new Map((fleet?.agents ?? []).map((a) => [a.branch, a]));

  // THE WORKING SECTION IS THE REGISTRY, joined BACK to branch rows —
  // `the-working-section-shows-every-worker`, slice 1. `agentByBranch` above maps
  // the registry onto branch rows and is read by every OTHER section to name the
  // agent that holds a branch; this is the inverse the WORKING section needs — a
  // branch→row map, so an entry can find the row it joins to. A worker renders
  // whether or not that lookup answers: `main`, a `…-recut` scratch branch and a
  // merged branch in DONE are exactly the entries the old branch-join missed.
  //
  // `fleet.rows` unfiltered, not `filteredRows`: the sprint filter hides branch
  // ROWS a reader is not focused on, but a WORKER is a fact about the fleet, and
  // hiding it because its plan is off-focus is the empty-section defect wearing a
  // filter. The join to a hidden row still carries that row's facts.
  const rowByBranch = new Map((fleet?.rows ?? []).map((r) => [r.branch, r]));
  // WHO IS READING, for the "only my work" filter. Derived from the board's
  // identity fields and its `People` directory, and nothing else — the row's
  // branch name is never consulted.
  const reader = useMemo(() => readerFrom(server), [server]);
  const ticketHref = useContext(TicketHrefContext);
  const amendReadings = useContext(AmendReadingsContext);
  // THE EFFECTIVE «MINE» MODE — the single value every filter below reads,
  // never the raw `mineOnly`/`mineStrict` flags. Gated on `comparableLogin`
  // inside `mineMode` itself, so a disabled chip and an emptied board can never
  // disagree.
  const mode = mineMode(reader, { mineOnly: mineOnly ? '1' : '0', strict: mineStrict }, 'delivery');
  // The strict control writes the opposite of the effective mode, not the
  // negation of the stored key, so a click always changes what the reader sees.
  const toggleMineStrict = () => {
    const next = mode !== 'mine';
    setMineStrict(next ? '1' : '0');
    writeMineStrict(next);
  };
  // THE AGENTS THIS READER ASKED FOR, through the agent arm of the ownership
  // rule. That arm answers `mine` or `unknown` (or, under the strict mode,
  // keeps only `mine`) — a worker stays a fact about the fleet otherwise. The
  // call is what lets the rule, rather than this component, decide that.
  const ownAgents = agentsForReader(fleet?.agents ?? [], reader, mode, rowByBranch);
  const workingRows = workingAgentRows(ownAgents, rowByBranch);
  // THE FLEET'S OWN VERIFY RUNS — a run ON A PLAN, not on a branch. `halted`,
  // `running` and `rows` come from `.plot/state/auto-verify-in-flight.json` as
  // the daemon last wrote it; `null` (the file unreadable) answers no rows and
  // no banner at all, by `verificationRows`'s own rule.
  const { haltedLine } =
    verificationRows(fleet?.verification ?? null);
  // THE FLEET'S OWN SPEC RUNS — the same shape as the verify runs above, read
  // from `.plot/state/auto-design-in-flight.json` via `fleet.design`. A verify
  // halt and a design halt are two independent facts, so `specHaltedLine`
  // stays its own nullable string rather than folding into `haltedLine`.
  const { haltedLine: specHaltedLine } =
    specRows(fleet?.design ?? null);
  // THE PLAN FILE of a plan-level row: the payload names only the slug, so the
  // file is read from the fleet's own rows (`planFileFromFleet`), which exist
  // before the board loads, and then from the board card with that slug
  // (`planFileForSlug`). "" where neither holds it, which `PlanLevelRowView`
  // renders as the slug with no link.
  const planFileOf = (slug: string): string =>
    planFileFromFleet(slug, fleet?.rows ?? [], fleet?.draftPlans ?? []) || (planFileForSlug?.(slug) ?? '');


  // Seconds since this payload arrived. The ages the server sent are true at the
  // moment of the poll and stale a second later, so a countdown built from them
  // alone would jump by the poll interval rather than tick. This is the only
  // clock the client adds, and it runs ONLY while something is polling: a
  // counter ticking toward a refresh that is not coming is exactly the false
  // statement the countdowns exist to remove.
  //
  // A dead server is that same false statement one layer up, and this is where
  // it was missing: the rule was written for a CLOSED TAB (`pollSeconds ===
  // null`) and a tab left open on a dead server keeps polling, so the clock
  // kept running against a scan that had stopped happening. `stale` is the
  // second reason to stop — the poll is still going out, but nothing is coming
  // back, so every number this clock advances is one the server has not
  // confirmed. It resumes on its own when the fetches land again: `stale` flips
  // back, the effect re-runs and resets the count, so a recovered view ticks
  // from the payload that just arrived rather than from where the frozen one
  // left off.
  // Set while the sections render, read by the footer below them: one `notPlaced` array feeds the count and the list.
  let unplacedForFooter: UnplacedView[] = [];
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setTick(0);
    if (pollSeconds === null || stale) return;
    const id = setInterval(() => setTick((n) => n + 1), 1_000);
    return () => clearInterval(id);
  }, [pollSeconds, stale, fleet.generatedAt]);

  // SPRINT FILTER — which active sprints to show. A set of slugs; empty means
  // no filter (show all). Plan-less rows (`row.sprint === ''`) always pass.
  //
  // NOT PERSISTED IN localStorage: this is a momentary focus (what am I
  // working on right now) rather than a standing preference.
  //
  // SYNCED TO THE URL, under its OWN parameter — `deliverySprint`, not the
  // Planning tab's `sprint` (`App.tsx:284`/`:1040`). The two tabs read
  // different membership (this one joins on `fleet.sprints`, the Planning tab
  // on `board.sprints`) and a reader narrowing one tab's view has given no
  // sign they want the other tab's view to move with it — sharing the
  // parameter would make that coupling accidental rather than argued. Read
  // once at mount (`readList`); every change writes back through `writeList`,
  // the same pair the Planning tab already uses (`lib/filters.ts`).
  const DELIVERY_SPRINT_PARAM = 'deliverySprint';
  const [sprintFilter, setSprintFilter] = useState<Set<string>>(
    () => new Set(readList(DELIVERY_SPRINT_PARAM)),
  );
  // THE ONE SETTER EVERY CHIP CLICK GOES THROUGH — the per-sprint chips and
  // the «My sprint» chip alike — so the stored `Set` and the URL can never
  // drift apart by one of two code paths forgetting to write one of them.
  const setSelection = (slugs: string[]) => {
    const next = new Set(slugs);
    setSprintFilter(next);
    writeList(DELIVERY_SPRINT_PARAM, [...next]);
  };
  // TOGGLE ONE SPRINT IN THE SELECTION — a per-sprint chip's whole vocabulary.
  // Goes through `setSelection` like every other setter here, so a per-sprint
  // click and the «My sprint» click cannot leave the URL and the `Set`
  // disagreeing about which sprints are selected. Starts from the scope's
  // selection, so a selected slug the reader does not own is dropped.
  const toggleSprintSlug = (slug: string) => {
    const next = new Set(sprintScope.selection);
    if (next.has(slug)) next.delete(slug);
    else next.add(slug);
    setSelection([...next]);
  };

  // The fleet's active sprints, guarded for payloads predating the field.
  // Zod's `.default([])` only fires at PARSE time; the client CASTS, so
  // `fleet.sprints` is `undefined` on an older server's payload.
  const activeSprints: FleetSprint[] = fleet.sprints ?? [];

  // SPRINT MEMBERSHIP — a lookup from sprint slug to its member plan slugs.
  //
  // Built from `fleet.sprints`, the same array `board.sprints` carries. The
  // plan "the-sprint-filter-says-what-it-filters" measured: the old filter on
  // `r.sprint` admitted 53 plan rows with empty sprint fields beside the 2
  // genuine plan-less rows (release, unplanned PR). This lookup joins on the
  // sprint FILE's membership list, matching what Board.tsx and Swimlanes.tsx
  // already do.
  const membership = useMemo(
    () => sprintMembershipLookup(activeSprints),
    [activeSprints],
  );

  // THE FILTERED ROWS. A sprint filter hides rows whose plan is not a member
  // of any selected sprint — joining on the sprint file's `- [ ] [slug]` list,
  // not on the plan's `Sprint:` back-reference field.
  //
  // TWO KINDS OF ROW PASS WITHOUT A MEMBERSHIP TEST — `rowIsSprintExempt`:
  //   - `kind: 'release'` — the release row (changeset-release/main)
  //   - `kind: 'pr'` AND `row.plan === ''` — an open PR no plan names
  // This is NOT "every row with no plan": a plan-less row of any other kind (a
  // loose `branch` with no open PR) reaches `slugPassesSprintFilter('')` and is
  // hidden. An `idea/*` row is kind `plan` and carries its draft's slug, so it
  // is asked about membership like any plan.
  // The old filter `r.sprint === ''` admitted 53 plan rows (slices/branches
  // whose sprint field was empty) alongside the 2 genuine plan-less rows.
  //
  // Applied BEFORE `rowsBySection`: the filter is about WHICH plans a reader
  // wants to see, and the sections are about WHERE those rows belong. Filtering
  // after sectioning would have the same effect but re-filter per section.
  // THE SELECTION THAT STILL FILTERS — #1145. The stored `Set` holds whatever
  // the reader has ever checked; `activeSprints` holds the sprints that exist
  // now. A sprint that closes leaves the second and stays in the first, and the
  // filter then asks `membership` about a slug it has no entry for, which fails
  // EVERY plan row — the closed sprint's own members included, because the
  // membership map is built from active sprints only.
  //
  // So the filter reads a DERIVATION rather than the stored `Set`, with the rule
  // the Planning tab already applies to its URL selection (`App.tsx:937`): keep the
  // selected values that are still options, and let an all-stale selection
  // collapse to no filter. No new rule, and the control and the filter can no
  // longer answer from two different sprint sets.
  //
  // DERIVED, NOT ONLY PRUNED. The effect below runs after the render that read
  // the new `activeSprints`, so a frame would filter on a dropped slug if the
  // derivation were not here too.
  const selectedSprints = useMemo(
    () => sanitizeSelection([...sprintFilter], activeSprints.map((s) => ({ value: s.slug, label: s.title }))),
    [sprintFilter, activeSprints],
  );
  // Is any sprint selected? Asked of the DERIVED list at every site below: a
  // `sprintFilter.size` read would turn the filter on for a slug that no longer
  // filters anything, which is the defect wearing a different number.
  // THE SCOPE — `deliveryScope` (`@plot-pm/domain`) decides from the selection,
  // the reader and the Active sprints: the release (every Active sprint, rows
  // not narrowed) or my sprint (the owned sprints the selection names). The
  // status card, You and Work items read it; Fleet and Tickets do not.
  const sprintScope = useMemo(
    () => deliveryScope(selectedSprints, reader, activeSprints.map((s) => ({ ...s, ownerHandle: s.ownerHandle ?? '' }))),
    [selectedSprints, reader, activeSprints],
  );
  const scopeSelection = [...sprintScope.selection];
  const sprintFilterOn = sprintScope.kind === 'my-sprint';
  // Should a row name its own sprint? Only while more than one is Active and
  // the selection does not already single one out — see `showsSprintSlug`.
  const showSprintSlug = showsSprintSlug(activeSprints.length, scopeSelection);

  // THE «My sprint» CHIP'S OWN CLICK: off selects every Active sprint the
  // reader owns, on selects none, while a per-sprint chip (`toggleSprintSlug`)
  // sets a subset. Both go through `setSelection`, so the stored `Set` and the
  // URL cannot drift between the two paths.
  const toggleMySprintChip = () => setSelection(sprintFilterOn ? [] : sprintScope.owned.map((s) => s.slug));

  // PRUNE THE STORED SELECTION, so a dropped sprint cannot come back. A branch
  // switch to a tree where the closed sprint is still Active returns it to
  // `fleet.sprints` (`workingTreeSprints` reads the checked-out tree), and a
  // slug kept in the `Set` would filter again with its box checked — a selection
  // this reader never made in this view.
  //
  // ONLY WHEN THE LIST IS NON-EMPTY. `workingTreeSprints` answers `[]` when the
  // sprint directory is missing or unreadable, which a checkout or a
  // fast-forward can cause for one poll. Pruning on that answer would delete a
  // live selection the next poll cannot restore. While the list is empty the
  // derived selection is empty anyway, so the filter is off for that poll and
  // comes back unchanged on the next one.
  useEffect(() => {
    if (activeSprints.length === 0) return;
    // THROUGH `setSelection`, not the raw `setSprintFilter` — a prune that
    // skipped it would update the in-memory `Set` and leave a stale slug on
    // screen in the URL, the exact drift `setSelection` exists to prevent.
    if (selectedSprints.length < sprintFilter.size) setSelection(selectedSprints);
  }, [activeSprints, selectedSprints]);
  const filteredRows = !sprintFilterOn
    ? fleet.rows
    : fleet.rows.filter((r) => rowInSprintSelection(r, scopeSelection, membership));

  // THE DELIVERY VIEW, before the chip row: the `Mine` chip counts the Release delivery plan rows the view reads.
  const mappingInput = {
    // UNFILTERED BY MINE: `deliveryMapping` applies the mode, so You keeps
    // every item that is not someone else's in every Mine mode.
    rows: filteredRows,
    slices: fleet.slices ?? [],
    agents: ownAgents,
    registryRead: fleet.registry !== undefined,
    drafts: draftPlanRows(fleet.draftPlans ?? [], fleet.rows ?? []),
    reader,
    mode,
    config: { autoReview: fleet.autoReview, correctionBudget: fleet.correctionBudget },
    tickets: fleet.issueAnswer === 'answered' ? fleet.waiting?.tickets : null,
    ticketSource: fleet.waiting?.source ?? null,
    ticketPlans: ticketPlanOwners(fleet.plans ?? {}, (f) => cardForPlanFile?.(f)),
    releases: sprintReleases(activeSprints, scopeSelection),
    sprints: (fleet.sprints ?? []).map((s) => ({ release: s.release, started: s.start ?? '' })),
    releaseTickets: fleet.releaseTickets,
    releaseUnbooked: fleet.releaseUnbooked?.answer,
    releaseTags: fleet.releaseTags,
    roleRuns: fleet.roleRuns ?? [],
    rateLimit: rateLimitOf(fleet.machine?.host, Date.now()),
    bounds: fleet.bounds,
    checksUrlOf: (planFile: string, pr: number) => cardForPlanFile?.(planFile)?.prs.find((p) => p.number === pr)?.checksUrl ?? '',
    slicePrsOf: (planFile: string) => cardForPlanFile?.(planFile)?.facts?.progress?.slicePrs,
    plans: countedPlanFactsOf(fleet.plans),
    releaseHold,
    prHolds,
    mainRunBlocked,
  };
  const mapping = deliveryMapping(mappingInput);
  const view = placeMapping(mapping, fleet.slices, activeSprints, sprintScope, new Date(Date.now()), planIndex);

  // THE CHIP ROW'S READINGS — `chipRow()` (`@plot-pm/domain`) decides every
  // chip's label, on/off, hidden count and disabled reason from these;
  // `chipReadings` only gathers them. Every sprint chip, «My sprint» and
  // each per-sprint chip, reads `fleet.rows` before the sprint filter against
  // the CURRENT selection, so a chip that is on reports the rows the screen
  // hides. The `Mine` chip reads `filteredRows`: after the sprint filter,
  // before its own effect.
  const chipRowReadings = chipReadings({
    rows: fleet.rows,
    sprintFilteredRows: filteredRows,
    agents: fleet?.agents ?? [],
    activeSprints: [...sprintScope.owned],
    selectedSprints: scopeSelection,
    membership,
    reader,
    mode,
    releasePlans: view.releaseMine,
  });

  // THE FILTERED ISSUES. Like rows, issues stay visible when no filter applies.
  // Issue rows have no sprint field, so they always pass the sprint filter.
  //
  // `fleet.waiting.tickets` IS *WAITING ON YOU*'S OWN ROW SET — the domain's
  // `waitingTickets` already applied its stricter default (hide and count an
  // unassigned ticket) server-side. `ticketsForReader` is the separate «Mine»
  // filter on top of that: in `mine-and-unknown` it hides a ticket only where
  // it is someone else's, and in `mine` it keeps a ticket only where its
  // assignees name the reader (`isMineStrict`). `fleet.waiting.source`
  // is the wire form of the domain's `TicketSource`, resolved once server-side
  // so this call needs no second host read. `fleet.issues` stays the fallback
  // for an older server with no `waiting` field.
  // THE SCOPE'S TICKETS — `scopeTickets` (`@plot-pm/domain`) answers the Delivered by the sprint and Found during
  // the sprint groups over the scope's plans, and the "no plan" counts without the finding keys.
  const scopeTicketView = scopeTickets<PlanTicketRow>({
    sprints: sprintScope.sprints,
    cards: (cards ?? []).map((c) => ({ ...c, prs: c.prs.map((p) => p.number) })),
    rows: fleet.planTicketRows ?? [],
    ticketPlans: fleet.ticketPlans ?? {},
    waiting: fleet.waiting === undefined || fleet.waiting === null ? null : {
      hidden: fleet.waiting.hidden ?? 0,
      unassigned: fleet.waiting.unassigned ?? 0,
      assignedToOthers: fleet.waiting.assignedToOthers ?? 0,
      complete: fleet.waiting.complete ?? true,
      unassignedKeys: fleet.waiting.unassignedKeys ?? [],
      assignedToOthersKeys: fleet.waiting.assignedToOthersKeys ?? [],
    },
    answer: trackerReadingOf(fleet),
    reader,
    source: fleet.waiting?.source ?? null,
    mine: deliveryMineOf(mode),
    ticketHref,
  });
  const waitingBlock = waitingView(fleet.waiting, fleet.issues, showEveryTicket, (tickets) =>
    ticketsForReader(tickets, reader, fleet.waiting?.source ?? null, mode, ticketPlanOwners(fleet.plans ?? {}, (f) => cardForPlanFile?.(f))),
    scopeTicketView.noPlan,
  );
  const filteredIssues = waitingBlock.tickets;

  // HOW MANY WORKERS THE FILTER HIDES — `the-filter-does-not-hide-a-worker`,
  // slice Named. The WORKING section deliberately shows ALL live workers (a
  // worker is a fact about the fleet, not about a reader's focus), but the
  // control should name when a filter WOULD hide workers if applied. This
  // count is passed to `ParallelAgentsStepper` to show "(N hidden by filter)".
  //
  // A worker's plan comes from the joined row — `row?.plan`. A worker with no
  // joined row (e.g. on `main`, on a scratch branch, or between branches) has
  // no plan to filter by and is never hidden. Only workers whose plan exists
  // and would NOT pass the sprint filter are counted.
  const workersHiddenByFilter = useMemo(() => {
    if (!sprintFilterOn) return 0;
    return workingRows.filter(({ row }) => {
      // No plan → not hidden (would pass any filter)
      if (!row?.plan) return false;
      // Check if this plan FAILS the sprint filter
      return !slugPassesSprintFilter(row.plan, scopeSelection, membership);
    }).length;
  }, [workingRows, sprintFilterOn, sprintScope, membership]);

  // HOW MANY AGENTS THE REGISTRY HOLDS THAT ARE NOT WORKING — the figure the
  // section's own tally cannot give, and the only one of the two worth a word.
  //
  // WHY NOT `N running`. The section renders `workingRows`, which
  // `workingAgentRows` has ALREADY filtered to `isLiveState`, so the tally IS
  // the live count: printing `WORKING (3) · 3 running` states one number twice,
  // which is the `3 manifests, 3 agents` failure this slice exists to remove,
  // one figure along. The number that disagrees with the tally is the
  // REGISTRY's, which holds every entry regardless of state — the finished
  // desks, the stalled ones, the ones whose worker exited.
  //
  // So the header says how many entries the section is NOT showing. Measured
  // 2026-09-07 and quoted at `fleet.ts:2674`: six spent workers ran 23-25 hours
  // against an 8-hour bound. Those six render in WAITING ON YOU as problem
  // reports; what WORKING's header adds is that the fleet is holding them at
  // all, which is the fact an operator reading the cap needs.
  //
  // `isLiveState` rather than a literal pair, so the enum and this filter cannot
  // drift — it is the denylist reading, which means an unrecognised tenth state
  // counts as live. That is the safe direction: a state this board does not know
  // is a worker it cannot rule out, so it is never reported as idle.
  const agentsNotWorking = useMemo(
    () => notWorkingEntries(fleet?.agents ?? [], fleet?.rows ?? []),
    [fleet?.agents, fleet?.rows],
  );

  // Degrade, do not hide: before the first scan lands this says so rather than
  // showing an empty list, which would read as "no agents are working".
  //
  // Deliberately BEFORE the staleness check and deliberately unchanged by it: a
  // tab that has never had an answer cannot have one it no longer trusts. The
  // two are different statements, and merging them would make an empty view
  // claim data it never held.
  const cold = coldState(fleet.ready, fleet.error);
  if (cold) {
    // THE `&& !fleet.error` USED TO BE HERE, AND IT WAS THE DEFECT. Any error
    // skipped this branch, so a board whose FIRST scan fails fell through to
    // the ordinary view: every section rendering `none`, under an amber
    // "Last scan failed" line. At a glance that is a healthy board over an
    // empty estate — and the amber line hedges the wrong way for this case,
    // appending "showing the last successful pulse below" only when `ready`,
    // so a board that never scanned said nothing about the emptiness beneath.
    //
    // Measured 2026-08-28 against a board installed from npm: the truth for ten
    // seconds ("Waiting for the first fleet scan…"), then indistinguishable
    // from a working board, forever. Two readers concluded the release was
    // broken; it was not.
    //
    // The sections are SUPPRESSED rather than filled. Rendering `none` per
    // section is a claim about the repository, and a board that never completed
    // a scan has no basis for one.
    return (
      <div className="text-sm text-slate-500">
        <p>{cold.headline}</p>
        {/* The failure text is the only actionable thing on screen. A friendlier
            message that dropped `bash exited 127` would have made the 2026-08-28
            diagnosis impossible, so it is kept verbatim and second — what the
            reader is looking at, then why. */}
        {cold.failure && (
          <p data-never-scanned className="mt-1 text-amber-600 dark:text-amber-500">
            {cold.failure}
          </p>
        )}
      </div>
    );
  }

  // Both countdowns come from the SERVER, because both are the server's own
  // gates. An earlier version computed this one from the client's poll interval
  // and it read "next in 0s" permanently: `ageSeconds` dates the server's scan
  // (5 s timer) while the client polls every 4 s, so `interval − age` was
  // reliably negative and the clamp did the rest. Subtracting one clock's age
  // from another clock's interval produces a number that is never right.
  //
  // `== null` rather than `=== null`: a server that predates the field sends
  // nothing, and whether that arrives as null or undefined depends on whether
  // the response was parsed through the schema. Both mean "not reported", and
  // treating undefined as a number renders "next in NaNs".
  //
  // `stale` removes the countdown rather than freezing it, because a frozen
  // number is still a prediction. "next in 3s" held at 3 says a refresh is
  // three seconds away, and no refresh is coming; the clamp the code already
  // had said the same thing louder, sitting at "next in 0s" — which reads as
  // *about to happen* — for as long as the server stayed down. There is no
  // honest number here, so there is no number.
  const gitNext =
    pollSeconds === null || stale || fleet.scanNextInSeconds == null
      ? null
      : Math.max(0, fleet.scanNextInSeconds - tick);
  // The PR countdown comes from the SERVER, because only the server knows its
  // own backoff. Absent (an older server) means no countdown at all — a client
  // assuming 60 s would count to zero and sit there through a 120 s wait.
  const prNext =
    pollSeconds === null || stale || fleet.prNextInSeconds == null
      ? null
      : Math.max(0, fleet.prNextInSeconds - tick);

  // Every status the board has to report, gathered into ONE panel rather than
  // stacked as a banner apiece — the corrected shape of
  // bug/a-degraded-view-says-so-at-the-top. Each was its own top-of-list `<p>`;
  // a third would have pushed the rows down the page, and two independent ones
  // read as unrelated notes. The panel ranks them (see `orderStatuses`), so the
  // order these are pushed in does not decide what the reader sees first —
  // severity does. Severities are spaced so a later status can slot between two.
  //
  // The distinctions the four separate banners drew are PRESERVED, now as
  // severity rather than as vertical position:
  //   · a dead SERVER (nothing came back) outranks everything — the whole view
  //     is gone, not merely degraded, so it is the one rose status;
  //   · a failed SCAN (the server answered to say its scan broke) is a distinct
  //     failure from the dead server, and both can be true at once — the panel
  //     holds both and pages between them rather than letting one erase the
  //     other;
  //   · a SHRINK (a scan that exited 0 and lost rows) is the smaller fact a
  //     dead server or a broken scan can both explain, so it ranks below them;
  //   · an unreachable HOST (PR data) is the least severe — another API
  //     answered and the rows are real.
  const statuses: BoardStatus[] = [];
  if (stale) {
    statuses.push({
      key: 'stale',
      severity: 40,
      tone: 'rose',
      text: `Not reaching the board server — last heard ${staleSeconds}s ago. `
        + 'The numbers below are frozen at that moment and are no longer being checked.',
    });
  }
  if (fleet.error) {
    statuses.push({
      key: 'scan-failed',
      severity: 30,
      tone: 'amber',
      text: `Last scan failed: ${fleet.error}`
        + (fleet.ready ? ' — showing the last successful pulse below.' : ''),
    });
  }
  // A LIVE fleetd ON ANOTHER SNAPSHOT PROTOCOL: the board reads nothing for
  // itself, so the view is fleetd's bridge until the restart the note names.
  // `heldViewNote` owns the wording (#3528).
  if (fleet.heldNote) {
    statuses.push({
      key: 'held-view',
      severity: 25,
      tone: 'amber',
      text: fleet.heldNote,
    });
  }
  if (fleet.shrink) {
    statuses.push({
      key: 'shrink',
      severity: 20,
      tone: 'amber',
      text: shrinkNote(fleet.shrink, fleet.ageSeconds + tick),
    });
  }
  // `prStatusEntry` owns the WORDING and the LEVEL — the domain's `prStatus`
  // classifies (bug/the-pr-status-has-a-level-and-a-cause), and this reads the
  // decision rather than re-deriving it. Null exactly when the level is
  // `info`, the absent-when-healthy contract this panel states for every
  // entry.
  const prEntry = prStatusEntry(fleet);
  if (prEntry) statuses.push(prEntry);
  // THE SCAN'S OWN HOST, beside the board's — the same category of fact one
  // level up, so it takes the same treatment rather than a second visual
  // language for *we do not know*. `scanHostNote` owns the wording (a spent
  // budget says so and says to wait; an unreachable host says to look); the
  // panel owns the frame and the placement, exactly as with `prStatusEntry`.
  //
  // BETWEEN a shrink and a spent PR budget, in the gap the severities were
  // spaced to leave. It outranks `pr-error` because the degradation is wider —
  // there the rows are real and one API is missing, here EVERY branch below was
  // derived without a PR answer and none was offered to `--next`. It ranks
  // below a shrink because a shrink is rows that vanished, which a reader must
  // meet first.
  const scanHostMessage = scanHostNote(fleet);
  if (scanHostMessage) {
    statuses.push({
      key: 'scan-host',
      severity: 15,
      tone: 'amber',
      text: scanHostMessage,
    });
  }
  // THE REPOSITORY'S OWN HEALTH, not the board's — a fact fleetd already wrote
  // to `.plot/state/default-branch.json`. `defaultBranchStatus` returns null
  // for everything but a settled red, so an absent or healthy reading pushes
  // nothing here.
  const defaultBranchEntry = defaultBranchStatus(defaultBranch ?? null);
  if (defaultBranchEntry) statuses.push(defaultBranchEntry);
  // A person's hold of a release: every merge into the default branch waits on them.
  const releaseHoldEntry = releaseHoldStatus(releaseHold);
  if (releaseHoldEntry) statuses.push(releaseHoldEntry);
  // THE BOARD'S OWN CHECKOUT, not the repository's CI — #2311 (docs/plans/
  // 2026-10-21-fleet-work-leaves-the-main-checkout.md). `checkoutHealthStatus`
  // returns null for a clean or unreadable checkout; a behind checkout is
  // shown by `PlanSourceLine`, not here.
  const checkoutEntry = checkoutHealthStatus(checkoutClean ?? null);
  if (checkoutEntry) statuses.push(checkoutEntry);
  // THE BOARD'S OWN SPAWN CONTRACT against the gate's — #2728
  // (docs/plans/2026-10-26-a-board-or-fleetd-older-than.md). `spawnerStatus`'s
  // pid argument exists to catch a record describing a process that already
  // exited; the wire payload instead carries THIS board's own live reading of
  // itself, so there is no stale record to distrust and the identity match is
  // certain by construction. `WIRE_IDENTITY_PID` is a fixed, matching pair
  // used only to satisfy that shared signature from this call site. Two
  // independent entries, never folded into one: `spawnerStatusEntry` is the
  // stale/current/unknown verdict, `bundleDriftEntry` is evidence a rebuild
  // happened and says nothing about staleness by itself.
  const spawnVerdict = spawnerStatus(
    spawnContract ? { pid: WIRE_IDENTITY_PID, spawnContract: spawnContract.spawnContract } : null,
    WIRE_IDENTITY_PID,
    spawnContract?.gateNumber ?? null,
  );
  const spawnEntry = spawnerStatusEntry(spawnVerdict);
  if (spawnEntry) statuses.push(spawnEntry);
  const driftEntry = spawnContract
    ? bundleDriftEntry(
        bundleDriftDetected(spawnContract.bundleHash, spawnContract.runningBundleHash),
        spawnContract.bundlePath,
        spawnVerdict,
      )
    : null;
  if (driftEntry) statuses.push(driftEntry);

  return (
    <div className="space-y-4">
      {/* The board-status panel — one box carrying every status above, the
          view-status line stays at the foot. See `StatusPanel`. */}
      <StatusPanel statuses={statuses} />

      {/* THE DELIVERY FILTERS — one row of toggle chips (`My sprint`,
          `Mine (<identity>)`, `Waiting on me`) and the estate totals at the
          row's right end. Replaces the sprint card and
          the `Only my work` checkbox — two cards and three control styles,
          per issue #2080 — with one row every chip shares. Placed before the
          sections so it is above the list.

          Every chip's label/on/hiddenCount/disabledReason is `chipRow()`'s
          answer (`@plot-pm/domain`); `chipRowReadings` above builds what it
          reads and this only renders what it returns. */}
      <DeliveryFilters
        readings={chipRowReadings}
        onToggleSprint={toggleMySprintChip}
        onToggleMine={toggleMineOnly}
        onToggleStrict={toggleMineStrict}
        sprints={[...sprintScope.owned]}
        selectedSprints={scopeSelection}
        onToggleSprintSlug={toggleSprintSlug}
        mineBoardAnswered={server !== undefined}
        estateTotals={fleet.estateTotals}
      />

      {/* THE MASTER AGENT ROW — the branch the main checkout is on.

          Placed above the sections because it answers "where am I", which is
          context for the rows that follow rather than one of them. It is NOT a
          row in any section — it has no PR, no worker, no slice — and placing
          it inside one would make it look like it belongs there.

          ONLY when non-empty. An empty `masterAgentBranch` means detached HEAD,
          not a git repo, or unresolvable main checkout — all three produce no
          element rather than a placeholder or a fabricated SHA. The label and
          the line go together: a label beside nothing is worse than nothing.

          The link uses `branchUrlBase + masterAgentBranch`, the same composition
          the server applies to each row's `branchUrl`. Empty base renders as
          plain text — the rule every row follows for an unrecognised host.
      */}
      {fleet.masterAgentBranch && (
        <MasterAgentLine branch={fleet.masterAgentBranch} branchUrlBase={fleet.branchUrlBase} />
      )}

      {/* THE SECTIONS, spaced apart from each other and from nothing else.

          Their own container so the gap between two sections is a number this
          list owns. The page container above is `space-y-4` and holds the
          banners as well; a section break has to read as a bigger break than a
          row break (35–36 px rows, `py-2`), and 16 px was not it. */}
      <div data-sections className="space-y-8">
      {(() => {
        // THE RULE DECIDES; THIS BLOCK RENDERS. `placeDelivery` placed every
        // work item and every agent once; `deliveryView` orders that answer by
        // `DELIVERY_LAYOUT`. Nothing below computes a section, a group, a link
        // target or a reason.
        const cardSprintOf = (s: FleetSprint) => ({ ...s, release: s.release ?? '', end: s.end ?? '', ownerHandle: s.ownerHandle ?? '', members: s.members ?? [] });
        const placement = placeDelivery(mapping.readings, mapping.input);
        // THE RELEASE CARDS READ EVERY ROW TOO, and every reader sees the same cards.
        // They read every Active sprint in both scopes, because the to-do list's
        // "Approve release" line reads them. A card no Active sprint names counts
        // the section's own plans and slices.
        const releaseCardView = releaseCardsOf(activeSprints.map(cardSprintOf), reader.directory, { ...mappingInput, rows: fleet.rows }, view.releaseCarried);
        // THE RELEASE GROUP READS EVERY ROW over the scope's sprints: the Sprint filter hides
        // rows, and a group that follows it would call an unselected sprint's reading missing.
        const releaseGroupView = releaseGroupOf(
          { kind: sprintScope.kind, sprints: sprintScope.sprints.map(cardSprintOf) },
          reader, { ...mappingInput, rows: fleet.rows }, view.releaseCarried, lastRelease,
        );
        unplacedForFooter = view.notPlaced;
        const unplacedFolded = isFolded('section', 'not-placed', view.notPlaced.length, collapsed);
        const unplacedPace = headingPace(groupPace(view.notPlaced.flatMap((u) => u.rows), active), unplacedFolded);
        const youHead = youHeaderOf({
          view, placement, reader, ticketAnswer: trackerReadingOf(fleet), phaseMap,
          stories: stories ?? [], cards: cards ?? [],
          releases: releaseCardView.cards, releaseRows: releaseCardView.rows, passkey, origin: typeof location === 'undefined' ? undefined : location.origin,
        });
        // THE SEVEN COLUMNS' BY CELL AND THE HELD-GROUP HEADERS — domain properties, rendered here.
        const sprintView = { scope: sprintScope.kind === 'my-sprint' ? 'my-sprint' as const : 'release' as const, mine: mode === 'all' ? 'off' as const : mode === 'mine' ? 'strict' as const : 'mine' as const };
        const forms = rowFormsOf(mapping, placement, Date.now(), (row) => rowSprintMembership(row, membership, sprintView));
        const switches = switchesOf(fleet);
        // THE LOOKUP READS THE PAYLOAD AND BUILDS NO ADDRESS: an empty `url` stays empty and the mark renders as text.
        const cardPrOf = (pr: number) => {
          for (const card of cards ?? []) {
            const found = card.prs.find((p) => p.number === pr);
            if (found !== undefined) return found;
          }
          return undefined;
        };
        const linkHandlers: LinkHandlers = {
          context: {
            plan: '',
            branchUrlBase: fleet.branchUrlBase ?? '',
            prUrl: (pr) => cardPrOf(pr)?.url ?? null,
            checksUrl: (pr) => cardPrOf(pr)?.checksUrl ?? null,
            planFileOf: (p) => planFileOf(p),
            branchOfAgent: (id) => mapping.agentsById[id]?.branch ?? '',
          },
          onPlan: (file) => { onOpenPlan?.(file); },
          onReveal: (branch) => onRevealBranch?.(branch),
          onAct: () => undefined,
          onJump: (anchor) => jump(anchor),
          hiddenReason: (anchor) => hiddenReason(anchor),
        };
        // THE WORK ITEMS CELLS ARE A DOMAIN PROPERTY: `workItemCells` decides the status pills, their links and By; this renders them.
        const workCellsOf = (item: PlacedItemView) => {
          const placed = item.placement;
          if (placed === null || placed === undefined || placed.section !== 'work-items') return null;
          const facts = itemRowFactsOf(mapping, placed.id);
          const sprint = rowSprintMembership({ kind: placed.kind, plan: facts.plan ?? '' }, membership, sprintView);
          return workItemCells(placed, facts, sprint)?.cells ?? null;
        };
        const byItem = (item: PlacedItemView) => {
          const by = workCellsOf(item)?.by ?? forms.items.get(item.placement?.id ?? '')?.by ?? null;
          return by === null ? undefined : <RowCell cell={by} handlers={linkHandlers} />;
        };
        const pillsItem = (item: PlacedItemView) => {
          const cells = workCellsOf(item);
          return cells === null ? undefined : <StatusPills pills={cells.status} handlers={linkHandlers} />;
        };
        // THE YOU ROW'S LEAD IS A DOMAIN PROPERTY: `youRowCells` decides the verb and what waits; this renders them.
        // The You cells of an item and the consequence phrase `planHeadLines` compares; `null` outside You.
        const youCellsOf = (item: PlacedItemView) => {
          const placed = item.placement;
          if (placed === null || placed === undefined || placed.section !== 'you') return null;
          const facts = itemRowFactsOf(mapping, placed.id);
          const planFile = item.rows[0]?.planFile || item.draft?.planFile || '';
          const count = planFile === '' ? undefined : cardForPlanFile?.(planFile)?.sliceSummary?.slices;
          const counted: typeof facts & { slices?: number } = count === undefined ? facts : { ...facts, slices: count };
          const sprint = rowSprintMembership({ kind: placed.kind, plan: facts.plan ?? '' }, membership, sprintView);
          const cells = youRowCells(placed, counted, sprint);
          if (cells === null || cells.verb === null) return null;
          return { placed, cells, phrase: REASON_DO[placed.reason].consequence(counted) };
        };
        // The consequence cell with `drop` taken out of its marks and `add` put in front; the cell itself where neither applies.
        const consequenceWith = (cell: Cell | null, drop: string | null, add: readonly string[]): Cell | null => {
          if (drop === null && add.length === 0) return cell;
          const kept = (cell?.parts ?? (cell === null ? [] : [{ value: cell.value, link: null }])).filter((p) => p.value !== drop);
          const parts = [...add.map((value) => ({ value, link: null })), ...kept];
          return parts.length === 0 ? null : { value: parts.map((p) => p.value).join(' · '), links: cell?.links ?? [], parts };
        };
        // THE YOU ROW'S LEAD IS A DOMAIN PROPERTY: `youRowCells` decides the verb and what waits, and `planHeadLines`
        // decides which consequence a plan head says once (`drop` on a slice, `add` on the head); this renders them.
        const youLead = (item: PlacedItemView, drop: string | null = null, add: readonly string[] = []): YouLead | null => {
          const you = youCellsOf(item);
          if (you === null || you.cells.verb === null) return null;
          const consequence = consequenceWith(you.cells.consequence, drop, add);
          return {
            verb: <YouVerb verb={you.cells.verb.value} tone={REASON_DO[you.placed.reason].tone} reason={item.draft === null ? null : DRAFT_VERB_REASON} />,
            consequence: consequence === null ? <span /> : <RowCell cell={consequence} handlers={linkHandlers} />,
          };
        };
        const withLead = (item: PlacedItemView, node: React.ReactNode, key?: string, drop: string | null = null, add: readonly string[] = []) => {
          const lead = youLead(item, drop, add);
          return lead === null ? node : <YouLeadContext.Provider key={key} value={lead}>{node}</YouLeadContext.Provider>;
        };
        const slices = fleet.slices;
        const issues = fleet.issueAnswer === 'answered' ? filteredIssues : [];
        const ticketSplit = splitTicketRows(issues, placement.tickets, placement.unplaced, scopeTicketView.findingKeys);
        const ticketInput = {
          answer: trackerReadingOf(fleet),
          assigned: ticketSplit.assigned,
          others: ticketSplit.others,
          unassigned: scopeTicketView.noPlan?.unassigned ?? fleet.waiting?.unassigned ?? null,
          hidden: scopeTicketView.noPlan?.hidden ?? fleet.waiting?.hidden ?? 0,
          showAll: showEveryTicket,
        };
        // THE EMPTY KINDS AND THE MINE-HIDDEN COUNTS — view properties, rendered here.
        const wholePlacement = mode === 'all' ? placement : placeDelivery(mapping.wholeReadings, { ...mapping.input, mine: 'off' });
        const hiddenCounts = sectionHiddenCounts({
          shown: placement.items,
          whole: wholePlacement.items,
          agents: { total: fleet.agents?.length ?? 0, kept: ownAgents.length },
          tickets: { before: waitingView(fleet.waiting, fleet.issues, showEveryTicket, (t) => t).tickets.length, after: filteredIssues.length },
          releasePlans: { before: view.releasePlanTotal, after: view.releasePlanCount },
        });
        const emptyScope = { kind: sprintScope.kind, sprints: sprintScope.sprints.map((s) => s.title || s.slug) };
        const machine = machineHealth(fleet.machine, hostAnswer(fleet));
        const youFoot = youFooter({
          issueAnswer: fleet.issueAnswer ?? null,
          unplanned: ticketSplit.assigned.filter((t) => t.planned !== true).length,
          note: issueNote(fleet) ?? fleet.issueError ?? null,
        });
        const empties = deliveryEmpties(view, {
          hidden: hiddenCounts,
          scope: emptyScope,
          mine: mapping.input.mine,
          issueAnswer: fleet.issueAnswer ?? null,
          issueNote: issueNote(fleet) ?? fleet.issueError ?? null,
          supervisor: fleet.supervisor ?? null,
          headroom: fleet.machine?.headroom ?? 'unmeasured',
          health: machine,
        });
        const onScopeOff = (section: DeliverySection | 'tickets') => (offersScopeOff(section, sprintScope.kind) ? toggleMySprintChip : undefined);
        // THE JUMP'S CONTEXT: the Tickets rows behind the inner fold, and the views a filter narrows. The
        // wider views are built only when a jump misses the shown view, and only for a filter that is on.
        const ticketsShown = (foldOpen: boolean) => new Set(ticketsSection({ ...ticketInput, foldOpen }).rows.map((t) => ticketAnchor(t.number)));
        const unfolded = ticketsShown(false);
        const foldedTickets = new Set([...ticketsShown(true)].filter((anchor) => !unfolded.has(anchor)));
        const now = new Date(Date.now());
        // THE FOLDED SUMMARIES — view properties over the rows each section shows, rendered here.
        const summaries = sectionSummariesOf({
          mappingInput, fleet, reader, phaseMap, stories: stories ?? [], cards: cards ?? [],
          releases: releaseCardView.cards, releaseRows: releaseCardView.rows, passkey, origin: typeof location === 'undefined' ? undefined : location.origin,
          slices: fleet.slices, sprints: activeSprints, scope: sprintScope, now, planIndex,
          tickets: { issues: filteredIssues, before: waitingView(fleet.waiting, fleet.issues, showEveryTicket, (t) => t).tickets.length, showAll: showEveryTicket },
          scopeTickets: scopeTicketView,
        });
        let wider: WiderView[] | null = null;
        const context: AnchorContext = {
          foldedTickets,
          get wider() {
            if (wider !== null) return wider;
            wider = [];
            const widen = (input: typeof mappingInput) => placeMapping(deliveryMapping(input), fleet.slices, activeSprints, sprintScope, now, planIndex);
            if (mode !== 'all') wider.push({ view: widen({ ...mappingInput, mode: 'all' }), by: 'mine' });
            if (sprintFilterOn) wider.push({ view: widen({ ...mappingInput, mode: 'all', rows: fleet.rows }), by: 'scope' });
            return wider;
          },
        };
        jumpState.current = { view, context };
        const hiddenReason = (anchor: string) => {
          const owner = anchorOwner(anchor, view, context);
          return owner?.hidden === 'filter' ? owner.reason : null;
        };
        const linkLine = (key: string, links: LinkView[], arrow: string) =>
          links.length === 0 ? null : (
            <li key={key} role="row" data-delivery-link className="px-3 pb-1 text-xs text-slate-500 dark:text-slate-400">
              <span role="gridcell">
                {arrow}{' '}
                {links.map((l, i) => {
                  const what = tupleWhatOf(l.icon ?? null);
                  const hidden = hiddenReason(l.anchor);
                  return (
                    <span key={l.anchor}>
                      {i > 0 && ' '}
                      {hidden !== null ? (
                        <button type="button" disabled data-hidden-reason={hidden} title={hidden} className="cursor-not-allowed font-mono">
                          {l.label}
                        </button>
                      ) : what === null ? (
                        <a href={`#${l.anchor}`} onClick={(e) => { e.preventDefault(); jump(l.anchor); }} className="font-mono text-blue-600 hover:underline dark:text-blue-400">
                          {l.label}
                        </a>
                      ) : (
                        <LinkTupleView
                          segments={artifactTuple({ what, label: l.label, href: `#${l.anchor}` }, () => undefined)}
                          controls={[{ onFollow: () => jump(l.anchor) }]}
                        />
                      )}
                    </span>
                  );
                })}
              </span>
            </li>
          );
        const rowProps = (r: AgentRow) => ({
          row: r,
          onOpenPlan,
          sprintExempt: sprintFilterOn && rowIsSprintExempt(r),
          card: cardForPlanFile?.(r.planFile) ?? null,
          dispatch,
          implement,
          continueWith,
          restartWith,
          pulse,
          onStarting,
          marked: marked.has(rowKey(r)),
          active: active.has(rowKey(r)),
          agent: agentByBranch.get(r.branch) ?? null,
          // A branch row names no wave: the slice row above it does.
          sliceName: null,
          onRevealBranch,
          highlighted: r.branch === highlightBranch,
          showSprintSlug,
          planIndex,
          onJump: jump,
          details: detailLines([r], null),
        });
        const anchorOf = (item: PlacedItemView) => (
          <li key={`anchor-${item.anchor}`} role="presentation" id={item.anchor} className="h-0" />
        );
        // The links to the agents acting on the item. A loose item's actions sit in its row's `⋯` menu.
        const itemTail = (item: PlacedItemView) => [
          ...item.rows.flatMap((r) =>
            r.nobody?.cause !== 'route-next-sprint' || r.pr === null
              ? []
              : [
                  <li key={`route-decide-${item.anchor}-${r.pr.number}`} role="row" data-delivery-route-decide={r.pr.number} className="min-w-0 px-3 pb-1 text-xs text-slate-500 dark:text-slate-400">
                    <span role="gridcell" className="block min-w-0">
                      <RouteDecideControl row={r} />
                    </span>
                  </li>,
                ],
          ),
          ...item.rows.flatMap((r) =>
            r.nobody?.cause !== 'ticket-plan-missing' || r.pr === null
              ? []
              : [
                  <li key={`ticket-plan-retry-${item.anchor}-${r.pr.number}`} role="row" data-delivery-ticket-plan-retry={r.pr.number} className="min-w-0 px-3 pb-1 text-xs text-slate-500 dark:text-slate-400">
                    <span role="gridcell" className="block min-w-0">
                      <TicketPlanRetryControl row={r} />
                    </span>
                  </li>,
                ],
          ),
          ...item.rows.flatMap((r) => {
            const facts = prHoldFactsOf(r);
            if (facts === null || r.pr === null) return [];
            return [
              <li key={`pr-hold-${item.anchor}-${r.pr.number}`} role="row" data-delivery-pr-hold={r.pr.number} className="min-w-0 px-3 pb-1 text-xs text-slate-500 dark:text-slate-400">
                <span role="gridcell" className="block min-w-0">
                  <PrHoldControl pr={r.pr.number} facts={facts} hold={prHoldViewOf(mapping.prHolds, r.pr.number)} />
                </span>
              </li>,
            ];
          }),
          linkLine(`links-${item.anchor}`, item.links, '← agents:'),
        ];
        const openOf = (item: PlacedItemView) => item.rows[0]?.pr?.url || item.rows[0]?.branchUrl || '';
        // A loose item's `items` menu renders through the grouped row's renderer, as a one-branch group.
        const looseMenuOf = (item: PlacedItemView) => {
          const first = item.rows[0];
          if (item.menu.kind !== 'items' || item.placement?.section !== 'you' || item.placement.reason !== 'loose' || first === undefined) return undefined;
          return (
            <CleanUpMenu
              menu={{ kind: 'branches', branches: [{ branch: first.branch, items: item.menu.items }], trigger: item.menu.trigger }}
              opens={new Map([[first.branch, openOf(item)]])}
              label={`Actions for ${first.branch}`}
            />
          );
        };
        // THE GROUPED UNBLOCK ROW: `looseGroupRow` decides the verb, the count and the age span; this renders them.
        const looseGroupBody = (block: LooseGroupBlockView) => [
          ...block.items.map(anchorOf),
          <li key={block.key} role="row" data-delivery-row="" data-loose-group={block.items.length} className={`relative flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 delivery-row delivery-row-ruled sm:grid ${TUPLE_TRACKS} sm:items-baseline sm:gap-x-3`}>
            <span role="gridcell" className={MARKS_CELL} />
            <span role="gridcell" data-row-cell="kind" className="delivery-kind min-w-0 shrink-0 truncate">
              <YouVerb verb={block.row.verb} tone={block.row.tone} reason={null} />
            </span>
            <span role="gridcell" data-row-cell="item" className="flex min-w-0 items-baseline gap-1.5 font-medium">{block.row.object}</span>
            <span role="gridcell" data-row-cell="where" />
            <span role="gridcell" data-row-cell="status" data-tuple-status className="flex min-w-0 items-baseline gap-2 truncate text-xs text-slate-500 dark:text-slate-400">
              {block.row.consequence ?? ''}
            </span>
            <span role="gridcell" data-row-cell="by" />
            <span role="gridcell" data-row-cell="age" />
            <span role="gridcell" data-row-cell="do" className="relative flex w-5 shrink-0 items-center justify-end">
              {block.menu.kind === 'branches' && (
                <CleanUpMenu menu={block.menu} opens={new Map(block.items.map((i) => [i.rows[0]?.branch ?? '', openOf(i)]))} label={`Actions for ${block.row.object}`} />
              )}
            </span>
          </li>,
        ];
        const itemBody = (item: PlacedItemView, inPlan = false) => item.mainRunBlocked !== null ? [
          anchorOf(item),
          <MainRunBlocked key={`main-run-blocked-${item.mainRunBlocked.run.id}`} reading={item.mainRunBlocked} anchor={item.anchor} />,
        ] : item.unbooked !== null ? [
          anchorOf(item),
          <UnbookedRelease key={`unbooked-${item.unbooked.version}`} unbooked={item.unbooked} anchor={item.anchor} lastFinish={fleet.releaseUnbooked?.lastFinish ?? null} />,
        ] : [
          anchorOf(item),
          ...item.rows.map((r) => withLead(item, <Row key={rowKey(r)} {...rowProps(r)} inPlanGroup={inPlan} by={byItem(item)} pills={pillsItem(item)} menu={looseMenuOf(item)} />, rowKey(r))),
          ...(item.ticket !== null
            ? [(
                <IssueRowView
                  key={`ticket-${item.ticket.number}`}
                  issue={item.ticket}
                  idea={idea ?? { available: false, reason: 'this board has not said whether it can create plans' }}
                  story={story ?? { available: false, reason: 'this board has not said whether it can create stories' }}
                  issueAnswer={fleet.issueAnswer}
                  facts={ticketFacts?.get(String(item.ticket.number))}
                  showKindLabel={false}
                  onOpenPlan={onOpenPlan}
                  planIndex={planIndex}
                />
              )]
            : []),
          ...(item.draft !== null
            ? [withLead(item, <DraftPlanRowView key={`draft-${item.draft.plan}`} draft={item.draft} card={cardForPlanFile?.(item.draft.planFile) ?? null} onOpenPlan={onOpenPlan} planIndex={planIndex} />, `draft-${item.draft.plan}`)]
            : []),
          ...itemTail(item),
        ];
        // What a slice row receives to speak for itself: its sole branch row, or its grouped count and word.
        const sliceSpeaks = (block: PlanBlockView, wg: SliceGroup) => {
          const start = block.mode === 'start';
          const many = wg.rows.length > 1;
          return {
            groupedCount: !start && many ? wg.rows.length : undefined,
            groupedWord: !start ? wg.verdict ?? undefined : undefined,
            soleRow: !start && !many ? wg.rows[0] : undefined,
          };
        };
        // THE LINES A PLAN HEAD SAYS ONCE ARE A DOMAIN PROPERTY: `planHeadLines` decides them over the slices of a
        // You plan block; this hands each slice row what it keeps. `null` where the block has no You head to carry them.
        const blockLines = (block: PlanBlockView) => {
          const head = block.head === null ? null : youCellsOf(block.head);
          if (head === null) return null;
          const shown = block.slices.filter((s) => s.slice !== null);
          const said = planHeadLines(shown.map((s) => {
            const wg = s.slice as SliceGroup;
            const note = sliceNoteOf({ group: wg, ...sliceSpeaks(block, wg) });
            return { note: note === '' ? null : note, consequence: youCellsOf(s.item)?.phrase ?? null };
          }));
          return {
            add: planHeadAdds(said.head, head.phrase),
            kept: new Map(shown.map((s, i) => [s.item.anchor, said.rows[i]])),
          };
        };
        const sliceBody = (block: PlanBlockView, s: SliceBlockView, lines: ReturnType<typeof blockLines> = null) => {
          const wg = s.slice;
          const start = block.mode === 'start';
          const oneSlice = start && soleSliceFor(block.plan, slices) !== null;
          const many = wg !== null && wg.rows.length > 1;
          const own = lines?.kept.get(s.item.anchor);
          const drop = own === undefined || own.consequence !== null ? null : youCellsOf(s.item)?.phrase ?? null;
          const sliceOpen = many ? openSlices.has(sliceKeyOf(block.plan, wg.wave)) : null;
          return [
            anchorOf(s.item),
            wg === null ? null : (
              <li key={`slice-${s.item.anchor}`} className="block">
                {withLead(s.item, <SliceRow
                  note={own === undefined ? undefined : own.note}
                  group={wg}
                  plan={block.plan}
                  waitingDays={planWaitingDays(block)}
                  expanded={sliceOpen}
                  onToggle={many ? () => toggleSlice(block.plan, wg.wave) : undefined}
                  active={wg.rows.some((r) => active.has(rowKey(r)))}
                  marked={wg.rows.some((r) => marked.has(rowKey(r)))}
                  card={start && !oneSlice ? (cardForPlanFile?.(block.planFile) ?? null) : null}
                  dispatch={start && !oneSlice ? dispatch : undefined}
                  reslice={reslice}
                  pulse={pulse}
                  onStarting={onStarting}
                  {...sliceSpeaks(block, wg)}
                  implement={start ? undefined : implement}
                  continueWith={start ? undefined : continueWith}
                  restartWith={start ? undefined : restartWith}
                  onOpenPlan={start ? undefined : onOpenPlan}
                  onRevealBranch={start ? undefined : onRevealBranch}
                  planHeaded={block.headed}
                  menuCard={start ? undefined : (cardForPlanFile?.(block.planFile) ?? null)}
                  menuDispatch={start ? undefined : dispatch}
                  onJump={jump}
                  planIndex={planIndex}
                  by={byItem(s.item)}
                  pills={pillsItem(s.item)}
                />, undefined, drop)}
                {many && sliceOpen && (
                  <ul
                    role="presentation"
                    data-slice-branch-list={wg.wave || '(unnamed)'}
                    className="ml-6 border-l border-slate-200 dark:border-slate-800"
                  >
                    {wg.rows.map((r) => <Row key={rowKey(r)} {...rowProps(r)} inPlanGroup={block.headed} inSliceGroup />)}
                  </ul>
                )}
              </li>
            ),
            ...s.loose.map((r) => <Row key={rowKey(r)} {...rowProps(r)} inPlanGroup={block.headed} by={byItem(s.item)} pills={pillsItem(s.item)} />),
            ...itemTail(s.item),
          ];
        };
        // A PLAN HEAD OVER ITS SLICES — `PlanRow`, then its slice rows nested
        // beneath. `nestItems` decided which items it holds; `planBlockFold`
        // decides whether they are on the page and which override the caret toggles.
        const headLead = (block: PlanBlockView, node: React.ReactNode, add: readonly string[] = []) => (block.head === null ? node : withLead(block.head, node, undefined, null, add));
        const planBody = (block: PlanBlockView) => {
          const fold = planBlockFold(block, openPlans);
          const shown = fold.shown;
          const toggleKey = fold.toggleKey;
          const lines = blockLines(block);
          const group = { plan: block.plan, planFile: block.planFile, rows: block.rows };
          return (
            <li
              role="rowgroup"
              key={block.key}
              data-plan-group={block.plan}
              className="block rounded-sm bg-slate-50/60 outline outline-slate-300 -outline-offset-1 dark:bg-slate-900/30 dark:outline-slate-700"
            >
              {block.head !== null && <span id={block.head.anchor} className="block h-0" />}
              {shown === false && block.slices.map((s) => <span key={s.item.anchor} id={s.item.anchor} className="block h-0" />)}
              {shown === false && block.loose.map((item) => <span key={item.anchor} id={item.anchor} className="block h-0" />)}
              {headLead(block, <PlanRow
                group={group}
                slices={fleet.slices}
                onOpenPlan={onOpenPlan}
                ageMinutes={block.mode === 'progress' ? block.ageMinutes : undefined}
                expanded={shown}
                onToggle={toggleKey === null ? undefined : () => togglePlan(toggleKey)}
                active={block.rows.some((r) => active.has(rowKey(r)))}
                marked={block.rows.some((r) => marked.has(rowKey(r)))}
                card={cardForPlanFile?.(block.planFile) ?? null}
                approve={approve}
                deliver={deliver}
                implement={implement}
                dispatch={dispatch}
                pulse={pulse}
                onApproving={onStarting}
                elsewhere={block.elsewhere}
                soleSlice={soleSliceFor(block.plan, slices)}
                onStarting={onStarting}
                planIndex={planIndex}
              />, lines?.add)}
              {block.head !== null && (
                <ul role="presentation">{itemTail(block.head)}</ul>
              )}
              {shown !== false && (
                <ul
                  role="presentation"
                  data-slice-list={block.plan}
                  className="ml-6 border-l border-slate-200 dark:border-slate-800"
                >
                  {block.slices.flatMap((s) => sliceBody(block, s, lines))}
                  {block.loose.flatMap((item) => itemBody(item, true))}
                </ul>
              )}
            </li>
          );
        };
        // THE TIER LABEL — `tierLabelOf` decided it per item; every row of the block carries its plan's label.
        const blockTier = (block: BlockView) => (
          block.kind === 'item' ? block.item.tier
            : block.kind === 'plan' ? (block.head ?? block.slices[0]?.item ?? block.loose[0])?.tier ?? null
            : null
        );
        const blockBody = (block: BlockView) => {
          const tier = blockTier(block);
          const body = blockRows(block);
          return tier === null ? body : [<TierLabelContext.Provider key={`tier-${block.key}`} value={tier}>{body}</TierLabelContext.Provider>];
        };
        const blockRows = (block: BlockView) => {
          if (block.kind === 'loose-group') return looseGroupBody(block);
          if (block.kind !== 'plan') return itemBody(block.item);
          if (block.headed) return [planBody(block)];
          return [
            <li role="presentation" key={block.key} data-slice-list={block.plan} className="block">
              <ul role="presentation">{block.slices.flatMap((s) => sliceBody(block, s))}</ul>
            </li>,
            ...block.loose.flatMap((item) => itemBody(item)),
          ];
        };
        // ONE ROW PER AGENT: the domain's cells, and the actions the branch row offers where the agent acts on a branch.
        const agentBody = (agent: PlacedAgentView) => [
          <li key={`anchor-${agent.anchor}`} role="presentation" id={agent.anchor} className="h-0" />,
          forms.agents.get(agent.placement.id) !== undefined && (
            <FleetAgentRow
              key={`fleet-${agent.anchor}`}
              id={agent.placement.id}
              cells={forms.agents.get(agent.placement.id)!}
              handlers={linkHandlers}
              role={agent.placement.role}
              facts={fleetRowFacts(agent.entry, agent.row)}
              run={agent.entry === null ? mapping.runsById[agent.placement.id] ?? null : null}
              highlighted={agent.entry !== null && agent.entry.branch !== '' && agent.entry.branch === highlightBranch}
              details={agent.entry === null ? [] : detailLines(agent.row === null ? [] : [agent.row], agent.entry)}
              pills={agent.pills}
              menu={
                <FleetAgentMenu
                  facts={fleetAgentMenuFacts(agent.entry, agent.row, agent.state, {
                    continueWith, restartWith, drop, canOpenPlan: onOpenPlan !== undefined, canReveal: onRevealBranch !== undefined,
                  }, amendReadings)}
                  agent={agent.entry}
                  onActing={onStarting}
                  onOpenPlan={onOpenPlan}
                  onRevealBranch={onRevealBranch}
                />
              }
            />
          ),
          linkLine(`links-${agent.anchor}`, agent.links, '→ acts on:'),
        ];
        const groupFolded = (key: string, count: number, always = false) => isFolded('group', key, count, collapsed, always);
        const fold = (key: string, count: number, heading: React.ReactNode, always = false) => {
          const foldable = !always && isFoldable('group', count);
          const folded = groupFolded(key, count, always);
          return { folded, header: (
            <div className="flex items-center gap-2">
              {foldable && (
                <button
                  type="button"
                  data-group-toggle={key}
                  aria-expanded={!folded}
                  aria-label={`${folded ? 'Expand' : 'Collapse'} ${key}`}
                  onClick={() => toggle(key)}
                  className="-my-1 flex min-w-[24px] items-center justify-center py-1 text-slate-500"
                >
                  <span
                    aria-hidden
                    className={`inline-block w-4 text-center text-base leading-none transition-transform ${folded ? '' : 'rotate-90'}`}
                  >
                    ▸
                  </span>
                </button>
              )}
              {heading}
            </div>
          ) };
        };
        // A plan two sprint blocks list carries its anchor on its first row only.
        const anchoredPlans = new Set<string>();
        return (
          <>
            {/* THE TAB HEADER: one card of five groups that never folds. `delivery-header.css` lays it out. */}
            <DeliveryHeader
              header={deliveryHeaderOf({
                mappingInput, fleet, reader, phaseMap, stories: stories ?? [], cards: cards ?? [],
                releases: releaseCardView.cards, releaseRows: releaseCardView.rows, passkey, origin: typeof location === 'undefined' ? undefined : location.origin,
                slices: fleet.slices, sprints: activeSprints, scope: sprintScope, now: new Date(Date.now()), planIndex,
              })}
              release={<ReleaseGroup view={releaseGroupView} />}
              onJump={(anchor) => jump(anchor)}
            />
            {view.sections.map((section) => {
              // A collapsed heading shows the pace of the rows it hides.
              const release = section.key === RELEASE_DELIVERY;
              const sectionCount = release ? view.releasePlanCount : section.count;
              const folded = isFolded('section', section.key, sectionCount, collapsed);
              const empty = empties[section.key];
              const content = !folded && empty === null;
              const sectionPace = headingPace(groupPace(release ? view.releaseRows : section.rows, active), folded);
              const heading = (
                <h2 data-delivery-section={section.key} className="delivery-title flex min-w-0 flex-1 items-baseline gap-1">
                  <svg aria-hidden="true" data-section-icon={section.icon} viewBox="0 0 16 16" width="16" height="16" fill="currentColor" className="inline-block shrink-0 self-center">
                    <path d={sectionGlyph(section)} />
                  </svg>{' '}
                  {section.label}
                  {section.key === 'you' && (
                    <span {...headerControl} data-you-header className="delivery-counts ml-2">
                      {youHead.counts.map((c, i) => (
                        <span key={c.key} data-you-count={c.key}>
                          {i > 0 && <span aria-hidden="true">· </span>}
                          {c.anchor === null ? (
                            <CountWords count={c.count} words={c.words} hue={countHue(section.key, c.key)} />
                          ) : (
                            <button type="button" data-you-count-link={c.key} onClick={() => jump(c.anchor!)} className="hover:underline">
                              <CountWords count={c.count} words={c.words} hue={countHue(section.key, c.key)} />
                            </button>
                          )}
                        </span>
                      ))}
                      <span data-phase-strip className="flex flex-wrap items-baseline gap-x-1">
                        {youHead.strip.map((e, i) => (
                          <span key={e.role} data-phase-strip-entry={e.role}>
                            {i > 0 && <span aria-hidden="true">─▶ </span>}
                            {e.anchor === null ? (
                              <>{e.text}</>
                            ) : (
                              <button type="button" data-phase-strip-link={e.role} onClick={() => jump(e.anchor!)} className="delivery-text-link">
                                {e.text}
                              </button>
                            )}
                          </span>
                        ))}
                      </span>
                      {section.oldest !== null && <span data-summary-oldest>{section.oldest}</span>}
                    </span>
                  )}
                  {section.key !== 'you' && section.summary.length > 0 && (
                    <span {...headerControl} data-section-summary className="delivery-counts ml-2">
                      {section.summary.map((c) => (
                        <span key={c.key} data-summary-count={c.key}>
                          {c.anchor === null ? (
                            <CountWords count={c.count} words={c.words} hue={countHue(section.key, c.key)} />
                          ) : (
                            <button type="button" data-summary-link={c.key} onClick={() => jump(c.anchor!)} className="hover:underline">
                              <CountWords count={c.count} words={c.words} hue={countHue(section.key, c.key)} />
                            </button>
                          )}
                        </span>
                      ))}
                      {section.oldest !== null && <span data-summary-oldest>{section.oldest}</span>}
                      {section.key === 'fleet' && (
                        <span data-fleet-tokens-today title={fleet?.tokensToday?.title ?? ''}>
                          · {fleet?.tokensToday?.text ?? '—'}
                        </span>
                      )}
                    </span>
                  )}
                  {release && <ReleaseHeaderCounts head={view.releaseHeader} onJump={(anchor) => jump(anchor)} />}
                  {sectionPace && <ActivitySpinner pace={sectionPace} />}
                </h2>
              );
              // Folded, the header keeps its counts and adds the section's summary; a loud supervisor alert stays.
              const summary = !folded ? null
                : section.key === 'fleet' && fleet.supervisor?.prominence === 'alert' ? <FleetAlert supervisor={fleet.supervisor} />
                : <SectionSummary summary={summaries[section.key]} onJump={(anchor) => jump(anchor)} />;
              return (
                <section key={section.key} data-section={section.key} className="delivery-card space-y-2">
                  <SectionHead section={section.key} label={section.label} folded={folded} onToggle={() => toggle(section.key)} summary={summary}>
                    {heading}
                  </SectionHead>
                  {section.key === 'fleet' && !folded && fleetSwitchRow(fleet?.supervisor ?? null).shows && (
                    <div id={FLEET_CONTROLS_ANCHOR} data-fleet-control-column data-fleet-switch-row className="flex flex-wrap items-center gap-3 px-3 text-[13px] font-normal">
                      <AutoDispatchSwitch value={fleetControlsOf(fleet).autoDispatch} />
                      <AutoSwitch name="autoReview" value={switches.autoReview} />
                      <AutoSwitch name="autoVerify" value={switches.autoVerify} />
                      <AutoSwitch name="autoDesign" value={switches.autoDesign} />
                      <AutoSwitch name="autoAdmit" value={fleetControlsOf(fleet).autoAdmit ?? false} />
                      <ParallelAgentsStepper value={fleetControlsOf(fleet).parallelAgents} />
                    </div>
                  )}
                  {!folded && empty !== null && (
                    <SectionEmptyFrame
                      section={section.key}
                      empty={empty}
                      onMine={toggleMineOnly}
                      onScopeOff={onScopeOff(section.key)}
                      {...(section.key === 'machine' ? { attrs: { 'data-machine-line': machine.dot, 'data-machine-dot': machine.dot } } : {})}
                    />
                  )}
                  {release && content && view.releaseBlocks.map((block) => (
                    <div key={block.sprint || block.release || 'all'} data-release-block={block.release} {...(block.sprint === '' ? {} : { 'data-sprint-block': block.sprint })} className="space-y-1">
                      {view.releaseBlocks.length > 1 && <ReleaseLine block={block} />}
                      <ReleasePersonCards cards={block.cards} />
                      <div data-plan-table>
                        <PlanTableHead />
                        <ul role="list" aria-label={`${section.label} — plans`} data-delivered className="delivery-grid">
                          {block.plans.map((plan, i) => {
                            const open = openReleasePlans.has(plan.plan);
                            const card = plan.planFile === '' ? null : cardForPlanFile?.(plan.planFile) ?? null;
                            const anchored = !anchoredPlans.has(plan.plan);
                            anchoredPlans.add(plan.plan);
                            return (
                              <li key={plan.plan} data-plan-row={plan.plan} data-tier-row={plan.tier === null ? undefined : ''} {...(anchored ? { id: releasePlanAnchor(plan.plan) } : {})} className={`delivery-row px-3 ${i > 0 ? 'delivery-row-ruled' : ''}`}>
                                <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 sm:grid ${PLAN_TRACKS}`}>
                                  <PlanName plan={plan} open={open} onToggle={() => toggleReleasePlan(plan.plan)} onOpenPlan={onOpenPlan} />
                                  {/* Below `sm` one line, phase to menu, whose text parts truncate; from `sm` its four cells are the grid's. */}
                                  <span data-plan-row-line className="flex w-full min-w-0 items-center gap-x-3 sm:contents">
                                  <span data-plan-phase className="shrink-0"><PhaseChip plan={plan} /></span>
                                  <PlanStrip plan={plan} />
                                  <span className="delivery-text-muted min-w-0">
                                    {plan.owner !== '' && <PlanOwner owner={plan.owner} />}
                                  </span>
                                  <span data-row-cell="do" className="ml-auto shrink-0 sm:ml-0 sm:justify-self-end">
                                    <PlanActions
                                      plan={plan.plan}
                                      card={card}
                                      approve={approve}
                                      deliver={deliver}
                                      implement={implement}
                                      dispatch={dispatch}
                                      pulse={pulse}
                                      onApproving={onStarting}
                                      onStarting={onStarting}
                                    />
                                  </span>
                                  </span>
                                </div>
                                {open && (
                                  <ul data-plan-lines className="mt-1 space-y-0.5">
                                    {plan.lines.map((line) => (
                                      <li key={line.slice} data-plan-line={line.heading} title={line.text} className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 sm:grid sm:items-center ${LINE_TRACKS}`}>
                                        <span data-plan-line-slice className="flex min-w-0 items-baseline gap-x-2 pl-6">
                                          <span className="delivery-release-heading">{line.heading.replace('-', ' ')}</span>
                                          <LineSlice
                                            line={line}
                                            onJump={line.link && plan.anchors[line.slice] !== undefined ? () => jump(plan.anchors[line.slice]!) : undefined}
                                          />
                                        </span>
                                        <LineLinks line={line} prUrl={line.pr === undefined ? null : cardPrOf(line.pr)?.url ?? null} branchUrlBase={fleet.branchUrlBase ?? ''} />
                                        <LineState line={line} />
                                        <span className="delivery-text-muted min-w-0">
                                          {line.merged !== undefined && <span data-plan-line-merged>{line.merged}</span>}
                                          {line.readingAge !== undefined && <span data-reading-age className="block" title="The host could not refresh this reading; the board shows the stored answer.">{readingAgeLabel(line.readingAge)}</span>}
                                        </span>
                                        <span data-row-cell="do" className="ml-auto sm:ml-0 sm:justify-self-end">
                                          <SliceLineActions
                                            slice={line.slice}
                                            facts={{
                                              state: line.state,
                                              start: line.start,
                                              waitsFor: line.waitsFor ?? '',
                                              branch: line.branch ?? null,
                                              card,
                                              ...(dispatch === undefined ? {} : { dispatch }),
                                            }}
                                            pulse={pulse}
                                            onStarting={onStarting}
                                          />
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    </div>
                  ))}
                  {section.key === 'fleet' && content && (
                    <div className="flex flex-wrap items-center gap-2 px-3">
                      <WorkingCounts
                        notWorking={agentsNotWorking}
                        hiddenByFilter={workersHiddenByFilter}
                        registry={fleet?.registry}
                      />
                      <FleetAlert supervisor={fleet?.supervisor} />
                    </div>
                  )}
                  {section.key === 'machine' && content && (
                    <MachineSection machine={machine} />
                  )}
                  {content && section.groups.map((group) => {
                    const fleetOpen = section.key === 'fleet' && (group.key === 'working' || group.key === 'blocked');
                    const groupMark = headingPace(groupPace(group.rows, active), groupFolded(group.key, group.count, fleetOpen));
                    const held = headerOf(
                      group.label, section.key, group.key,
                      placement.items.filter((p) => p.section === section.key && p.group === group.key),
                      switches,
                    );
                    const g = fold(group.key, group.count, (
                      <h3 data-delivery-group={group.key} className={`flex flex-wrap items-baseline gap-1 ${GROUP_HEADING_CLASS[section.key]}`}>
                        {section.key === 'you' && (
                          <span
                            data-group-marker={YOU_GROUP_MARKERS[group.key as YouGroup].marker}
                            className={`inline-flex items-center gap-1 text-xs font-normal ${YOU_MARKER_CLASS[YOU_GROUP_MARKERS[group.key as YouGroup].marker]}`}
                          >
                            <span aria-hidden className="inline-block h-2 w-2 rounded-full bg-current" />
                            {YOU_GROUP_MARKERS[group.key as YouGroup].words}
                          </span>
                        )}
                        {group.heading}
                        <span className="ml-1 font-normal normal-case tracking-normal">
                          {group.count > 0 ? `(${group.tally})` : section.key === 'work-items' ? null : <><span data-group-none>— none</span> ({group.hint})</>}
                        </span>
                        {held.held.map((h) => (
                          <span key={h.switch} data-group-held={h.switch} className="font-normal normal-case tracking-normal">
                            · {h.name} off ·{' '}
                            <button type="button" onClick={() => jump(FLEET_CONTROLS_ANCHOR)} className="delivery-text-link">
                              {h.action} ›
                            </button>
                          </span>
                        ))}
                        {groupMark && <ActivitySpinner pace={groupMark} />}
                      </h3>
                    ), fleetOpen);
                    return (
                      <div key={group.key} id={groupAnchor(group.key)} data-group={group.key} className="space-y-1">
                        {g.header}
                        {!g.folded && group.count > 0 && section.key !== 'work-items' && (
                          <ul
                            role="grid"
                            aria-label={`${group.label} — agent branches`}
                            className="delivery-grid"
                          >
                            <HeaderRow youColumns={section.key === 'you'} />
                            {group.blocks.flatMap(blockBody)}
                            {group.agents.length > 0 && <FleetAgentHeader blocked={group.key === 'blocked'} />}
                            {group.agents.flatMap(agentBody)}
                          </ul>
                        )}
                        {/* ONE GRID FOR EVERY WORK ITEMS GROUP: the same columns, and an empty group's "— none" row inside it. */}
                        {!g.folded && section.key === 'work-items' && (
                          <WorkGridContext.Provider value>
                            <ul
                              role="grid"
                              aria-label={`${group.label} — agent branches`}
                              data-work-grid={group.key}
                              className="delivery-grid"
                            >
                              {group.count > 0 ? (
                                <>
                                  <HeaderRow workColumns />
                                  {group.blocks.flatMap(blockBody)}
                                </>
                              ) : (
                                <li role="row" data-group-none-row className="px-3 delivery-row text-xs delivery-text-muted">
                                  <span role="gridcell"><span data-group-none>— none</span> ({group.hint})</span>
                                </li>
                              )}
                            </ul>
                          </WorkGridContext.Provider>
                        )}
                      </div>
                    );
                  })}
                  {section.key === 'you' && !folded && youFoot !== null && !(youFoot.kind === 'unread' && empty !== null) && (
                    youFoot.kind === 'triage' ? (
                      <div data-you-footer="triage" className="text-xs delivery-text-muted">
                        <button type="button" data-you-triage onClick={() => jump(youFoot.anchor)} className="delivery-text-link">
                          ◎ {youFoot.text} · triage
                        </button>
                      </div>
                    ) : (
                      <div data-you-footer="unread" className="text-xs text-amber-700 dark:text-amber-400">
                        <span aria-hidden="true">{EMPTY_MARK.unread}</span> <span data-you-footer-sentence>{youFoot.sentence}</span>
                        {youFoot.note !== null && <span data-you-footer-note> · {youFoot.note}</span>}
                      </div>
                    )
                  )}
                </section>
              );
            })}
            {view.notPlaced.length > 0 && (
              <section id={UNPLACED_ANCHOR} data-unplaced data-section="not-placed" className="delivery-card space-y-2">
                <SectionHead
                  section="not-placed"
                  label="Not placed"
                  folded={unplacedFolded}
                  onToggle={() => toggle('not-placed')}
                  summary={unplacedFolded ? <SectionSummary summary={summaries['not-placed']} onJump={(anchor) => jump(anchor)} /> : null}
                >
                  <h2 data-unplaced-title className="delivery-title flex min-w-0 flex-1 items-baseline gap-1">
                    Not placed — agent branches
                    <span className="delivery-counts ml-2">{view.notPlaced.length}</span>
                    {unplacedPace && <ActivitySpinner pace={unplacedPace} />}
                  </h2>
                </SectionHead>
                {!unplacedFolded && (
                  <>
                    <p className="delivery-text-warn px-3 text-xs">
                      Shown here, in no section: the reading the rule needs is missing, or the agent has stopped and holds no item.
                    </p>
                    <ul className="delivery-text-muted mt-1 px-3 text-xs">
                      {unplacedDetails(view.notPlaced).map((d, i) => (
                        <li key={d.id} data-unplaced-row data-unplaced-reason={view.notPlaced[i]?.reason}>{d.text}</li>
                      ))}
                    </ul>
                    {view.notPlaced.some((u) => u.rows.length > 0) && (
                      <ul
                        role="grid"
                        aria-label="Not placed — agent branches"
                        className="delivery-grid mt-1"
                      >
                        <HeaderRow />
                        {view.notPlaced.flatMap((u) => u.rows.map((r) => <Row key={rowKey(r)} {...rowProps(r)} />))}
                      </ul>
                    )}
                  </>
                )}
              </section>
            )}
            {/* THE TICKETS SECTION. The domain placed each ticket (`placement.tickets`);
                this renders them, after the five sections. Its anchor is `#tickets`. */}
            <TicketsSectionView
              issueAnswer={fleet.issueAnswer}
              trackerAbsence={fleet.issueAbsenceKind ?? null}
              assigned={ticketSplit.assigned}
              others={ticketSplit.others}
              unassigned={ticketInput.unassigned}
              hidden={ticketInput.hidden}
              showAll={showEveryTicket}
              onToggleShowAll={() => setShowEveryTicket((on) => !on)}
              hiddenSentence={waitingBlock.hidden}
              notice={waitingBlock.notice}
              absence={fleet.issueAnswer === 'failed' ? issueNote(fleet) ?? fleet.issueError ?? '' : fleet.issueAnswer === 'unsupported' ? fleet.issueAbsence ?? '' : ''}
              filters={{ scope: emptyScope, mine: mapping.input.mine, mineHidden: hiddenCounts.tickets, onMine: toggleMineOnly, onScopeOff: onScopeOff('tickets') }}
              idea={idea ?? { available: false, reason: 'this board has not said whether it can create plans' }}
              story={story ?? { available: false, reason: 'this board has not said whether it can create stories' }}
              facts={ticketFacts}
              folded={collapsed.has('tickets')}
              summary={<SectionSummary summary={summaries.tickets} onJump={(anchor) => jump(anchor)} />}
              onToggleFold={() => toggle('tickets')}
              foldOpen={ticketsFoldOpen}
              onToggleFoldOpen={() => setTicketsFoldOpen((open) => !open)}
              groups={
                <ScopeTicketGroups
                  scope={scopeTicketView}
                  folded={(key) => collapsed.has(key)}
                  onToggle={toggle}
                  planFileOf={planFileOf}
                  prUrlOf={(pr) => (cards ?? []).flatMap((c) => c.prs).find((p) => p.number === pr)?.url ?? ''}
                  unreadNote={issueNote(fleet) ?? fleet.issueError ?? null}
                  idea={idea ?? { available: false, reason: 'this board has not said whether it can create plans' }}
                  story={story ?? { available: false, reason: 'this board has not said whether it can create stories' }}
                  issueAnswer={fleet.issueAnswer ?? null}
                  facts={ticketFacts}
                />
              }
            />
            {/* THE FLEET'S HALTED LINES. A design or verify run is a Fleet row with its role chip. */}
            {(haltedLine || specHaltedLine) && (
              <section data-outside-rule className="space-y-1">
                {[haltedLine, specHaltedLine].filter((l): l is string => Boolean(l)).map((line) => (
                  <p key={line} data-fleet-halted className="px-3 text-xs text-amber-700 dark:text-amber-500">{line}</p>
                ))}
              </section>
            )}
          </>
        );
      })()}
      </div>

      {/* The ages are the honesty: a stale source says so rather than looking
          live. They are reported separately because they fail separately —
          "git 3s ago, PR data 4 min ago" is a different situation from both
          being fresh, and the reader is the one who has to know which.

          Each age now carries a countdown beside it, because the two readings
          answer different questions and the pair is the point: how old is this,
          and when does it change. */}
      {(() => {
        // Counted from the ROWS, not from `summary`: the pulse lists branches plans name and open PRs no plan claims.
        const fact = footerFact({
          boardAgeSeconds: fleet.readRefAge === null ? null : fleet.readRefAge + tick,
          pollSeconds,
          scanIntervalMs: fleet.scanIntervalMs ?? null,
          boardNextSeconds: gitNext,
          prAgeSeconds: fleet.prAgeSeconds === null ? null : fleet.prAgeSeconds + tick,
          prIntervalMs: fleet.prIntervalMs,
          prNextSeconds: prNext,
          prError: Boolean(fleet.prError),
          frozen: stale,
          complete: fleet.complete,
          branches: fleet.rows.length,
          plans: new Set(fleet.rows.map((r) => r.plan).filter(Boolean)).size,
          notPlaced: unplacedForFooter,
        });
        const np = fact.notPlaced;
        const dotClass: Record<string, string> = {
          fresh: 'delivery-hue-green', aging: 'delivery-hue-amber', stale: 'delivery-hue-rose', unknown: 'delivery-hue-slate',
        };
        return (
          <>
            <p data-footer-line className="delivery-text-muted px-3 text-xs">
              {fact.freshness.map((e) => (
                <span key={e.key} data-freshness={e.key} data-freshness-state={e.state}>
                  <span role="img" aria-label={e.word} className={`delivery-dot-glyph ${dotClass[e.state]}`}>●</span>{' '}
                  <span aria-hidden="true">{e.word}</span> · {e.text}
                  {e.next !== null && ` · ${e.next}`} ·{' '}
                </span>
              ))}
              {fact.counts}
              {np !== null && (
                <>
                  {' '}· {np.text} ·{' '}
                  <button
                    type="button"
                    data-unplaced-toggle
                    aria-expanded={!collapsed.has('not-placed')}
                    aria-controls={UNPLACED_ANCHOR}
                    onClick={() => (collapsed.has('not-placed') ? jump(UNPLACED_ANCHOR) : toggle('not-placed'))}
                    className="underline decoration-dotted underline-offset-2 hover:text-(--card-body)"
                  >
                    details
                  </button>
                </>
              )}
            </p>
          </>
        );
      })()}
      {/* This IS the view-status line, and it stays here: it answers *how fresh
          is what I see?* and it is always true, so it belongs at the foot where
          the eye lands after the rows rather than in the StatusPanel, whose
          contract is to VANISH when there is nothing to say. The PR-failure note
          that once trailed it moved UP into that panel — a reader was meeting
          the incomplete rows before the sentence saying they were incomplete,
          and `prStatusEntry` still chooses its wording (a spent rate limit
          says so, an outage with data on screen reads *stale* and names the
          unreachable host). */}
    </div>
  );
}
