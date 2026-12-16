import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Board, Card, Fleet, SprintCard, StoryCard, TicketLaneGroups } from '../contract/schema.ts';
import type { CardFacts } from '@plot-pm/domain/entities/card-facts';
import { AgentList } from './components/AgentList.tsx';
import { BoardView } from './components/Board.tsx';
import { Swimlanes } from './components/Swimlanes.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { readRegistration } from './lib/passkey-client.ts';
import { ReleaseSection } from './components/ReleaseSection.tsx';
import { PlanModal } from './components/PlanModal.tsx';
import { SprintModal } from './components/SprintModal.tsx';
import { BUILT_IN_BOARD_TABS, boardTabOf, boardTabPending, boardTabWaits, type BoardTab, type BuiltInBoardTab } from '@plot-pm/domain/rules/board-tab';
import type { BoardExtensionListing } from '../contract/extension.ts';
import { ExtensionTab } from './components/ExtensionTab.tsx';
import { passkeySettings, type PasskeyRegistration } from '@plot-pm/domain/rules/passkey-settings';
import { planLinkClick } from '@plot-pm/domain/rules/plan-link-click';
import { revealsReleased } from '@plot-pm/domain/rules/workflow-phases';
import type { DiscoveryShow, MineMode } from '@plot-pm/domain';
import { mineDisabledReason, mineMode, mineStrictControl, comparableLogin, planIndexOf, planRoute } from '@plot-pm/domain';
import { MineStrictToggle } from './components/MineStrictToggle.tsx';
import { sanitizeSelection } from '@plot-pm/domain/rules/sprint-selection';
import { finishLoad, IDLE_LOAD_GATE, requestLoad, type BoardLoadGate, type LoadCause } from '@plot-pm/domain/rules/board-load-gate';
import { StoriesTab } from './components/StoriesTab.tsx';
import { StoryModal } from './components/StoryModal.tsx';
import { boardLinksOf } from './lib/plan.ts';
import { TicketHrefContext, type TicketHref } from './components/PlanTicketKeys.tsx';
import { AmendReadingsContext, type AmendReadings } from './components/AmendControls.tsx';
import { UnreachableOverlay } from './components/UnreachableOverlay.tsx';
import { MultiSelect } from './components/ui/MultiSelect.tsx';
import { listenForEvents, pollWhileShown } from './lib/event-listener.ts';
import { synthesizedSprintMembers } from './lib/sprint.ts';
import {
  boardForReader,
  readMineOnly,
  readMineStrict,
  readerFrom,
  writeMineOnly,
  writeMineStrict,
} from './lib/agent-rows/mine-filter.ts';
import { planFileForSlug } from './lib/agent-rows/plan-level-row.tsx';
import { archivedOn, boardPath, withArchived } from './lib/archived-toggle.ts';
import { showOf, withShow } from './lib/show-toggle.ts';
import {
  NO_SPRINT,
  NO_STORY,
  readList,
  sprintFilterOptions,
  sprintMembershipLookup,
  withCounts,
  withSprintCounts,
  writeList,
} from './lib/filters.ts';
import { boardUrl } from './lib/board-path.ts';
import { answerSourceOf, LIVE, OFFLINE_REASON, offlineCopyOf, offlineLine, writeBlockOf, WriteBlock, type AnswerSource } from './lib/offline-copy.ts';

// Artifacts move in days, agents in minutes — different time axes, and the
// reason these are two tabs rather than one view. The split is also what lets
// them poll at different rates: the quiet board does not pay the price of the
// live one. The fleet poll is cheap because /api/fleet reads a cache the server
// refreshes on its own timer; it never runs a scan per request.
const POLL_MS = 30_000;
const FLEET_POLL_MS = 4_000;

/**
 * How many consecutive failed polls mean *the server is gone* rather than *a
 * poll went missing*.
 *
 * COUNTED IN POLLS, NOT SECONDS, and that is the whole reason this is one
 * constant rather than two. The two tabs run at very different rates — 30 s
 * for the board against 4 s for the fleet, a factor of 7.5 — so a single
 * seconds-threshold says two different things: thirty seconds is seven and a
 * half missed polls on the Delivery tab and a single one on the Board tab. The
 * same number would dim on the first hiccup in one place and only after a real
 * outage in the other. Counting failures keeps the STATEMENT identical on both
 * — the server has not answered eight times running — and it survives someone
 * changing a poll interval later, which a pair of hand-tuned second-counts
 * would not.
 *
 * MEASURED, not guessed. `pnpm board` runs under `node --watch`, so an
 * ordinary edit to a board source file restarts the server and the tab loses
 * contact several times an hour; dimming for that would be a strobe, and it
 * would teach the reader to ignore the dimming. Five real restarts were timed
 * on this machine, touching the watched artifact and polling /api/board every
 * 50 ms: the server was unanswerable for 3.1 s, 4.5 s, 5.1 s, 5.8 s and 9.1 s
 * — median 5.1 s. A COLD boot, which is what a save touching the git-scan
 * surface costs, took 21.2 s.
 *
 * At the fleet's 4 s poll those windows cost at most 3 consecutive failures,
 * and a cold boot 6. Eight clears the worst of them with room left over, so
 * the case that happens several times an hour never triggers the case that
 * means something.
 *
 * On the board's 30 s poll eight failures is about four minutes of silence
 * before the page dims — deliberately long, and the price the plan chose to
 * pay when it settled on polls over seconds. Four minutes of a banner is not
 * four minutes of a lie: the banner, the frozen footer and the stopped clocks
 * are already saying the numbers are old from the first failure. Only the
 * *posture* waits.
 *
 * A follow-up request that `load()` runs for a demand counts as one more attempt.
 */
export const DIM_AFTER_FAILURES = 8;

/**
 * How fast the board re-reads git while a Start work click is outstanding.
 *
 * The plan's bound is "about three pulses (~12 s)", which is the FLEET's rate —
 * the board's own 30 s poll would make the same three pulses a minute and a
 * half of staring. Rather than raise the resting rate (30 s is right for a view
 * of artifacts that move in days), a pending start temporarily borrows the live
 * rate and gives it back the moment nothing is starting. The board still learns
 * the outcome the same way: by re-reading git.
 */
const STARTING_POLL_MS = FLEET_POLL_MS;

/**
 * How long a poll waits before it counts as a failure.
 *
 * A poll MUST be bounded, and the reason is sharper here than for the doc
 * viewers. Everything below — `boardFailures`, `fleetUnreachable`, the overlay
 * that tells the reader to restart `pnpm board` — increments inside a `catch`.
 * A fetch killed mid-response by a `node --watch` restart never rejects, so it
 * increments NOTHING: the apparatus built to announce a dead server is silenced
 * by exactly the event it exists to announce. The bound is what lets a missed
 * poll be counted as missed.
 *
 * Tied to the FLEET cadence rather than the doc viewers' 10 s, because a poll's
 * deadline is a different quantity from a reader's patience: a request still
 * outstanding when its own successor fires is overtaken, and two in flight for
 * the same endpoint can land out of order and show older data than the screen
 * already has. 3.5 s leaves the 4 s poll a margin and keeps at most one board
 * request live at a time.
 *
 * It does NOT shorten the dimming: `DIM_AFTER_FAILURES` is counted in polls,
 * and a restart that was already costing 3 consecutive failures still costs 3.
 * What changes is that they are now counted at all.
 *
 * **This is the FLEET's bound only.** `/api/fleet` reads a cache the server
 * refreshes on its own timer and never runs a scan inline — measured at 0.76 s
 * under the same load that made `/api/board` take 4.4-4.9 s (2026-10-19, issue
 * #2083) — so 3.5 s against a 4 s poll is still the right margin for it.
 */
const POLL_TIMEOUT_MS = 3_500;
/**
 * How long a remembered plan click waits for the board before falling back to
 * `/plan/<file>` on its own.
 *
 * Covers the case `DIM_AFTER_FAILURES` does not: a click remembered while
 * `board` is `null` resolves only when `board` lands, and the aborted-poll path
 * (#2083) can keep it `null` forever — the dimming threshold is about the
 * overlay, four minutes long, and would leave a click silent for that same four
 * minutes. One poll cycle (`POLL_MS`) is enough time for a board that is merely
 * slow; past it the click falls back to navigation rather than waiting on an
 * answer that may never come.
 */
const PENDING_PLAN_TIMEOUT_MS = 30_000;

/**
 * How long the BOARD poll waits before it counts as a failure.
 *
 * `/api/board` walks every plan in the estate and spawns `plot-plan-meta.sh`
 * once per build — no per-request caching, so a slow answer is the real cost
 * of that walk, not a bug in the timeout. Measured 2026-10-19 on a loaded
 * development machine (issue #2083): the same batched spawn that finishes in
 * ~360 ms in isolation took 2.9-4.4 s inside the running server, from ambient
 * CPU contention rather than any per-request inefficiency — the handler
 * already does one batched read, not one per plan. `boardState` now
 * coalesces concurrent builds (`fleet-state.ts`) so simultaneous pollers no
 * longer multiply that contention, but it cannot remove ambient load, so the
 * bound still needs real margin.
 *
 * 12 s is about 2.5x the worst `node --watch` restart measured for
 * `POLL_TIMEOUT_MS` above (9.1 s) — a restart still counts as a failure well
 * before the next 30 s poll.
 *
 * This bound alone does NOT keep at most one board request live: the 4 s
 * starting-poll (`STARTING_POLL_MS`) and a channel-triggered refetch
 * (`listenForEvents`) can both fire well inside 12 s. What keeps the overlap
 * from happening is `boardLoadGate` below: while a request is outstanding,
 * `load()` drops a poll, and records a demand that then runs once after the
 * request ends, so a second request never races the first.
 */
const BOARD_POLL_TIMEOUT_MS = 12_000;

/** A closed read walks up to 10 pages of the tracker, so it gets a longer bound than a poll. */
const CLOSED_TIMEOUT_MS = 60_000;

/**
 * The three tabs, in display order: strategy → artifacts → execution.
 *
 * - Discovery: the strategic layer above plans — themes that span multiple plans
 * - Planning: the artifacts
 * - Delivery: execution state
 *
 * The legacy values `stories`, `plans`, `board` and `agents` redirect to the new ones.
 */
type Tab = BoardTab;

/** The labels of the built-in tabs. */
const BUILT_IN_TAB_LABELS: Readonly<Record<BuiltInBoardTab, string>> = { discovery: 'Discovery', planning: 'Planning' };

/** Replaces the URL's `?tab=` value without a history entry. */
const writeTabRedirect = (redirect: Tab): void => {
  const url = new URL(location.href);
  url.searchParams.set('tab', redirect);
  history.replaceState(null, '', url);
};

/**
 * Parse the tab from the URL. The decision is the domain's (`boardTabOf`); a
 * legacy value is replaced in the URL silently so existing bookmarks work. A
 * value whose answer depends on the installed extensions (`boardTabWaits`)
 * stays as it is until `/api/extensions` answers.
 */
const parseTab = (): Tab => {
  const param = new URLSearchParams(location.search).get('tab');
  if (param !== null && boardTabWaits(param)) return param;
  const { tab, redirect } = boardTabOf(param, []);
  if (redirect !== null) writeTabRedirect(redirect);
  return tab;
};

/**
 * The installed board extensions as `/api/extensions` lists them, or `null`
 * where the read fails or the answer holds no list: a failed read is unknown,
 * not empty.
 */
const readExtensions = async (): Promise<BoardExtensionListing[] | null> => {
  try {
    // Bounded like the board and fleet polls: a read that never settles would
    // hold the one-at-a-time guard and stop every later retry.
    const res = await fetch(boardUrl('/api/extensions'), { signal: AbortSignal.timeout(POLL_TIMEOUT_MS) });
    if (!res.ok) return null;
    const body = (await res.json()) as { extensions?: unknown };
    return Array.isArray(body.extensions) ? (body.extensions as BoardExtensionListing[]) : null;
  } catch {
    return null;
  }
};

/** The board's ticket card facts by ticket id, for the rows that offer *Create plan*. */
const ticketFactsOf = (tickets: TicketLaneGroups | null | undefined): Map<string, CardFacts> => {
  const byId = new Map<string, CardFacts>();
  for (const lane of [tickets?.open, tickets?.['in-progress'], tickets?.done]) {
    for (const row of lane ?? []) if (row.facts) byId.set(row.id, row.facts);
  }
  return byId;
};

export function App() {
  const [board, setBoard] = useState<Board | null>(null);
  // A stable identity, not a fresh object per render: `StoriesTab`'s own
  // `useMemo` keys on this prop, and a new object every render would defeat it.
  const reader = useMemo(() => readerFrom(board?.server), [board?.server]);
  const [fleet, setFleet] = useState<Fleet | null>(null);
  const [tab, setTab] = useState<Tab>(parseTab);
  // The installed board extensions; `null` until `/api/extensions` answers.
  const [extensions, setExtensions] = useState<BoardExtensionListing[] | null>(null);
  // A tab that waited for the extension list resolves once the list is known.
  useEffect(() => {
    if (extensions === null || !boardTabWaits(tab)) return;
    const answer = boardTabOf(
      tab,
      extensions.map((extension) => extension.id),
    );
    if (answer.redirect !== null) writeTabRedirect(answer.redirect);
    if (answer.tab !== tab) setTab(answer.tab);
  }, [extensions, tab]);
  // Swimlanes are a LAYOUT of the same board, not a third tab: the question is
  // still "where does this work stand", only grouped by story as well as phase.
  // Off by default — with one story, rows cost width and add nothing.
  const [lanes, setLanes] = useState(
    () => new URLSearchParams(location.search).get('lanes') === '1',
  );
  // The Released column is hidden on Planning unless `?released=1`. Not `archived`:
  // Discovery's own toggle uses that name, and the query string survives a tab switch.
  const [showReleased, setShowReleased] = useState(
    () => new URLSearchParams(location.search).get('released') === '1',
  );
  // Settings is a route of its own, not a fourth tab: `?settings=1` leaves
  // `?tab=` alone, so closing it returns the reader to the tab they left.
  const [settingsOpen, setSettingsOpen] = useState(
    () => new URLSearchParams(location.search).get('settings') === '1',
  );
  const writeSettings = useCallback((next: boolean) => {
    setSettingsOpen(next);
    const url = new URL(location.href);
    if (next) url.searchParams.set('settings', '1');
    else url.searchParams.delete('settings');
    history.replaceState(null, '', url);
  }, []);
  // `null` is "not read yet or unreachable", which the gear never marks.
  const [passkey, setPasskey] = useState<PasskeyRegistration | null>(null);
  useEffect(() => {
    void readRegistration().then(setPasskey);
  }, []);
  const gearMarked = passkeySettings(passkey, location.origin).marker;
  const writeShowReleased = useCallback((next: boolean) => {
    setShowReleased(next);
    const url = new URL(location.href);
    if (next) url.searchParams.set('released', '1');
    else url.searchParams.delete('released');
    history.replaceState(null, '', url);
  }, []);
  // The reader's own toggle is the next interaction, so the arrival highlight
  // goes with it — the same rule as the sprint and story filters. It also stops
  // the arrival effect below from turning the box back on.
  const onShowReleased = (next: boolean) => {
    writeShowReleased(next);
    setHighlight('');
    writeList('plan', []);
  };
  // Discovery's own toggle — adds the Archived story lane and the rest of
  // Done. Never `?released=1`: that one is Planning's, and the query string
  // survives a tab switch, so sharing a name would turn both toggles on
  // together.
  const [showArchived, setShowArchived] = useState(() => archivedOn(location.search));
  const writeShowArchived = useCallback((next: boolean) => {
    setShowArchived(next);
    history.replaceState(null, '', withArchived(location.href, next));
  }, []);
  // Discovery's group control — `?show=tickets|stories`, `both` writes none.
  // Its own parameter: it never rides the board fetch, which has no `show`.
  const [show, setShow] = useState<DiscoveryShow>(() => showOf(location.search));
  const onShow = useCallback((next: DiscoveryShow) => {
    setShow(next);
    history.replaceState(null, '', withShow(location.href, next));
  }, []);
  // The closed read's absence sentence, where `GET /api/issues/closed` answered
  // that no closed ticket can be listed. Null before the first read and while
  // the toggle is off.
  const [closedAbsence, setClosedAbsence] = useState<string | null>(null);
  // Asks the closed-ticket route ONCE per call and never on a poll. Callers:
  // the toggle turning on, and a page load with `?archived=1` already set. The
  // route keeps its answer for one issue interval, and `/api/board?archived=1`
  // lanes the kept rows into Done on the server.
  const loadClosed = useCallback(async () => {
    try {
      const res = await fetch(boardUrl('/api/issues/closed'), { signal: AbortSignal.timeout(CLOSED_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { absence?: string | null };
      setClosedAbsence(data.absence ?? null);
    } catch (e) {
      setClosedAbsence(`Closed issues could not be read: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);
  // Flips the server-side `archived` scope immediately rather than waiting for
  // the next 30 s poll — `discoveryLanes` reads the query string per-request,
  // so toggling it is a fetch, not a client-side re-filter of already-fetched
  // data (the rest of Done and the Archived lane are never sent until asked).
  // Turning it on reads the closed tickets first, so the board fetch that
  // follows lanes them.
  const onShowArchived = (next: boolean) => {
    writeShowArchived(next);
    if (!next) {
      setClosedAbsence(null);
      void load();
      return;
    }
    void loadClosed().then(() => load());
  };
  // A page load with `?archived=1` reads the closed tickets once, then
  // refetches the board that lanes them.
  useEffect(() => {
    if (showArchived) void loadClosed().then(() => load());
    // Mount only: a poll must never reach the closed-ticket route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // "ONLY MY WORK" ON THE PLANNING TAB. One stored preference governs both tabs:
  // the Delivery tab's control writes the same key, and each tab renders alone,
  // so this re-reads the key whenever the tab changes.
  const [mineOnly, setMineOnly] = useState<boolean>(() => readMineOnly());
  useEffect(() => setMineOnly(readMineOnly()), [tab]);
  const onMineOnly = (next: boolean) => {
    setMineOnly(next);
    writeMineOnly(next);
  };
  // The stricter "hide unknown too" preference, same cross-tab re-read discipline as `mineOnly` above.
  // The stored string or `undefined`, never a boolean: an absent key is the
  // surface's default and `'0'` is a choice, and `mineMode` tells them apart.
  const [mineStrict, setMineStrict] = useState<string | undefined>(() => readMineStrict());
  useEffect(() => setMineStrict(readMineStrict()), [tab]);
  const mode: MineMode = mineMode(reader, { mineOnly: mineOnly ? '1' : '0', strict: mineStrict }, tab === 'discovery' ? 'discovery' : tab === 'delivery' ? 'delivery' : 'planning');
  // The control writes the opposite of the effective mode, not the negation of
  // the stored key: on Discovery with no stored key the mode is already `mine`.
  const onMineStrict = () => {
    const next = mode !== 'mine';
    setMineStrict(next ? '1' : '0');
    writeMineStrict(next);
  };
  // Discovery's own counts, reported up by `StoriesTab` — Planning reads its
  // own from `boardForReader`'s return instead, so only Discovery needs this.
  const [discoveryCounts, setDiscoveryCounts] = useState({ hiddenCount: 0, unknownCount: 0 });
  // Planning's filtered board and counts, computed once here rather than
  // inline per layout (Swimlanes vs. BoardView both need the same answer).
  const { board: planningBoard, unknownCount: planningUnknownCount } = useMemo(
    () => (board ? boardForReader(board, reader, mode) : { board, hiddenCount: 0, unknownCount: 0 }),
    [board, reader, mode],
  );
  const [error, setError] = useState<string | null>(null);
  const [sprintSel, setSprintSel] = useState<string[]>(() => readList('sprint'));
  const [storySel, setStorySel] = useState<string[]>(() => readList('story'));
  const [openPlan, setOpenPlan] = useState<Card | null>(null);
  // The story overlay. Two pieces of state rather than a discriminated union
  // because the two are opened from different places — but never BOTH: opening
  // one closes the other, so an overlay above an overlay (two Close buttons,
  // one ambiguous Escape) cannot happen.
  const [openStory, setOpenStory] = useState<StoryCard | null>(null);
  // The sprint overlay — shows sprint details with MoSCoW-grouped members.
  const [openSprint, setOpenSprint] = useState<SprintCard | null>(null);
  // A plan click made before the board's cards landed, held until they do.
  const [pendingPlan, setPendingPlan] = useState('');
  // The card the reader was just sent to, named in the URL so the landing is
  // shareable and survives a reload. Transient by intent: it marks *where you
  // arrived*, not a selection, so it clears on the next interaction rather than
  // persisting as a second kind of filter.
  const [highlight, setHighlight] = useState<string>(
    () => new URLSearchParams(location.search).get('plan') ?? '',
  );
  // The branch just revealed from an agent panel, and a nonce that lets the
  // SAME branch be revealed twice.
  //
  // Not URL-synced, unlike `?plan=`: a branch reveal is an in-page move on the
  // Delivery tab triggered by a panel click, not something worth sending to
  // someone — the board's convention is that the query string holds only what
  // is shareable. The nonce is the arrival's identity: scrolling is idempotent,
  // so re-clicking a branch whose name has not changed would otherwise fire an
  // effect that does nothing, and the row would sit un-scrolled-to the second
  // time.
  const [highlightBranch, setHighlightBranch] = useState('');
  const [revealNonce, setRevealNonce] = useState(0);
  // Counts board refreshes, not seconds. A Start work button waits for the row
  // to move, and what moves the row is a re-read of git — so re-reads are the
  // thing worth counting.
  const [pulse, setPulse] = useState(0);
  // The extension list is read at mount, and again after each board poll
  // until a read answers, so a board opened offline finds its tabs once it is
  // back online. One read at a time.
  const readingExtensions = useRef(false);
  useEffect(() => {
    if (extensions !== null || readingExtensions.current) return;
    readingExtensions.current = true;
    void readExtensions().then((list) => {
      readingExtensions.current = false;
      if (list !== null) setExtensions(list);
    });
  }, [extensions, pulse]);
  // How many Start work clicks are outstanding. Only used to decide the poll
  // rate: a live control deserves a live view, and only while it is live.
  const [starting, setStarting] = useState(0);
  // When the fleet endpoint last answered, and whether it has failed since.
  //
  // The pair exists because a dead server is invisible from inside the payload:
  // `fleet.error` is the server REPORTING a failed scan, which requires a
  // server that answered. A server that answers nothing leaves the last payload
  // on screen looking exactly as trustworthy as it did a second before it died
  // — which is what happened on 2026-08-16 and cost a three-hypothesis
  // misdiagnosis of a page that was simply not connected to anything.
  const [fleetHeardAt, setFleetHeardAt] = useState<number | null>(null);
  const [fleetUnreachable, setFleetUnreachable] = useState(false);

  // Consecutive failed polls, per endpoint. The pair the dimming reads.
  //
  // TWO counters rather than one, because the two endpoints are polled at
  // different rates and only one tab polls the fleet at all: a shared counter
  // would let the board's four-minute silence and the fleet's thirty-second
  // one add up into a number describing neither. The tab in front decides
  // which one is asked, below.
  //
  // Counting rather than timing is what makes the STATEMENT the same on both
  // — see DIM_AFTER_FAILURES.
  const [boardFailures, setBoardFailures] = useState(0);
  const [fleetFailures, setFleetFailures] = useState(0);

  // Whether a `/api/board` request has failed to reach the server at all —
  // the BOARD's own signal, counted on the board's own cadence, and distinct
  // from `fleetUnreachable` for the reason `boardFailures`/`fleetFailures`
  // are two counters rather than one: a board poll that has not answered YET
  // is not the same fact as a board poll that has FAILED, and only the
  // pending-click path below needs the latter without waiting for
  // `DIM_AFTER_FAILURES` consecutive misses.
  const [boardUnreachable, setBoardUnreachable] = useState(false);

  // Whether the last `/api/board` and `/api/fleet` answers came from the
  // service worker's copy. A copy is a fetch that succeeded, so the failure
  // counters above never see it; these carry the stored time instead.
  const [boardSource, setBoardSource] = useState<AnswerSource>(LIVE);
  const [fleetSource, setFleetSource] = useState<AnswerSource>(LIVE);

  // Whether a `/api/board` request is outstanding, and whether a demand waits
  // for it to end (`requestLoad`, `finishLoad`). A ref rather than state:
  // `load()` reads and writes it synchronously inside its own body, and a
  // `useCallback` with an empty dependency array would otherwise close over a
  // stale value from the render that created it. A poll during a request is
  // dropped; a demand is recorded and runs once after the request, so at most
  // one board request is live — the overlap `BOARD_POLL_TIMEOUT_MS`'s comment
  // above warns about.
  const boardLoadGate = useRef<BoardLoadGate>(IDLE_LOAD_GATE);

  /**
   * Whether a fetch failure means the SERVER IS NOT THERE.
   *
   * The distinction this whole overlay turns on. A server returning HTTP 500 or
   * malformed JSON is alive and speaking: an overlay claiming *no contact*
   * would be plainly wrong about it, and `pnpm board` would be the wrong
   * advice — restarting fixes nothing that answers. Those keep the existing
   * `setError` path.
   *
   * Only a fetch that never reached anything counts here. `fetch` rejects for
   * exactly that class (connection refused, DNS, aborted transport) and
   * RESOLVES for every HTTP status, however bad — so the thrown-versus-returned
   * distinction is the discriminator, and it is drawn at the one place that can
   * see it.
   */
  const loadOnce = useCallback(async () => {
    let reached = true;
    try {
      let res: Response;
      try {
        // Bounded so a poll killed mid-response lands in the branch below
        // rather than hanging: a timeout IS "did not reach", and `reached`
        // must say so for the overlay to ever count it. `BOARD_POLL_TIMEOUT_MS`
        // rather than the fleet's `POLL_TIMEOUT_MS` — see that constant's
        // comment for why the board's own answer needs a longer bound.
        // `archived` rides the request itself — `discoveryLanes` reads it
        // off `/api/board`'s own query string, not a separate endpoint — so
        // the toggle's state has to be read fresh on every poll rather than
        // closed over at mount.
        res = await fetch(boardPath(location.search), { signal: AbortSignal.timeout(BOARD_POLL_TIMEOUT_MS) });
      } catch (e) {
        // The one branch that means no contact. Re-thrown so the single exit
        // below still records the message, with `reached` carrying the reason.
        reached = false;
        throw e;
      }
      // Everything from here on is a server that ANSWERED — badly, perhaps,
      // but answered. `reached` stays true and the error path takes it.
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Board | { error: string };
      if ('error' in data) throw new Error(data.error);
      setBoard(data);
      setBoardSource(answerSourceOf(res.headers));
      setError(null);
      setBoardFailures(0);
      setBoardUnreachable(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      // A bad answer resets the silence count: the server is there. Without
      // this a 500 would creep the page toward an overlay that would then tell
      // the reader to restart something already running.
      setBoardFailures((n) => (reached ? 0 : n + 1));
      // The FIRST failure is enough, same reasoning as `fleetUnreachable`:
      // what a false alarm costs here is a pending click that resolves to
      // navigation instead of waiting out `PENDING_PLAN_TIMEOUT_MS` for an
      // answer that was only ever a poll cycle away.
      setBoardUnreachable(!reached);
    } finally {
      // Bumped even on a failed poll: the button is counting attempts to learn
      // the outcome, and an attempt that failed still did not confirm anything.
      // Without this a dropped poll would leave the button spinning forever.
      setPulse((n) => n + 1);
    }
  }, []);

  const load = useCallback(
    async (cause: LoadCause = 'demand') => {
      // The guard the comment on `BOARD_POLL_TIMEOUT_MS` promises: while a
      // request is outstanding, a poll is dropped, because the request in
      // flight reads the same scope; a demand is recorded and runs once after
      // the request, successful or not. Each request reads `location.search`
      // at its own start, so a scope changed during a request rides on the
      // follow-up.
      const asked = requestLoad(boardLoadGate.current, cause);
      boardLoadGate.current = asked.gate;
      if (asked.answer !== 'start') return;
      for (;;) {
        await loadOnce();
        const finished = finishLoad(boardLoadGate.current);
        boardLoadGate.current = finished.gate;
        if (!finished.runAgain) return;
      }
    },
    [loadOnce],
  );

  const onStarting = useCallback((active: boolean) => {
    setStarting((n) => Math.max(0, n + (active ? 1 : -1)));
  }, []);

  const loadFleet = useCallback(async () => {
    let reached = true;
    try {
      let res: Response;
      try {
        // Bounded, same reason as the board poll: a hung fetch would leave
        // `fleetUnreachable` false and the stale banner unshown, which is the
        // 2026-08-16 misdiagnosis this file's comments already describe.
        res = await fetch(boardUrl('/api/fleet'), { signal: AbortSignal.timeout(POLL_TIMEOUT_MS) });
      } catch (e) {
        reached = false;
        throw e;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // A Fleet carries its own `error` field (a failed scan, last pulse kept),
      // so presence of the key is not the discriminator the board endpoint uses
      // — `rows` is. A 500 body has no rows.
      const data = (await res.json()) as Fleet | { error: string };
      if (!('rows' in data)) throw new Error(data.error);
      setFleet(data);
      setFleetSource(answerSourceOf(res.headers));
      // Recovery is automatic, and it has to be: with a first-failure threshold
      // a single hiccup would otherwise strand the view in permanent distrust
      // until someone reloaded. The polling never stopped, so the page can
      // observe its own recovery — asking the reader to confirm one is ceremony.
      setFleetHeardAt(Date.now());
      setFleetUnreachable(false);
      setFleetFailures(0);
    } catch {
      // The fetch did not reach the server. Keep the last good fleet on screen
      // — it is still the best information available, and blanking it would
      // destroy what the reader came for — but stop vouching for it.
      //
      // The FIRST failure is enough. The two outcomes are not symmetric: what a
      // false alarm costs is a banner that clears itself four seconds later,
      // while a dead server that looks healthy costs a misdiagnosis. It cost
      // one on 2026-08-16, when two screenshots of a frozen page were reported
      // as regressions that did not exist on the live board.
      //
      // Two pieces of state rather than one, because they answer two questions
      // and a single timestamp cannot answer both: `fleetHeardAt` is WHEN the
      // last answer arrived, and it must survive the failure — it is the number
      // the banner reports. `fleetUnreachable` is WHETHER a fetch has failed
      // since. Deriving the second from the first ("stale once the last success
      // is older than N") would reintroduce a threshold the plan rejected, and
      // would call a view stale during the ordinary gap between two polls.
      //
      // A server that ANSWERED badly is excluded, which is a correction the
      // banner needed too: a 500 left it reading "Not reaching the board
      // server" about a server that was reaching back. `fleet.error` and the
      // scan-failure banner already cover the case where the server reports
      // its own trouble, and an unparseable 500 body now leaves the last good
      // pulse and no false claim of silence.
      setFleetUnreachable(!reached);
      setFleetFailures((n) => (reached ? 0 : n + 1));
    }
  }, []);

  // Load once, then poll — no manual refresh needed. The rate goes live while a
  // start is outstanding and drops back on its own. The poll runs only while the
  // page is visible; the listener's show-time refetch reloads on return.
  useEffect(() => {
    void load();
  }, [load, starting]);
  useEffect(
    () => pollWhileShown(document, () => void load('poll'), starting > 0 ? STARTING_POLL_MS : POLL_MS),
    [load, starting],
  );

  // The channel's push: a change refetches the board, at most once per window.
  // The poll above stays — with no channel the stream stays silent and nothing
  // here fires. A hidden page closes its stream and reopens it when visible.
  useEffect(() => listenForEvents({ refetch: () => void load() }), [load]);

  // The fleet only polls while its tab is open and the page is visible: a
  // background 4 s poll would cost the same as a foreground one and answer a
  // question nobody is asking.
  useEffect(() => {
    if (tab !== 'delivery') return;
    void loadFleet();
    return pollWhileShown(document, () => void loadFleet(), FLEET_POLL_MS);
  }, [tab, loadFleet]);

  /**
   * Failed polls for the endpoint the tab in front actually depends on.
   *
   * Per tab rather than combined, because the answer has to be about the data
   * the reader is looking at. The Delivery tab is drawn from the fleet, and its
   * board poll continues in the background — a board endpoint that recovered
   * would otherwise silently clear an overlay over rows that are still frozen.
   *
   * Both endpoints are the SAME server, so in the case this is for — the
   * process is gone — the two counts fail together. They are separated for the
   * cases where they do not: a route that 500s while its neighbour is fine.
   */
  const failures = tab === 'delivery' ? fleetFailures : boardFailures;

  /**
   * Dimmed: the server has not answered several times running.
   *
   * `board`/`fleet` being non-null is part of it, and load-bearing. A tab whose
   * very FIRST poll fails has never had an answer, so it has no last payload to
   * dim and no silence to measure from — it shows "Loading…", which is a
   * different and true statement. Dimming an empty page would claim data it
   * never held, the same distinction the staleness banner already draws.
   */
  const dimmed = failures >= DIM_AFTER_FAILURES && (tab === 'delivery' ? fleet : board) !== null;

  /** The service worker's copy the page shows, or `null` where its answers are live. */
  const offlineCopy = offlineCopyOf(boardSource, fleetSource, tab === 'delivery');

  /**
   * Why every write control is disabled, or `null` where none is: a copy
   * counts as unreachable, with its own reason.
   */
  const offline = offlineCopy !== null;
  const blockedReason = writeBlockOf(offline, dimmed);

  // Ages the offline line from the wall clock while the page shows a copy.
  const [offlineNow, setOfflineNow] = useState(() => Date.now());
  useEffect(() => {
    if (!offline) return;
    setOfflineNow(Date.now());
    const id = setInterval(() => setOfflineNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [offline]);

  /**
   * What the action controls are told while the page is dimmed.
   *
   * The scrim stops a POINTER, and that is not enough on its own: a keyboard
   * reader tabs straight through a scrim into a live-looking button, and a
   * screen reader is told nothing by a visual dim. So the state is also
   * expressed in the one channel every action control already reads —
   * `DispatchInfo`, whose `reason` those controls already render and announce.
   *
   * Overridden in ONE place rather than at each call site, because the rule is
   * about the page and not about any button: a control added later inherits it
   * without anyone having to remember, which is the difference between a gate
   * and a rule.
   *
   * Blocked actions stay VISIBLE and `aria-disabled` with the reason, never
   * removed. Buttons that vanish make the layout jump — once when contact is
   * lost and again when it returns — and a page that rearranges itself while
   * frozen is worse than one that simply admits it is.
   */
  const dispatchInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.dispatch;

  /**
   * The board as the card views should see it: the same data, with the
   * effective `dispatch`, `approve`, `interrogate` and `deliver` entries in
   * place of the served ones, so a frozen page dims every card control.
   *
   * `BoardView` and `Swimlanes` read these entries off the board they are
   * given, so a card view that takes this board inherits the same block.
   *
   * @param b - the board as served, already narrowed to non-null.
   * @returns the board with the four action entries replaced where this page overrides them.
   */
  const withEffectiveDispatch = (b: Board): Board => ({
    ...b,
    ...(dispatchInfo ? { dispatch: dispatchInfo } : {}),
    ...(approveInfo ? { approve: approveInfo } : {}),
    ...(interrogateInfo ? { interrogate: interrogateInfo } : {}),
    deliver: deliverInfo,
  });

  /**
   * The SAME treatment for approving, and it travels to the Delivery tab.
   *
   * `board.approve` has existed since `board-becomes-operable` and reached the
   * cards only: `Board.tsx` and `Swimlanes.tsx` pass it to `PlanCard`, and the
   * Delivery tab was never given it. So a plan PR sitting green and ready showed
   * a dimmed three-dot menu on its row while the same plan's CARD offered the
   * button — one board, two answers about the same act.
   *
   * Dimmed by the same rule as dispatch: a frozen page must not offer to write
   * to the host on data it cannot vouch for.
   */
  const approveInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.approve;

  /** Interrogate, dimmed on a frozen page by the same rule; it starts a panel agent. */
  const interrogateInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.interrogate;

  /**
   * The SAME treatment again for continuing an answered agent.
   *
   * Dimmed by the same rule as the two above, and for a reason that bites
   * harder here: this control spawns a PROCESS in a worktree. A frozen page is
   * a page whose `waiting` rows may already have been answered by someone else,
   * and a click on stale state would start a second worker in a tree that holds
   * a live one. The route refuses that anyway — no marker, no continuation —
   * but a control that is dark while the page cannot vouch for its data says so
   * before the click rather than after it.
   */
  const continueInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.continue;

  /** Dimmed by the same rule: Restart spawns a process in a worktree, and a frozen page cannot vouch for the worker's state. */
  const restartInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.restart;

  /**
   * The SAME treatment for turning an issue into a plan.
   *
   * Dimmed by the same rule as the three above. It bites in its own way here:
   * this control spawns an agent that writes a plan FILE, and a frozen page's
   * issue rows may already have been planned by someone else — the reference
   * that removes a row lands in git, and a page that cannot re-read git cannot
   * know it has. The route refuses a second plan for one issue anyway, but a
   * dark control says so before the click rather than after it.
   */
  const ideaInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.idea;

  /**
   * The SAME treatment for turning a ticket into a story — the tenth spawn, and
   * the twin of `ideaInfo`. Dimmed on a frozen page for the reason that one is:
   * it spawns an agent that writes a story directory to this disk.
   *
   * It bites differently, and slightly harder. A created plan removes its issue
   * row, so a frozen page's staleness is at least VISIBLE once it thaws; a story
   * moves no row at all, so nothing on this board ever shows that one was made.
   * A dark control on a page that cannot re-read git is the only thing standing
   * between a stale row and a second story for one ticket.
   *
   * `board?.story` may be `undefined` even off a frozen page — the board CASTS
   * its payload rather than parsing it, so a Zod default does not apply on this
   * side — and `AgentList` supplies the unavailable fallback for exactly that.
   */
  const storyInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.story;

  /**
   * The SAME treatment for Slice this plan — the sixth spawn, which sends an
   * `unsliced-wave` to `/plot-reslice`. Dimmed on a frozen page for the reason
   * the two above are: it spawns an agent that rewrites a plan's `## Branches` on
   * disk, and a page that cannot re-read git cannot know the slice has already
   * been sliced.
   *
   * `board?.reslice` may be `undefined` even off a frozen page — the board CASTS
   * its payload rather than parsing it, so the schema `.default` never runs
   * client-side, and a pulse produced before this field existed carries no
   * `reslice`. `ResliceButton` reads `reslice.available`, so the coalesce here is
   * what makes a stale payload refuse rather than throw.
   */
  const resliceInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.reslice ?? { available: false, reason: '' };

  /**
   * The SAME treatment for Deliver — the seventh spawn, which sends a
   * fully-merged plan to `/plot-deliver`. Dimmed on a frozen page for the reason
   * the ones above are: it spawns an agent that flips a plan's phase on disk, and
   * a page that cannot re-read git cannot know the plan has already been
   * delivered — or that a branch it read as merged has been reverted.
   *
   * `board?.deliver` may be `undefined` even off a frozen page — the board CASTS
   * its payload rather than parsing it, so the schema `.default` never runs
   * client-side, and a pulse produced before this field existed carries no
   * `deliver`. `DeliverButton` reads `deliver.available`, so the coalesce here is
   * what makes a stale payload refuse rather than throw.
   */
  const deliverInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.deliver ?? { available: false, reason: '' };

  /**
   * The SAME treatment for Implement — the eighth spawn, which prepares an
   * approved plan for implementation via `/plot-implement`. Dimmed on a frozen
   * page for the reason the ones above are: it spawns an agent that creates a
   * branch and a brief on disk, and a page that cannot re-read git cannot know
   * the plan has already been started, or that its ground has moved.
   *
   * `board?.implement` may be `undefined` even off a frozen page — the board
   * CASTS its payload rather than parsing it, so the schema `.default` never
   * runs client-side, and a pulse produced before this field existed carries no
   * `implement`. `ImplementButton` reads `implement.available`, so the coalesce
   * here is what makes a stale payload refuse rather than throw.
   */
  const implementInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.implement ?? { available: false, reason: '' };

  /**
   * The SAME treatment for Drop — the ninth write, which removes a registry
   * manifest. Unlike the eight above this does NOT spawn an agent: the endpoint
   * removes the file synchronously. Dimmed on a frozen page for the reason the
   * ones above are: it writes to this disk, and a page that cannot re-read the
   * registry cannot know the entry has already been dropped.
   *
   * `board?.drop` may be `undefined` even off a frozen page — the board CASTS
   * its payload rather than parsing it, so the schema `.default` never runs
   * client-side, and a pulse produced before this field existed carries no
   * `drop`. `DropAgentButton` reads `drop.available`, so the coalesce here is
   * what makes a stale payload refuse rather than throw.
   */
  const dropInfo = blockedReason !== null
    ? { available: false, reason: blockedReason }
    : board?.drop ?? { available: false, reason: '' };

  /**
   * Coming back to a hidden tab RE-CHECKS instead of counting.
   *
   * Browsers throttle timers in hidden tabs, so a minimised window would
   * otherwise return holding a failure count assembled from however often it
   * was allowed to wake — which is the same defect `App.tsx` already warns
   * about for the staleness clock: "a board that has heard nothing for an hour
   * has to say an hour, not 'as many seconds as the browser felt like waking
   * me'." A count is worse than a duration here, because it cannot even be
   * recomputed from the wall clock afterwards.
   *
   * So visibility returning issues a request. It either succeeds — and the
   * count resets, and any overlay goes — or it fails, and the overlay is
   * honest. Nobody should stare at a dim page for a server that came back two
   * minutes ago.
   *
   * The listener's show-time refetch (`listenForEvents`) makes the one board
   * request on the same `visibilitychange`, so this handler loads the fleet
   * only.
   */
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (tab === 'delivery') void loadFleet();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadFleet, tab]);

  // Ages the "last heard" number while the server is unreachable.
  //
  // The ONE clock that must keep running when everything else freezes, and the
  // asymmetry is the point: every other number describes a scan that is not
  // happening, so advancing them states something false. This one describes the
  // SILENCE, which is genuinely getting longer with every second — the reader
  // wants to know whether it has been four seconds or four minutes, and those
  // are very different situations.
  //
  // Runs only while unreachable and only with the tab open, so a healthy board
  // pays nothing for it.
  //
  // Each tick RECOMPUTES the age from the wall clock rather than incrementing a
  // counter, so a throttled background timer still reports true elapsed time
  // instead of the number of ticks it managed to fire. A page left on a dead
  // server for an hour has to say an hour, not "as many seconds as the browser
  // felt like waking me".
  //
  // Null is the whole vocabulary of "not stale": the component reads the
  // absence of a number as the statement that there is nothing to report, so a
  // healthy board never has to reason about a flag and a number agreeing.
  const [fleetStaleSeconds, setFleetStaleSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (tab !== 'delivery' || !fleetUnreachable || fleetHeardAt === null) {
      setFleetStaleSeconds(null);
      return;
    }
    const since = () => Math.max(0, Math.round((Date.now() - fleetHeardAt) / 1_000));
    // Immediately, not on the first tick: the banner must appear with the
    // failure rather than a second after it.
    setFleetStaleSeconds(since());
    const id = setInterval(() => setFleetStaleSeconds(since()), 1_000);
    return () => clearInterval(id);
  }, [tab, fleetUnreachable, fleetHeardAt]);

  const onLanes = (next: boolean) => {
    setLanes(next);
    const url = new URL(location.href);
    if (next) url.searchParams.set('lanes', '1');
    else url.searchParams.delete('lanes');
    history.replaceState(null, '', url);
  };

  const onTab = (next: Tab) => {
    setTab(next);
    const url = new URL(location.href);
    // Planning is the default, so no param needed; others are explicit
    if (next === 'planning') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    history.replaceState(null, '', url);
    // Leaving the Delivery tab is the reader moving on, so the branch arrival
    // marker goes — the same reason the plan highlight clears on the next
    // filter change. Kept while staying on the tab: switching to Delivery is how
    // `revealBranch` itself gets here.
    if (next !== 'delivery') setHighlightBranch('');
  };

  /**
   * Scroll a story's swimlane row into view, switching to lane layout first.
   *
   * The scroll is deferred a frame because lanes are what render a story as a
   * row: without the deferral the element is not in the document yet and the
   * jump silently does nothing, which looks exactly like a broken link.
   *
   * Called only while lanes are already on. It used to be the story badge's
   * click handler; the badge now opens the story ARTEFACT, which is what its
   * name refers to — a badge that sometimes opens a document and sometimes
   * moves the page teaches a reader nothing.
   */
  const scrollToStoryLane = useCallback((story: string) => {
    setLanes(true);
    const url = new URL(location.href);
    url.searchParams.set('lanes', '1');
    history.replaceState(null, '', url);
    requestAnimationFrame(() => {
      document.getElementById(`story-${story}`)?.scrollIntoView({ block: 'start' });
    });
  }, []);

  /**
   * Reveal a branch's fleet row — the agent panel's BRANCH fact's destination.
   *
   * The Delivery tab is forced on first, for the same reason `scrollToStoryLane`
   * forces lanes: the row only exists in that tab, and a scroll to an element
   * that is not in the document looks exactly like a broken link. The panel that
   * triggered this has already closed itself (the modal composes `onClose`
   * before the reveal), so the row it lands on is not sitting behind an overlay.
   *
   * The nonce bump is what makes a second click on the same branch scroll again
   * — see `highlightBranch`. The effect below does the scroll once the row is in
   * the document.
   */
  const revealBranch = useCallback((branch: string) => {
    setTab('delivery');
    const url = new URL(location.href);
    url.searchParams.set('tab', 'delivery');
    history.replaceState(null, '', url);
    setHighlightBranch(branch);
    setRevealNonce((n) => n + 1);
  }, []);

  /**
   * The board card for a plan FILENAME, or null.
   *
   * A fleet row is not a card: it carries `planFile`, and `PlanModal` takes a
   * `Card`, so the card has to be looked up from the board data. Null is a real
   * answer rather than a degraded one — a plan outside the walked directories
   * has a row and no card — and the caller then leaves the plain `/plan/<file>`
   * link alone instead of opening an empty modal.
   */
  const cardForPlanFile = useCallback(
    (planFile: string): Card | null => {
      if (!board || !planFile) return null;
      const basename = (p: string) => p.split(/[/\\]/).pop() ?? '';
      return board.columns
        .flatMap((c) => c.cards)
        .find((c) => basename(c.path) === basename(planFile)) ?? null;
    },
    [board],
  );

  /**
   * The plan file of the board card whose `slug` is `slug`, or `''`.
   *
   * A plan-level row names a plan by slug and carries no file, so its plan link
   * reads the file from the card. `''` before the board loads or where no card
   * holds the slug: the row then renders the slug with no link.
   */
  const planFileForSlugOnBoard = useCallback(
    (slug: string): string =>
      board ? planFileForSlug(board.columns.flatMap((c) => c.cards), slug) : '',
    [board],
  );

  /**
   * Open a fleet row's plan in the modal; report whether it did.
   *
   * A false answer lets the row's anchor navigate to the plain plan page, which
   * is the honest fallback when the board holds no card for that plan.
   *
   * "The board has not loaded yet" is NOT "this plan has no card", and the two
   * must not behave alike: a click in the first seconds of the tab would
   * otherwise navigate away from a live view for a plan the board is about to
   * have. So the click is REMEMBERED instead — the effect below opens the modal
   * the moment the cards land, and the reader keeps the view they came to watch.
   */
  const onOpenPlanFile = useCallback(
    (planFile: string): boolean => {
      const card = cardForPlanFile(planFile);
      if (card) {
        setOpenPlan(card);
        return true;
      }
      if (planLinkClick(board !== null, false) === 'wait') {
        setPendingPlan(planFile);
        return true;
      }
      return false;
    },
    [board, cardForPlanFile],
  );

  // The deferred half of the click above. Once the board arrives, either the
  // card is there and the modal opens, or it is not and the click that was
  // remembered instead of navigating falls back to the plan page now — a
  // click that resolves to nothing must still go somewhere.
  useEffect(() => {
    if (!pendingPlan || !board) return;
    const card = cardForPlanFile(pendingPlan);
    const file = pendingPlan;
    setPendingPlan('');
    if (card) {
      setOpenPlan(card);
    } else {
      location.assign(boardUrl(planRoute(file)));
    }
  }, [pendingPlan, board, cardForPlanFile]);

  // The board may never arrive — the aborted-poll path (#2083) can leave
  // `board` `null` indefinitely, and the effect above only resolves once it is
  // not. This is the click's own deadline: past it, the click falls back to
  // navigation on its own rather than waiting on an answer that may not come.
  useEffect(() => {
    if (!pendingPlan) return;
    const file = pendingPlan;
    const id = setTimeout(() => {
      setPendingPlan('');
      location.assign(boardUrl(planRoute(file)));
    }, PENDING_PLAN_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [pendingPlan]);

  // The board's OWN unreachable signal, not the fleet's — `boardUnreachable`
  // is counted on the board's own poll, so it can go true well before the
  // deadline above fires. A click remembered while the board is already known
  // unreachable (or that becomes so while waiting) has no reason to sit out
  // the rest of `PENDING_PLAN_TIMEOUT_MS`: nothing is coming, so the fallback
  // navigation can run as soon as that is known rather than merely assumed.
  useEffect(() => {
    if (!pendingPlan || !boardUnreachable) return;
    const file = pendingPlan;
    setPendingPlan('');
    location.assign(boardUrl(planRoute(file)));
  }, [pendingPlan, boardUnreachable]);

  /**
   * Close the modal, switch to the board, filter to the plan's story, and land
   * on the card itself.
   *
   * The filter alone was the version that left you scanning a column: this repo
   * has nine plans under one story. So the plan is also named in the URL —
   * `?plan=<slug>`, the same `writeList`-style sync the story and sprint filters
   * use — which is what makes the landing shareable and survivable, and the card
   * scrolls into view highlighted.
   *
   * The scroll is deferred a frame for the same reason the story jump is: the
   * filter has to render before the element it aims at exists.
   */
  const onShowInBoard = useCallback((card: Card) => {
    setOpenPlan(null);
    setTab('planning');
    const url = new URL(location.href);
    url.searchParams.delete('tab');
    // A plan with no story filters to nothing — so it does not filter at all.
    // The highlight is what finds the card either way.
    if (card.story) {
      setStorySel([card.story]);
      url.searchParams.set('story', card.story);
    }
    url.searchParams.set('plan', card.slug);
    history.replaceState(null, '', url);
    setHighlight(card.slug);
  }, []);

  /**
   * The story card for a slug, or undefined.
   *
   * A plan can name a story with no file — a typo, or one not yet written —
   * and that plan gets no `Open story` button and no badge link rather than an
   * action that 404s. The same rule the swimlane's orphan lane already follows.
   */
  const storyFor = useCallback(
    (slug: string | undefined): StoryCard | undefined =>
      slug ? board?.stories.find((s) => s.slug === slug) : undefined,
    [board],
  );

  /**
   * Open a story, REPLACING whatever overlay is open rather than stacking on it.
   *
   * An overlay above an overlay gives two Close buttons and an ambiguous
   * Escape, for the sake of keeping context the header already names.
   * Replacement is predictable, and the way back is the same click in reverse.
   */
  const onOpenStory = useCallback((story: StoryCard) => {
    setOpenPlan(null);
    setOpenStory(story);
  }, []);

  /** Open a plan from a story card: the plan overlay replaces the story's. */
  const onOpenPlanCard = useCallback((card: Card) => {
    setOpenStory(null);
    setOpenPlan(card);
  }, []);

  /** The board's lookups for the items a Discovery card names. */
  const discoveryLinks = useMemo(() => (board ? boardLinksOf(board) : undefined), [board]);
  // Every plan link below links its ticket keys through the same lookup the cards use.
  const ticketHref = useMemo<TicketHref>(() => (key) => discoveryLinks?.ticketHref(key), [discoveryLinks]);
  const amendReadings = useMemo<AmendReadings>(
    () => ({ rows: fleet?.rows ?? [], roleRuns: fleet?.roleRuns ?? [], editHolds: board?.editHolds, unattended: board?.unattended === true }),
    [fleet, board],
  );
  /** Each ticket's card facts by id, for the agent rows' menus. */
  const ticketFacts = useMemo(() => ticketFactsOf(board?.tickets), [board?.tickets]);

  /**
   * Close the overlay, switch to the board, and filter to this story — the
   * story's answer to the plan modal's *Show in board*.
   *
   * No `?plan=` highlight, because a story is not one card: the filter IS the
   * landing. Everything else matches the plan modal's version, including
   * clearing the Delivery tab from the URL.
   */
  const onShowStoryInBoard = useCallback(
    (story: StoryCard) => {
      setOpenStory(null);
      setTab('planning');
      const url = new URL(location.href);
      url.searchParams.delete('tab');
      url.searchParams.delete('plan');
      setStorySel([story.slug]);
      url.searchParams.set('story', story.slug);
      history.replaceState(null, '', url);
      setHighlight('');
      // In lane layout the story HAS a row, so land on it. Only there: forcing
      // lanes on a reader who chose columns would answer a question they did
      // not ask, and the filter alone is already the landing.
      if (lanes) scrollToStoryLane(story.slug);
    },
    [lanes, scrollToStoryLane],
  );

  /**
   * Open a sprint overlay — close other overlays and show the sprint details.
   *
   * The sprint is looked up by slug from `board.sprints`. If no matching sprint
   * is found (stale slug, typo), the click does nothing — same rule as plans
   * and stories with no backing file.
   */
  const onOpenSprint = useCallback(
    (sprintSlug: string) => {
      if (!board) return;

      // First try to find an actual sprint file in board.sprints.
      let sprint = board.sprints.find((s) => s.slug === sprintSlug);

      // If no sprint file exists, create a minimal SprintCard from the plans
      // that reference this sprint. This handles the case where a plan's
      // Sprint: field references a sprint that was renamed or archived.
      if (!sprint) {
        const cards = board.columns.flatMap((c) => c.cards);
        const matchingCards = cards.filter((c) => c.sprint === sprintSlug);
        if (matchingCards.length > 0) {
          sprint = {
            slug: sprintSlug,
            title: sprintSlug.replace(/-/g, ' '),
            phase: 'unknown',
            release: '',
            // Empty rather than omitted: the type requires them, and a
            // synthesized sprint has no file to read them from. "" renders as
            // absent, which is honest — this sprint was inferred from cards
            // that name it, not read from a sprint file.
            goal: '',
            start: '',
            end: '',
            ownerHandle: '',
            // No file, so no dates, so no timebox — the same honesty the dates
            // above take.
            timebox: 'none' as const,
            timeboxLabel: '',
            // A member is checked by its plan's `status`, never by the
            // declared column name in `phase`.
            members: synthesizedSprintMembers(matchingCards),
          };
        }
      }

      if (!sprint) return;
      setOpenStory(null);
      setOpenPlan(null);
      setOpenSprint(sprint);
    },
    [board],
  );

  const onSprint = (values: string[]) => {
    setSprintSel(values);
    writeList('sprint', values);
    // The highlight marks where you just arrived. The next interaction is the
    // reader moving on, so it goes — otherwise it would read as a selection and
    // become a second, invisible filter.
    setHighlight('');
    writeList('plan', []);
  };
  const onStory = (values: string[]) => {
    setStorySel(values);
    writeList('story', values);
    setHighlight('');
    writeList('plan', []);
  };

  // Sprint options come from the directory AND from inline plan values, so the
  // filter appears whenever any plan carries a sprint — even with no sprint
  // directory. Stories still derive from the directory only. Each option is
  // annotated with its plan count (over the whole board).
  //
  // Counts join on sprint FILE MEMBERSHIP, not card.sprint — see the plan
  // "the-agents-tab-filters-to-the-sprint", which measured: 19 plans in the
  // sprint, only 5 carry the back-reference, 14 empty/placeholder. Joining on
  // card.sprint showed 5 of 19.
  const allCards = board ? board.columns.flatMap((c) => c.cards) : [];
  const planIndex = planIndexOf({ cards: allCards });
  const sprintChoices = sprintFilterOptions(board);
  const membership = useMemo(
    () => sprintMembershipLookup(board?.sprints ?? []),
    [board?.sprints],
  );
  const sprintOptions = withSprintCounts(
    [{ value: NO_SPRINT, label: 'No sprint' }, ...sprintChoices],
    allCards,
    membership,
  );
  const storyOptions = withCounts(
    [
      { value: NO_STORY, label: 'No story' },
      ...(board?.stories ?? []).map((s) => ({ value: s.slug, label: s.title })),
    ],
    allCards,
    'story',
    NO_STORY,
  );

  // The plan promises URL filter values are "validated against known slugs".
  // A stale/typo slug in ?sprint=/?story= matches no option, so an unchecked
  // selection would hide every card (empty board). Drop unknown values here —
  // an all-invalid selection becomes "no filter" (show all). Pure derivation,
  // so no render/poll churn; the URL heals on the next filter change.
  const validSprintSel = sanitizeSelection(sprintSel, sprintOptions);
  const validStorySel = sanitizeSelection(storySel, storyOptions);

  const hasSprints = sprintChoices.length > 0;
  const hasStories = (board?.stories.length ?? 0) > 0;

  // A `?plan=` matching nothing is IGNORED. A stale link, or a plan since
  // delivered out of the filtered set, must render the board normally — an empty
  // filtered column reads as "this story has no plans", which is a different and
  // false statement. Validated against the cards the board actually returned,
  // exactly as the sprint and story selections are.
  const validHighlight = allCards.some((c) => c.slug === highlight) ? highlight : '';

  // An arrival at a Released plan — *Show in board* or a `?plan=` link — turns
  // the released-only columns on first. Without it the card is in the payload
  // but not in the document, and the scroll below aims at nothing.
  useEffect(() => {
    if (!showReleased && board && revealsReleased(board.columns, highlight)) writeShowReleased(true);
  }, [highlight, board, showReleased, writeShowReleased]);

  // Scroll to the highlighted card once it exists. Deferred a frame for the same
  // reason the story jump is: the element is not in the document until the tab
  // and filter have rendered, and a scroll to nothing looks exactly like a
  // broken link. `prefers-reduced-motion` suppresses the ANIMATION, not the
  // scroll — arriving at the card is the point; only the movement is the
  // accessibility concern.
  useEffect(() => {
    if (!validHighlight || tab !== 'planning') return;
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const id = requestAnimationFrame(() => {
      document.getElementById(`plan-${validHighlight}`)?.scrollIntoView({
        block: 'center',
        behavior: smooth ? 'smooth' : 'auto',
      });
    });
    return () => cancelAnimationFrame(id);
  }, [validHighlight, tab, lanes, board, showReleased]);

  return (
    <TicketHrefContext.Provider value={ticketHref}>
    <AmendReadingsContext.Provider value={amendReadings}>
    {/* The offline reason for every write control that reads no `*Info`
        object. A copy dims nothing, so no scrim blocks those controls. */}
    <WriteBlock.Provider value={offline ? OFFLINE_REASON : null}>
    <div className="mx-auto min-h-screen max-w-[1600px] px-4 py-4">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-bold tracking-tight">Plot</h1>
        {/*
            WHICH REPOSITORY THIS BOARD SERVES. Beside the title because that is
            where a reader looks when two tabs disagree, and because the tell
            they need is the NAME, not the path: `plot` vs `plot-smoke-0oMvVS`
            settles it in one glance, where two long paths do not. The full path
            is the `title`, for whoever looks twice.

            This is NOT the branch chip returning. That one answered *which
            worktree is the server in* while appearing to answer *where am I*,
            and two branch names in one header was worse than either alone. A
            repository has no such ambiguity: exactly one is served, and a
            reader comparing tabs is asking precisely which.

            Renders nothing where the root is unreadable or the server predates
            the field — no fabricated name, the same rule `branch` followed.
        */}
        {board?.server?.repo && (
          <span
            data-server-repo
            title={board.server.repo}
            className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-400"
          >
            {board.server.repo.replace(/\/+$/, '').split('/').pop() || board.server.repo}
          </span>
        )}
        {/* The branch chip that used to live here (lines 830–847 before this
            change) has been REMOVED, not moved or relabelled.

            The chip accurately named the SERVER's checkout — which one of this
            repo's 22+ worktrees `pnpm board` was started in. An operator on
            `bug/a-head-counts-its-own-waves` read the header, saw `main`, and
            asked why: the chip was answering *which worktree is the server in*
            while looking like it answered *where am I*. Two branch names in one
            header is worse than either alone, and the question *where is the
            reader* now has an answer on the Delivery tab (fleet.masterAgentBranch)
            while the server's own checkout (`server.branch`) has ZERO render
            sites — the field stays in the payload and simply stops being drawn.
            UnreachableOverlay receives the whole ServerInfo but reads only
            `restartCommand` and `port`, so this deletion adds no new dead code.
        */}
        {/* Tab order: Discovery · Planning · Delivery — strategy → artifacts → execution */}
        <nav className="mr-auto flex min-w-0 flex-wrap gap-1" aria-label="Views">
          {[
            ...BUILT_IN_BOARD_TABS.map((key) => [key, BUILT_IN_TAB_LABELS[key]] as const),
            ...(extensions ?? []).map((extension) => [extension.id, extension.label] as const),
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onTab(key)}
              aria-current={tab === key ? 'page' : undefined}
              className={
                tab === key
                  ? 'rounded-md bg-slate-200 px-3 py-1 text-sm font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                  : 'rounded-md px-3 py-1 text-sm text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900'
              }
            >
              {label}
            </button>
          ))}
        </nav>
        <button
          type="button"
          aria-label="Settings"
          aria-current={settingsOpen ? 'page' : undefined}
          data-passkey-unregistered={gearMarked ? '' : undefined}
          onClick={() => writeSettings(!settingsOpen)}
          className="relative rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900"
        >
          <span aria-hidden="true">⚙</span>
          {gearMarked && (
            <span aria-hidden="true" className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-amber-500" />
          )}
        </button>
        {/* Filters belong to the board; the agent list is grouped by waiting
            reason, which is not something a sprint or story narrows. */}
        {tab === 'planning' && hasSprints && (
          <MultiSelect label="All sprints" options={sprintOptions} selected={validSprintSel} onChange={onSprint} />
        )}
        {tab === 'planning' && hasStories && (
          <MultiSelect label="All stories" options={storyOptions} selected={validStorySel} onChange={onStory} />
        )}
        {/* Only offered where it can show something: with no stories, lanes
            would render one "(no story)" row, which is just the board with a
            wasted column. */}
        {tab === 'planning' && hasStories && (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <input
              type="checkbox"
              checked={lanes}
              onChange={(e) => onLanes(e.target.checked)}
              className="h-3.5 w-3.5 accent-slate-500"
            />
            Story lanes
          </label>
        )}
        {/* Only where a column is released-only: a map that mixes released
            with another state has nothing for this box to show. */}
        {tab === 'planning' && board?.columns.some((c) => c.releasedOnly) && (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <input
              type="checkbox"
              checked={showReleased}
              onChange={(e) => onShowReleased(e.target.checked)}
              className="h-3.5 w-3.5 accent-slate-500"
            />
            Show released
          </label>
        )}
        {/* A plan card or ticket is the reader's where its assignee resolves
            to the reader through the `People` directory, and somebody else's
            only where the directory declares its spelling for another
            person. A tracker ticket is also somebody else's where the
            reader declares a spelling on that tracker and an assignee of
            the same shape (email or `accountId`) does not match it. A row
            naming nobody, or another undeclared spelling, stays. */}
        {(tab === 'planning' || tab === 'discovery') && board && (() => {
          const disabledReason = comparableLogin(reader) === '' ? mineDisabledReason(reader) : null;
          const strictControl = mineStrictControl({
            reader,
            mineOnly,
            mode,
            unknownCount: tab === 'planning' ? planningUnknownCount : discoveryCounts.unknownCount,
          });
          return (
            <>
              <label
                data-mine-filter
                title={disabledReason ?? undefined}
                className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400"
              >
                <input
                  type="checkbox"
                  data-mine-toggle
                  checked={mineOnly}
                  disabled={disabledReason != null}
                  onChange={(e) => onMineOnly(e.target.checked)}
                  className="h-3.5 w-3.5 accent-green-600"
                />
                Only my work
              </label>
              <MineStrictToggle control={strictControl} onToggle={onMineStrict} />
            </>
          );
        })()}
      </header>
      {settingsOpen && <SettingsView held={passkey} onRegistration={setPasskey} onClose={() => writeSettings(false)} />}
      <main hidden={settingsOpen}>
        {/* The status line for a page that shows the service worker's copy.
            The failure banners stay silent then, because the copy's fetches
            succeed. */}
        {offlineCopy !== null && (
          <p
            role="status"
            data-offline-line
            className="mb-4 rounded-md bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {offlineLine(offlineCopy.storedAt, offlineNow)}
          </p>
        )}
        {tab === 'discovery' ? (
          // Discovery tab — the strategic layer above plans. Shows story cards
          // grouped by status (Draft/Active/Done/Archived), with tag cloud.
          board ? (
            <StoriesTab
              storyLaneGroups={board.storyLanes ?? []}
              tickets={board.tickets ?? null}
              plansUnreadable={board.plansUnreadable ?? false}
              closedAbsence={showArchived ? closedAbsence : null}
              issueAbsence={board.issueAbsence ?? null}
              issueError={board.issueError ?? null}
              topics={board.topics ?? []}
              showArchived={showArchived}
              onShowArchived={onShowArchived}
              show={show}
              onShow={onShow}
              onOpenStory={onOpenStory}
              onOpenSprint={onOpenSprint}
              onOpenPlan={onOpenPlanCard}
              links={discoveryLinks}
              idea={ideaInfo ?? { available: false, reason: 'this board has not said whether it can create plans' }}
              story={storyInfo ?? { available: false, reason: 'this board has not said whether it can create stories' }}
              issueAnswer={board.issueAnswer ?? null}
              reader={reader}
              mode={mode}
              onCounts={setDiscoveryCounts}
            />
          ) : (
            <p className="text-sm text-slate-500">Loading…</p>
          )
        ) : boardTabPending(
            tab,
            extensions === null ? null : extensions.map((extension) => extension.id),
          ) ? (
          // Until the list answers, and for the one render before a redirect
          // lands, a waiting tab shows no other tab's content.
          <p className="text-sm text-slate-500">Loading…</p>
        ) : tab === 'delivery' ? (
          fleet ? (
            // The poll rate is the client's own, and it is passed rather than
            // re-declared so the countdown cannot drift from the interval it
            // counts toward. null when the tab is not open — and it always is
            // here, which is why the hidden case is asserted at the component.
            <AgentList
              fleet={fleet}
              ticketFacts={ticketFacts}
              phaseMap={board?.phaseMap}
              stories={board ? (board.storyLanes ?? []).filter((l) => l.lane === 'Draft' || l.lane === 'Active').flatMap((l) => l.stories) : []}
              pollSeconds={FLEET_POLL_MS / 1000}
              staleSeconds={fleetStaleSeconds}
              onOpenPlan={onOpenPlanFile}
              // The Start work button on an eligible row needs the same three
              // things the cards give it. `cardForPlanFile` is the lookup the
              // plan link already uses — a row is not a Card, and a plan with
              // no card gets no button rather than a broken one. `pulse` counts
              // BOARD refreshes, which is what moves a started row.
              cardForPlanFile={cardForPlanFile}
              planFileForSlug={planFileForSlugOnBoard}
              // The board's own Planning cards — `AgentList` builds its plan
              // index from these plus the fleet's draft plans, so every row
              // naming a plan resolves through the same index a card's own
              // `PlanLink` does.
              cards={allCards}
              dispatch={dispatchInfo}
              // The other half of what a row can DO. Until now the Delivery tab
              // was given only dispatch, so its menu could offer only `Start
              // work` — and a Draft plan's row, whose one available act is
              // approving, got a dead menu.
              approve={approveInfo}
              // The third act a row can offer, and the only one on this slice.
              // It reaches the agent panel rather than the row menu: the
              // control needs a text box for the answer, which a menu item has
              // nowhere to put.
              continueWith={continueInfo}
              restartWith={restartInfo}
              // The fourth act, and the only one belonging to a row that is not
              // a branch. It reaches the ISSUE rows in WAITING ON YOU, which
              // read it together with `fleet.issueAnswer` — this flag says the
              // board can act, that one says the tracker can be asked, and an
              // action needs both.
              idea={ideaInfo}
              story={storyInfo}
              // The fifth act, and the only one belonging to a SLICE rather than
              // a plan or a branch: Slice this plan sends an `unsliced-wave` to
              // `/plot-reslice`. It shares the idea binding today, and reaches
              // the slice rows in the review sections where a tangled slice lands.
              reslice={resliceInfo}
              // The sixth act, and the only one belonging to a plan on the
              // OTHER end of the lifecycle: Deliver sends a fully-merged plan to
              // `/plot-deliver`. It reaches the same PLAN rows Approve does, in
              // the row menu, gated on the card's `deliverable` bit rather than
              // on a Draft phase.
              deliver={deliverInfo}
              // The seventh act, and the complement of Dispatch on an approved
              // plan: Implement prepares one slice via `/plot-implement`. It
              // reaches the same PLAN rows Approve and Deliver do, in the row
              // menu, gated on the card having eligible work.
              implement={implementInfo}
              // The eighth act, and the only one belonging to a BROKEN agent
              // rather than a plan or branch: Drop removes a registry manifest.
              // It reaches the agent rows in WAITING ON YOU.
              drop={dropInfo}
              pulse={pulse}
              onStarting={onStarting}
              // The agent panel's BRANCH and PLAN facts are destinations.
              // `onOpenPlanFile` is already passed as `onOpenPlan`; this is the
              // branch half, and the row it reveals wears the ring below.
              onRevealBranch={revealBranch}
              highlightBranch={highlightBranch}
              revealNonce={revealNonce}
              // WHO IS READING, for the "only my work" filter. It rides on the
              // BOARD payload while the rows ride on the fleet, and the two are
              // fetched separately — so this is `undefined` until the first board
              // lands, which the filter reads as an unknown reader and hides
              // nothing. A filter that emptied the view for one poll interval
              // while the identity caught up would be the worse failure.
              server={board?.server}
              // THE REPOSITORY'S CI READING, same rule as `server` above: it
              // rides on the BOARD payload, not the fleet, so this is
              // `undefined` until the first board lands — which
              // `defaultBranchStatus` reads as "no reading" and shows nothing,
              // never a guessed green.
              defaultBranch={board?.defaultBranch}
              // THE BOARD'S OWN CHECKOUT, same rule as `defaultBranch` above:
              // rides on the BOARD payload, undefined until the first board
              // lands, which `checkoutHealthStatus` reads as "say nothing".
              checkoutClean={board?.checkoutClean}
              // THE BOARD'S OWN SPAWN CONTRACT, same rule as `checkoutClean`
              // above: rides on the BOARD payload, undefined until the first
              // board lands, which `spawnerStatus` reads as "unknown".
              spawnContract={board?.spawnContract}
              passkey={passkey}
              lastRelease={board?.lastRelease ?? null}
              releaseHold={board?.releaseHold}
              mainRunBlocked={board?.mainRunBlocked}
              prHolds={board?.prHolds}
            />
          ) : (
            <p className="text-sm text-slate-500">Loading…</p>
          )
        ) : tab !== 'planning' && extensions?.some((extension) => extension.id === tab) ? (
          <ExtensionTab key={tab} listing={extensions.find((extension) => extension.id === tab)!} />
        ) : error && !board ? (
          // DEGRADE, DO NOT HIDE — applied where it had not reached yet.
          //
          // This branch used to fire on any error and REPLACE the cards with a
          // red string, throwing away a payload the client still held. One
          // outage then produced two different stories depending on which tab
          // was in front: the Delivery tab kept its rows and said they were old,
          // the Board tab showed a red message where the board used to be, with
          // no indication whether it was stale or gone.
          //
          // Now the error only takes the whole view when there is nothing to
          // degrade TO — a first load that never succeeded. With cards in hand
          // the message moves to a banner above them (below) and the board
          // stays on screen, because it remains the best information available.
          <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
            Failed to load board: {error}
          </p>
        ) : board ? (
          <>
            {/* The Board tab's half of the unified error model.
                Two banners, never merged, because they name two faults with two
                different remedies — the same split the Delivery tab already draws
                between "not reaching the server" and "the last scan failed".
                Both can be true at once: a route that started 500ing, then a
                process that died. */}
            {boardFailures > 0 && (
              <p
                role="status"
                className="mb-4 rounded-md bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
              >
                Not reaching the board server — {boardFailures}{' '}
                {boardFailures === 1 ? 'poll has' : 'polls have'} gone
                unanswered. The cards below are frozen at the last answer and
                are no longer being checked.
              </p>
            )}
            {error && boardFailures === 0 && (
              // A server that ANSWERED badly. Its cards stay: the payload in
              // hand is still the best information available, and it is the
              // half of this that used to be thrown away.
              <p className="mb-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                Last board refresh failed: {error} — showing the last successful
                one below.
              </p>
            )}
          {/* The release, read from git and the host through its own route, never from the fleet payload. */}
          <ReleaseSection passkey={passkey} />
          {lanes ? (
            <Swimlanes
              board={withEffectiveDispatch(planningBoard ?? board)}
              sprintSel={validSprintSel}
              storySel={validStorySel}
              pulse={pulse}
              planAgeSeconds={(planningBoard ?? board).planRefAgeSeconds ?? null}
              planSourceFrozen={boardUnreachable}
              onStarting={onStarting}
              onOpenPlan={onOpenPlanFile}
              onOpenStory={onOpenStory}
              onOpenSprint={onOpenSprint}
              highlight={validHighlight}
              showReleased={showReleased}
            />
          ) : (
            <BoardView
              board={withEffectiveDispatch(planningBoard ?? board)}
              sprintSel={validSprintSel}
              storySel={validStorySel}
              pulse={pulse}
              planAgeSeconds={(planningBoard ?? board).planRefAgeSeconds ?? null}
              planSourceFrozen={boardUnreachable}
              onStarting={onStarting}
              onOpenPlan={onOpenPlanFile}
              onOpenStory={onOpenStory}
              onOpenSprint={onOpenSprint}
              highlight={validHighlight}
              showReleased={showReleased}
            />
          )}
          </>
        ) : (
          <p className="text-sm text-slate-500">Loading…</p>
        )}
      </main>
      {/* The dimming, and it is placed BEFORE the modals deliberately.
          Its scrim is z-40 and `DocModal`'s shell is z-50, so a plan modal that
          is already open paints above it and stays fully usable — which is the
          intent: a modal is a layer above the board rather than part of it, and
          its content route may well fail on its own, which it already explains
          ("Failed to load plan"). Opening a NEW one is board interaction and
          stops with everything else, because the card behind the scrim can no
          longer be clicked. */}
      {dimmed && <UnreachableOverlay failures={failures} server={board?.server} />}
      {/* Exactly one overlay at a time — `onOpenStory` clears the plan,
          so these two conditions are never true together. The StoryModal
          navigates to plans in-overlay rather than opening a separate one. */}
      {openPlan && (
        <PlanModal
          card={openPlan}
          story={storyFor(openPlan.story)}
          onClose={() => setOpenPlan(null)}
          onShowInBoard={onShowInBoard}
          onOpenStory={onOpenStory}
        />
      )}
      {openStory && (
        <StoryModal
          story={openStory}
          cards={allCards}
          phases={board ? board.columns.map((c) => c.phase) : []}
          onClose={() => setOpenStory(null)}
          onShowInBoard={onShowStoryInBoard}
          onOpenSprint={onOpenSprint}
        />
      )}
      {openSprint && (
        <SprintModal
          sprint={openSprint}
          onClose={() => setOpenSprint(null)}
          planIndex={planIndex}
          onOpenPlan={(file) => {
            // `SprintModal` links only a member whose slug the index resolves
            // to a file; a file with no card gets no navigation here, so its
            // anchor falls through to the plan page.
            const card = cardForPlanFile(file);
            if (!card) return false;
            setOpenSprint(null);
            setOpenPlan(card);
            return true;
          }}
        />
      )}
    </div>
    </WriteBlock.Provider>
    </AmendReadingsContext.Provider>
    </TicketHrefContext.Provider>
  );
}
