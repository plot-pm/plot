import {
  agentItemOf,
  itemAgentsRead,
  ownership,
  placeDelivery,
  type AgentPlacementReading,
  type AgentBounds,
  type AgentRole,
  type DeliveryInput,
  type DeliveryMine,
  type DeliveryReadings,
  type MineMode,
  type Ownership,
  releaseCards,
  releaseGroup,
  releaseTargets,
  type LastRelease,
  type ReleaseGroupView,
  type ReleaseCardSprint,
  type ReleaseCarried,
  type ReleaseCardView,
  type ReleaseTarget,
  type ReleaseTicketReading,
  type Reader,
  type RoleRun,
  sprintCards,
  type CountedSlice,
  type SprintCardSprint,
  type SprintCardsView,
  type WorkItemReading,
} from '@plot-pm/domain';
import type { PersonDirectory } from '@plot-pm/domain/entities/person';
import type { SlicePrFact } from '@plot-pm/domain/entities/card-facts';
import { countedSlicesByPlan as domainCountedSlicesByPlan, type CountedPlanFacts, type PlanCountedSlice } from '@plot-pm/domain/rules/counted-slices';
import type { ReleaseHoldView } from '@plot-pm/domain/entities/release-hold-person';
import type { ReleasePrReading } from '@plot-pm/domain/rules/release-approvable';
import type { ReleaseUnbooked } from '@plot-pm/domain/rules/release-unbooked';
import type { MainRunBlockedReading } from '@plot-pm/domain/rules/main-run-blocked';
import type { ReleaseCardTagReadings, ReleaseTagsReading } from '@plot-pm/domain/rules/release-card';
import { personCommentHolds } from '@plot-pm/domain/rules/person-comment';
import { liveReviewOf } from '@plot-pm/domain/rules/live-review';
import { prHoldViewOf, type PrPersonHold } from '@plot-pm/domain/rules/pr-hold-person';
import { ticketMarkOf, ticketRecordOf } from '@plot-pm/domain/rules/sprint-ticket-record';
import type { AgentEntry, AgentRow, DraftPlan, IssueRow, ReleaseTickets, Slice, TicketSourceShape } from '../../../contract/schema.ts';
import { ownedFromCard, ownedFromRow, ownedFromTicket, plansOfTicket, rowMineOwnership, ticketMineOwnership, type PlanOwners } from './mine-filter.ts';
import { releaseReadingOf } from '../release-approve.ts';
import { sliceKeyOf } from './sections.ts';
import { needsBrief } from './row-identity.ts';
import { SLICE_LINKING_KINDS } from './slices.ts';

/** The two `## Plot Config` keys the rule reads, as the server carried them. */
export interface DeliveryConfig {
  autoReview?: boolean | undefined;
  correctionBudget?: number | undefined;
}

/** A registry entry, with the role the registry declares where it declares one. */
export type RegistryAgent = AgentEntry & { role?: AgentRole };

/**
 * The text of an agent's Agent cell on its Fleet row, and of its name in a By cell.
 * A state-file run has no registry entry and reads as its id.
 */
export const agentLabel = (id: string, entry: RegistryAgent | null): string =>
  entry?.branch || entry?.worktree || id;

export interface DeliveryMapInput {
  rows: readonly AgentRow[];
  slices: readonly Slice[];
  agents: readonly RegistryAgent[];
  drafts: readonly DraftPlan[];
  reader: Reader;
  mode: MineMode;
  config: DeliveryConfig;
  /** The tickets the server chose for the reader (`fleet.waiting.tickets`); `null` or absent where the index was not read. */
  tickets?: readonly IssueRow[] | null | undefined;
  /** How the tickets name their assignees; `null` where unknown. */
  ticketSource?: TicketSourceShape | null | undefined;
  /** The owners of the plans whose `Issue:` names each ticket, from `ticketPlanOwners`; absent reads as no plan. */
  ticketPlans?: ReadonlyMap<string, readonly PlanOwners[]> | undefined;
  /** The target releases of the selected sprints; absent where the Sprint filter is off. */
  releases?: readonly string[] | undefined;
  /** The Active sprints' `Release:` and `Start:` values; absent reads as no target release. */
  sprints?: readonly ReleaseTarget[];
  /** The issue index's `releases`, from `Fleet.releaseTickets`; absent or null reads as no ticket count. */
  releaseTickets?: ReleaseTickets | null | undefined;
  /** The reviewer, fixer, design and verify agents the server read from the state files (`fleet.roleRuns`); absent or `null` reads as none. */
  roleRuns?: readonly RoleRun[] | null | undefined;
  /** The connector's window from `fleet.machine`; absent reads as unknown, which blocks nothing. */
  rateLimit?: RateLimitReading | undefined;
  /** The run bounds from `fleet.bounds`; absent reads as no bound, so no Time left. */
  bounds?: AgentBounds | undefined;
  /** The checks page of a PR, from the Planning cards; absent or `''` where none is known. */
  checksUrlOf?: ((planFile: string, pr: number) => string) | undefined;
  /** Each slice's PR of a plan, from its Planning card's `progress.slicePrs`; absent or `undefined` where the card carries none. */
  slicePrsOf?: ((planFile: string) => readonly SlicePrFact[] | undefined) | undefined;
  /** The plan facts the counted slices read, from `countedPlanFactsOf(fleet.plans)`; absent reads as none. */
  plans?: readonly CountedPlanFacts[] | undefined;
  /** The answer of `fleet.releaseUnbooked`; absent, `'none'` or `'unaskable'` places no `unbooked` row. */
  releaseUnbooked?: ReleaseUnbooked | 'none' | 'unaskable' | undefined;
  /** The board payload's `mainRunBlocked`; absent places no `main-run-blocked` row. */
  mainRunBlocked?: MainRunBlockedReading | undefined;
  /** The release tags of `fleet.releaseTags`; absent reads as unaskable, so no release card reads released. */
  releaseTags?: ReleaseTagsReading | undefined;
  /** The person hold of a release from the board payload; absent reads as no reading, which marks no row held. */
  releaseHold?: ReleaseHoldView | undefined;
  /** The person holds of open PRs from the board payload's `prHolds`; absent reads as no reading, which marks no item held. */
  prHolds?: readonly PrPersonHold[] | undefined;
  /** Whether the server read the agent registry (`fleet.registry` present); absent reads as not read, so no item says it holds no agent. */
  registryRead?: boolean | undefined;
}

/**
 * The work item id of an unbooked release.
 *
 * @param version - the release version, `vN.N.N`.
 */
export const unbookedItemId = (version: string): string => `release-unbooked:${version}`;

/**
 * The work item id of the run main's head waits behind.
 *
 * @param runId - the CI system's id for the run.
 */
export const mainRunBlockedItemId = (runId: string): string => `main-run-blocked:${runId}`;

/** The connector's window: `exhausted` stops a loop agent, `free` and `unknown` do not. */
export type RateLimitReading = 'exhausted' | 'free' | 'unknown';

/**
 * Reads the host budget `fleet.machine` carries.
 *
 * A bucket with `remaining` 0 whose reset is not past reads exhausted. A budget
 * where no bucket states `remaining` reads `unknown`, never free.
 *
 * @param host - `fleet.machine.host`, or `null` where no connector was read.
 * @param now - the clock in milliseconds.
 */
export const rateLimitOf = (
  host: { buckets: readonly { remaining: number | null; resetAt: number | null }[] } | null | undefined,
  now: number,
): RateLimitReading => {
  const known = (host?.buckets ?? []).filter((b) => b.remaining !== null);
  if (known.length === 0) return 'unknown';
  return known.some((b) => b.remaining === 0 && (b.resetAt === null || b.resetAt > now)) ? 'exhausted' : 'free';
};

/** The gate a running loop agent waits on, from its PR's readings and the connector's window; `null` where none holds. */
const loopGateOf = (
  pr: AgentRow['pr'],
  rateLimit: RateLimitReading | undefined,
): 'rate-limit' | 'ci' | 'review' | null => {
  if (rateLimit === 'exhausted') return 'rate-limit';
  if (pr === null || pr === undefined) return null;
  const ci = ciOf(pr);
  if (ci === 'running') return 'ci';
  return ci === 'passed' && reviewOf(pr) === 'pending' ? 'review' : null;
};

/** What `placeDelivery` reads, and the payload rows each subject id stands for. */
export interface DeliveryMapping {
  readings: DeliveryReadings;
  /** The readings of every row, before the Mine mode narrows them; the five-state slice counts read these. */
  wholeReadings: DeliveryReadings;
  input: DeliveryInput;
  /** Item id → the branch rows it holds, in payload order. A draft plan holds none. */
  rowsByItem: Record<string, AgentRow[]>;
  /** `rowsByItem` before the Mine mode narrows it; absent where the mode is `all`, which narrows nothing. */
  wholeRowsByItem?: Record<string, AgentRow[]>;
  /** Item id → the Draft plan it stands for. */
  draftsByItem: Record<string, DraftPlan>;
  /** Agent id → the registry entry. */
  agentsById: Record<string, RegistryAgent>;
  /** Item id → the ticket it stands for. */
  ticketsByItem: Record<string, IssueRow>;
  /** The owed release of each `unbooked` item, by item id. */
  unbookedByItem: Record<string, ReleaseUnbooked>;
  /** The named run of each `main-run-blocked` item, by item id. */
  mainRunBlockedByItem: Record<string, MainRunBlockedReading>;
  /** Agent id → the state-file run it stands for; a registry agent is in `agentsById` instead. */
  runsById: Record<string, RoleRun>;
  /** The connector's window, as `deliveryMapping` read it. */
  rateLimit: RateLimitReading;
  /** The `People` spellings of the reader's config; absent where none is declared. */
  directory?: PersonDirectory;
  /** Who is reading, for the «Mine» rule of the Release delivery plan rows; absent reads as a reader with no login. */
  reader?: Reader;
  /** The run bounds, as `deliveryMapping` read them; absent where the payload carried none. */
  bounds: AgentBounds | undefined;
  /** The checks page of a PR; `''` where none is known. */
  checksUrlOf: (planFile: string, pr: number) => string;
  /** Each slice's PR of a plan; `undefined` where none was read. */
  slicePrsOf: (planFile: string) => readonly SlicePrFact[] | undefined;
  /** One entry per distinct target release, and the tickets the release line counts for them. */
  releases: { targets: ReleaseTarget[]; tickets: ReleaseTicketReading | null };
  /** The plan facts the counted slices read, as `deliveryMapping` was given them; `[]` where none. */
  plans: readonly CountedPlanFacts[];
  /** The person hold of a release, as the payload carried it; `null` where it carried none. */
  releaseHold: ReleaseHoldView | null;
  /** The person holds of open PRs, as the payload carried them; `[]` where it carried none. */
  prHolds: readonly PrPersonHold[];
}

/** The domain index exports a different `PrReading` from `branch-state`; this names the placement rule's. */
type PrFacts = NonNullable<WorkItemReading['pr']>;

const MINE: Record<MineMode, DeliveryMine> = { all: 'off', 'mine-and-unknown': 'mine', mine: 'strict' };

/**
 * The placement rule's Mine mode for the board's Mine mode.
 *
 * @param mode - the board's Mine mode.
 * @returns `off` for `all`, `mine` for `mine-and-unknown`, `strict` for `mine`.
 */
export const deliveryMineOf = (mode: MineMode): DeliveryMine => MINE[mode];

/** The plan state the placement rule reads; `rejected`, `superseded` and an unread state leave it unset. */
const phaseOf = (state: AgentRow['planState']): WorkItemReading['phase'] =>
  state === 'rejected' || state === 'superseded' || state === null ? undefined : state;

export const sliceItemId = (plan: string, wave: string): string => `slice:${sliceKeyOf(plan, wave)}`;
export const branchItemId = (branch: string): string => `branch:${branch}`;
export const draftItemId = (plan: string): string => `plan:${plan}`;
export const ticketItemId = (number: string): string => `ticket:${number}`;
export const agentId = (agent: AgentEntry): string =>
  `agent:${agent.session || agent.branch || agent.worktree || agent.pid}`;

/** Whether a payload row is a branch of a slice: it names a wave and is not a kind that only links to one. */
export const rowInSlice = (row: AgentRow): boolean => row.wave !== '' && !SLICE_LINKING_KINDS.has(row.kind);

/** The item id a payload row belongs to. */
export const itemIdOfRow = (row: AgentRow): string =>
  rowInSlice(row) ? sliceItemId(row.plan, row.wave) : branchItemId(row.branch);

/** A host that answers `none` reports that no check gates the PR, which is a reading; `unknown` is the host not answering. */
export const ciOf = (pr: NonNullable<AgentRow['pr']>): PrFacts['ci'] => {
  switch (pr.ciChecks) {
    case 'green':
    case 'none': return 'passed';
    case 'pending': return 'running';
    case 'failing': return 'failed';
    default: break;
  }
  if (pr.ciChecks !== undefined) return 'unread';
  switch (pr.state) {
    case 'green':
    case 'none': return 'passed';
    case 'pending': return 'running';
    case 'failing': return 'failed';
    default: return 'unread';
  }
};

export const reviewOf = (pr: NonNullable<AgentRow['pr']>): PrFacts['review'] => {
  switch (pr.plotReview) {
    case 'success': return 'passed';
    case 'failure': return 'high';
    case 'pending': return 'pending';
    case 'absent': return 'none';
    default: return 'unread';
  }
};

const hasOpenPr = (row: AgentRow): boolean =>
  row.pr !== null && row.state !== 'merged' && row.pr.state !== 'closed' && row.pr.open !== false;

const isClosedPr = (rows: readonly AgentRow[]): boolean =>
  rows.every((r) => r.pr !== null && r.state !== 'merged' && (r.pr.state === 'closed' || r.pr.open === false));

const ownershipOfRows = (rows: readonly AgentRow[], reader: Reader): Ownership => {
  const readings = rows.map((row) => ownership(ownedFromRow(row), reader));
  if (readings.includes('mine')) return 'mine';
  return readings.includes('theirs') ? 'theirs' : 'unknown';
};

/**
 * What was measured of whether a PR or branch is loose, or `undefined` where nobody asked.
 *
 * `named` is a plan or a slice naming a row. `held` is a desk on this machine, a
 * registry manifest or a running worker on the branch; a row whose desk was not
 * read and that nothing else holds leaves `held` absent. A claim commit is not a
 * hold: a claim nobody holds is what the release action gives up. `fixing` is the
 * fixer mark the server read for an open PR. `claimOnly` is the scan's `claimed`
 * state, and `claimElsewhere` a claim-only branch with no worktree on this
 * machine. A PR is asked only once the server
 * read its fixer record, so a PR whose record nobody read keeps the placement it had.
 */
const looseOf = (rows: readonly AgentRow[], manifests: ReadonlySet<string>): WorkItemReading['loose'] => {
  const first = rows[0]!;
  const named = first.plan !== '' || first.wave !== '';
  const holds =
    manifests.has(first.branch) ||
    rows.some((r) => r.worker === 'running' || r.worker === 'waiting' || r.desk === true);
  const loose: NonNullable<WorkItemReading['loose']> = { named };
  if (holds) loose.held = true;
  else if (rows.every((r) => r.desk === false)) loose.held = false;
  // `claimed` is the scan's word for a branch whose only commits beyond the default branch are claim markers.
  loose.claimOnly = rows.every((r) => r.state === 'claimed');
  if (loose.claimOnly) loose.claimElsewhere = rows.every((r) => r.worker === 'elsewhere');
  if (first.pr === null) return loose;
  // No fixer runs on a closed PR, so the server reads none; the PR's state is the answer.
  if (isClosedPr(rows)) {
    loose.closed = true;
    return loose;
  }
  const fixing = rows.find((r) => r.fixerInFlight !== undefined)?.fixerInFlight;
  if (fixing === undefined) return undefined;
  loose.fixing = fixing;
  return loose;
};

/** The facts of a row the agent join reads: its branch, and the desk its worker reading names. */
const joinRowOf = (row: AgentRow): { branch: string; desk?: string } =>
  row.workerDesk === undefined ? { branch: row.branch } : { branch: row.branch, desk: row.workerDesk };

const rowItem = (id: string, rows: readonly AgentRow[], slice: Slice | undefined, reader: Reader, held: ReadonlySet<string> = new Set(), registryRead = false, prHolds: readonly PrPersonHold[] = [], runs: readonly RoleRun[] = []): WorkItemReading => {
  const first = rows[0]!;
  const open = rows.find(hasOpenPr);
  const item: WorkItemReading = {
    id,
    kind: first.kind === 'release' ? 'release' : !rowInSlice(first) ? (first.pr ? 'pr' : 'branch') : 'slice',
    ownership: ownershipOfRows(rows, reader),
  };
  if (itemAgentsRead(registryRead, rows.map(joinRowOf))) item.agentsRead = true;
  const phase = phaseOf(first.planState);
  if (phase !== undefined) item.phase = phase;
  if (rows.some((r) => r.question !== null && r.question !== undefined)) item.blockedMarker = true;
  const merged = slice !== undefined ? slice.complete : rows.every((r) => r.state === 'merged');
  if (merged || phase === 'delivered' || phase === 'released') item.delivered = true;
  // A row the last scan never held says nothing about its stage: absent, so the rule lists it as unread.
  if (rows.every((r) => r.group === null)) return item;
  if (open !== undefined && open.pr !== null) {
    item.stage = 'pr';
    item.pr = { ci: ciOf(open.pr), review: liveReviewOf(reviewOf(open.pr), runs, open.pr.headSha, open.pr.number) };
    if (open.pr.state === 'conflicts') item.mergeConflict = true;
    if (personCommentHolds(open.pr.personComment, open.pr)) item.personComment = true;
    if (open.nobody !== undefined) item.nobody = open.nobody.cause;
    if (prHoldViewOf(prHolds, open.pr.number) !== null) item.held = true;
  } else if (rows.some((r) => r.state === 'wip' || r.state === 'claimed')) {
    item.stage = 'building';
  } else if (!merged) {
    item.stage = 'queued';
  }
  const blockedBy = rows.find((r) => r.blockedBy !== null)?.blockedBy;
  if (blockedBy) item.waitsOn = blockedBy;
  if (rows.some(needsBrief)) item.needsBrief = true;
  if (item.kind === 'pr' || item.kind === 'branch') {
    const loose = looseOf(rows, held);
    if (loose !== undefined) item.loose = loose;
  }
  return item;
};

/**
 * The target releases the Sprint filter narrows tickets to.
 *
 * Each selected sprint's `Release:`, once per distinct name, so two sprints that
 * name one release feed it once. A sprint that names none adds nothing.
 *
 * @param sprints - the active sprints.
 * @param selected - the selected sprints' slugs.
 * @returns the release names, or `undefined` where no selected sprint names one: the filter then has no release to narrow by.
 */
export const sprintReleases = (
  sprints: readonly { slug: string; release: string }[],
  selected: readonly string[],
): string[] | undefined => {
  const names = sprints.filter((s) => selected.includes(s.slug)).map((s) => s.release.trim()).filter((r) => r !== '');
  return names.length === 0 ? undefined : [...new Set(names)];
};

/**
 * One ticket reading per ticket the server chose. Under the lenient Mine mode
 * ownership combines the assignees' arm and the arms of the plans that name the
 * ticket (`ticketMineOwnership`); under every other mode it is the assignees'
 * arm alone. `planned` and `releases` are copied as the wire states them, and a
 * ticket the tracker categorises `Done` is `delivered`.
 */
const ticketItem = (
  ticket: IssueRow,
  source: TicketSourceShape | null,
  reader: Reader,
  mode: MineMode,
  plans: readonly PlanOwners[],
): WorkItemReading => {
  const assignees = { assignees: ticket.assignees ?? [] };
  const item: WorkItemReading = {
    id: ticketItemId(ticket.number),
    kind: 'ticket',
    ownership: mode === 'mine-and-unknown'
      ? ticketMineOwnership(assignees, source, plans, reader)
      : ownership(ownedFromTicket(assignees, source), reader),
  };
  if (ticket.planned === true) item.planned = true;
  if (ticket.releases !== undefined) item.releases = ticket.releases;
  if (ticket.statusCategory === 'Done') item.delivered = true;
  return item;
};

const processOf = (state: AgentEntry['state']): AgentPlacementReading['process'] => {
  switch (state) {
    case 'running':
    case 'waiting':
      return 'running';
    case 'stalled':
    case 'finished':
    case 'failed':
    case 'ended':
    case 'none':
      return 'stopped';
    default:
      return undefined;
  }
};

/** The readings of the rows and Draft plans as given, with no Mine filter. */
const mapReadings = (input: DeliveryMapInput): DeliveryMapping => {
  const rowsByItem: Record<string, AgentRow[]> = {};
  for (const row of input.rows) (rowsByItem[itemIdOfRow(row)] ??= []).push(row);

  const sliceByKey = new Map(input.slices.map((s) => [sliceKeyOf(s.plan, s.name), s]));
  const heldBranches = new Set(input.agents.map((a) => a.branch).filter((b) => b !== ''));
  const items: WorkItemReading[] = Object.entries(rowsByItem).map(([id, rows]) => {
    const first = rows[0]!;
    const slice = rowInSlice(first) ? sliceByKey.get(sliceKeyOf(first.plan, first.wave)) : undefined;
    return rowItem(id, rows, slice, input.reader, heldBranches, input.registryRead === true, input.prHolds ?? [], input.roleRuns ?? []);
  });

  const withRow = new Set(input.rows.map((r) => r.plan).filter((p) => p !== ''));
  const draftsByItem: Record<string, DraftPlan> = {};
  for (const draft of input.drafts) {
    if (withRow.has(draft.plan)) continue;
    const id = draftItemId(draft.plan);
    draftsByItem[id] = draft;
    items.push({
      id,
      kind: 'plan',
      ownership: ownership(ownedFromCard(draft), input.reader),
      phase: 'draft',
    });
  }

  const ticketsByItem: Record<string, IssueRow> = {};
  for (const ticket of input.tickets ?? []) {
    const reading = ticketItem(ticket, input.ticketSource ?? null, input.reader, input.mode, plansOfTicket(input.ticketPlans, ticket.number));
    ticketsByItem[reading.id] = ticket;
    items.push(reading);
  }

  const unbookedByItem: Record<string, ReleaseUnbooked> = {};
  const owed = input.releaseUnbooked;
  if (owed !== undefined && typeof owed === 'object') {
    const id = unbookedItemId(owed.version);
    unbookedByItem[id] = owed;
    items.push({ id, kind: 'release', ownership: 'unknown', unbooked: owed });
  }

  const mainRunBlockedByItem: Record<string, MainRunBlockedReading> = {};
  if (input.mainRunBlocked !== undefined) {
    const id = mainRunBlockedItemId(input.mainRunBlocked.run.id);
    mainRunBlockedByItem[id] = input.mainRunBlocked;
    items.push({ id, kind: 'branch', ownership: 'unknown', mainRunBlocked: input.mainRunBlocked });
  }

  const joinRows = input.rows.map((row) => ({ ...joinRowOf(row), item: itemIdOfRow(row), row }));

  const agentsById: Record<string, RegistryAgent> = {};
  const agents: AgentPlacementReading[] = [];
  // THE APPROVER HAS NO READING: no runner and no state file writes one, so a
  // registry entry that names the role produces no row rather than a guessed one.
  for (const agent of input.agents) {
    if (agent.role === 'approver') continue;
    const id = agentId(agent);
    agentsById[id] = agent;
    const startedAt = Date.parse(agent.startedAt);
    const reading: AgentPlacementReading = {
      id,
      role: agent.role ?? 'loop',
      actsOn: agentItemOf({ branch: agent.branch, desk: agent.worktree ?? '' }, joinRows) ?? (agent.branch === '' ? null : branchItemId(agent.branch)),
      blockedOn: agent.state === 'waiting' ? 'person' : null,
      startedAt: Number.isNaN(startedAt) ? null : startedAt,
    };
    // A running loop agent with an item names the gate it waits on; the reviewer
    // and the fixer are the agents that pass those gates and never wait on them.
    if (reading.blockedOn === null && reading.role === 'loop' && reading.actsOn !== null && agent.state !== 'waiting' && processOf(agent.state) === 'running') {
      const row = (agent.branch === '' ? undefined : joinRows.find((r) => r.branch === agent.branch))
        ?? joinRows.find((r) => agentItemOf({ branch: '', desk: agent.worktree ?? '' }, [r]) !== undefined);
      reading.blockedOn = loopGateOf(row?.row.pr ?? null, input.rateLimit);
    }
    const process = processOf(agent.state);
    if (process !== undefined) reading.process = process;
    agents.push(reading);
  }

  const itemOfPr = new Map<number, string>();
  for (const row of input.rows) if (row.pr !== null) itemOfPr.set(row.pr.number, itemIdOfRow(row));
  const runsById: Record<string, RoleRun> = {};
  for (const run of input.roleRuns ?? []) {
    runsById[run.id] = run;
    const actsOn = run.pr !== undefined
      ? itemOfPr.get(run.pr) ?? null
      : run.plan !== undefined && draftsByItem[draftItemId(run.plan)] !== undefined ? draftItemId(run.plan) : null;
    // The source is a live run, so its process is running; no source says it waits.
    // A run a pass recorded as stopped or failed has no process: it blocks on a person.
    agents.push(run.stopped === undefined
      ? { id: run.id, role: run.role, actsOn, blockedOn: null, process: 'running', startedAt: run.startedAt }
      : { id: run.id, role: run.role, actsOn, blockedOn: 'person', process: 'stopped', startedAt: run.startedAt });
  }

  return {
    readings: { items, agents },
    wholeReadings: { items, agents },
    input: {
      mine: MINE[input.mode],
      ...(input.releases === undefined ? {} : { releases: input.releases }),
      // A key the payload did not carry stays absent. The rule types both as
      // required, so the cast is the one place the mapper cannot say so.
      ...input.config,
    } as DeliveryInput,
    ...(input.reader.directory === undefined ? {} : { directory: input.reader.directory }),
    reader: input.reader,
    rowsByItem,
    draftsByItem,
    agentsById,
    ticketsByItem,
    unbookedByItem,
    mainRunBlockedByItem,
    runsById,
    rateLimit: input.rateLimit ?? 'unknown',
    bounds: input.bounds,
    checksUrlOf: input.checksUrlOf ?? (() => ''),
    slicePrsOf: input.slicePrsOf ?? (() => undefined),
    plans: input.plans ?? [],
    releaseHold: input.releaseHold ?? null,
    prHolds: input.prHolds ?? [],
    releases: {
      targets: releaseTargets(input.sprints ?? []),
      tickets: input.releaseTickets == null ? null : input.releaseTickets,
    },
  };
};

/**
 * Maps what the Delivery tab's payload carries to the readings `placeDelivery`
 * takes, with the Mine mode applied to the rows and Draft plans.
 *
 * `input.rows` and `input.drafts` are the payload's, not filtered by Mine. The
 * mode `all` keeps every row. `mine-and-unknown` drops a row or Draft plan that
 * is `'theirs'`, where a row's answer combines its PR arm and its plan's arm
 * (`rowMineOwnership`) and a ticket's combines its assignees and the plans that
 * name it. `mine` reads a row's single arm (`ownedFromRow`) and also drops one whose owner is `'unknown'`, except where
 * `placeDelivery`, given every row, puts its item under You. So You lists the
 * same items in every Mine mode, and the mode narrows Work items only.
 *
 * One work item per slice (rows sharing a plan and a slice name), one per
 * branch row that names no slice, and one per Draft plan that has no row. One
 * agent per registry entry. The mapper copies facts the payload states and
 * leaves every other field absent: a row with no CI reading carries `ci:
 * 'unread'`, an entry whose process nobody read carries no `process`. It sets
 * no `gateUnpassable`, `approvalOwed`, `testOwed` or `corrections`, because the
 * payload does not state them.
 *
 * @param input - the payload's rows, slices, registry entries and Draft plans, the reader and Mine mode, and the config keys.
 * @returns the readings and input for `placeDelivery`, with the lookups the tab renders from.
 */
export const deliveryMapping = (input: DeliveryMapInput): DeliveryMapping => {
  const whole = mapReadings(input);
  if (input.mode === 'all') return whole;
  const you = new Set(
    placeDelivery(whole.readings, whole.input).items.filter((p) => p.section === 'you').map((p) => p.id),
  );
  const keeps = (id: string, o: Ownership): boolean => o === 'mine' || (o === 'unknown' && (input.mode === 'mine-and-unknown' || you.has(id)));
  const rowOwnership = (r: AgentRow): Ownership =>
    input.mode === 'mine-and-unknown' ? rowMineOwnership(r, input.reader) : ownership(ownedFromRow(r), input.reader);
  const narrowed = mapReadings({
    ...input,
    rows: input.rows.filter((r) => keeps(itemIdOfRow(r), rowOwnership(r))),
    drafts: input.drafts.filter((d) => keeps(draftItemId(d.plan), ownership(ownedFromCard(d), input.reader))),
  });
  return { ...narrowed, wholeReadings: whole.readings, wholeRowsByItem: whole.rowsByItem };
};

/**
 * The mark a ticket row shows where a sprint opened the ticket.
 *
 * Asks {@link ticketRecordOf} of each sprint file's text in turn. A ticket no
 * sprint recorded gets `null`, never a "not by sprint" text: the absence of a
 * record says nothing about who opened the ticket.
 *
 * @param sprintTexts - the whole text of each sprint file the board has read.
 * @param ticket - the ticket's identifier, as the issue index spells it.
 * @returns the mark wording, or `null` where the row shows no mark.
 */
export const ticketMarkFor = (sprintTexts: readonly string[], ticket: string): string | null => {
  for (const text of sprintTexts) {
    const mark = ticketMarkOf(ticketRecordOf(text, ticket));
    if (mark !== null) return mark;
  }
  return null;
};

/**
 * The plan facts the counted slices read, from the `/api/fleet` plan index.
 *
 * One entry per plan that carries both `phase` and `type`. `sliceIds` holds the
 * work item id of each slice name in `slices`, and `planId` the plan's id with
 * an empty slice name. An entry with no `phase` or no `type` yields nothing, so
 * the plan keeps whatever the payload read for it.
 *
 * @param plans - `fleet.plans`, keyed by slug; absent reads as none.
 * @returns the plan facts, in the index's key order.
 */
export const countedPlanFactsOf = (
  plans: Readonly<Record<string, { phase?: string | undefined; type?: string | undefined; slices?: readonly string[] | undefined }>> | undefined,
): CountedPlanFacts[] =>
  Object.entries(plans ?? {}).flatMap(([plan, entry]) =>
    entry.phase === undefined || entry.type === undefined
      ? []
      : [{
          plan,
          phase: entry.phase,
          type: entry.type,
          sliceIds: (entry.slices ?? []).map((s) => sliceItemId(plan, s)),
          planId: sliceItemId(plan, ''),
        }]);

/**
 * The counted slices per plan, read from the slice items of one set of readings.
 *
 * A slice item's id is `slice:<plan>\0<wave>` (`sliceItemId`), so the plan is the
 * part before the NUL. Every plan the payload read a row or a Draft card for has
 * an entry, `[]` where it holds no slice item: a Draft plan is split into
 * branches only after approval. A plan the payload read nothing for has no
 * entry: its merge answer is unread. The domain's `countedSlicesByPlan` decides
 * the entries from these readings and `input.plans`; absent reads as no plan facts.
 *
 * @param items - the work items of one set of readings.
 * @param input - the rows and Draft plans the readings were mapped from, and the plan facts.
 */
export const countedSlicesByPlan = (
  items: readonly WorkItemReading[],
  input: Pick<DeliveryMapInput, 'rows' | 'drafts'> & { readonly plans?: readonly CountedPlanFacts[] } = { rows: [], drafts: [] },
): Map<string, CountedSlice[]> =>
  domainCountedSlicesByPlan({
    seen: [...input.rows.map((r) => r.plan), ...input.drafts.map((d) => d.plan)],
    slices: items
      .filter((item) => item.id.startsWith('slice:'))
      .map((item): PlanCountedSlice => ({
        plan: item.id.slice('slice:'.length).split('\0')[0]!,
        id: item.id,
        merge: item.delivered === true ? 'merged' : 'open',
      })),
    plans: input.plans ?? [],
  });

/**
 * The sprint card's view, read from every row the payload carries.
 *
 * Maps `input` in mode `all`, so the Mine mode does not narrow the readings,
 * and hands the slices per plan to `sprintCards`. The caller passes the
 * payload's rows before the Sprint filter, so an unselected sprint keeps its
 * reading.
 *
 * @param sprints - the Active sprints.
 * @param reader - who is reading.
 * @param input - the payload's rows, unfiltered by the Sprint filter, and the rest of the Delivery tab's mapping input.
 * @returns the cards of the sprints the reader owns.
 */
export const sprintCardViewOf = (
  sprints: readonly SprintCardSprint[],
  reader: Reader,
  input: DeliveryMapInput,
): SprintCardsView => {
  const whole = deliveryMapping({ ...input, mode: 'all' });
  return sprintCards(sprints, reader, countedSlicesByPlan(whole.readings.items, input), whole.readings, whole.input);
};

/** A release work item a release PR row stands for; an unbooked release's item carries no release PR. */
const isReleasePrItem = (item: WorkItemReading): boolean => item.kind === 'release' && item.unbooked === undefined;

/** The tag readings a release card reads, from the mapping input. */
const tagReadingsOf = (input: DeliveryMapInput): ReleaseCardTagReadings => ({ tags: input.releaseTags ?? 'unaskable', unbooked: input.releaseUnbooked });

/** The release cards, and the first row of each release work item the cards bind or show. */
export interface ReleaseCardsOf {
  cards: ReleaseCardView[];
  /** By work item id. */
  rows: Record<string, AgentRow>;
}

/**
 * The Delivery tab header's release cards, read from every row the payload carries.
 *
 * Maps `input` in mode `all`, as `sprintCardViewOf` does, so the cards and their
 * bars are the same for every reader and every Mine mode. A release row is a work
 * item of kind `release`; its version and PR number come from its first row.
 *
 * @param sprints - the Active sprints.
 * @param directory - the declared `People` spellings; absent reads as none.
 * @param input - the payload's rows, unfiltered by the Sprint filter, and the rest of the Delivery tab's mapping input.
 * @param carried - the Release delivery section's plans and counted slices (`DeliveryView.releaseCarried`), which a card no Active sprint names counts.
 * @returns the cards, in `releaseCards` order, and the rows they name.
 */
export const releaseCardsOf = (
  sprints: readonly ReleaseCardSprint[],
  directory: PersonDirectory | undefined,
  input: DeliveryMapInput,
  carried?: ReleaseCarried,
): ReleaseCardsOf => {
  const whole = deliveryMapping({ ...input, mode: 'all' });
  const rows: Record<string, AgentRow> = {};
  const readings = whole.readings.items.filter(isReleasePrItem).map((item) => {
    const row = whole.rowsByItem[item.id]?.[0];
    if (row !== undefined) rows[item.id] = row;
    return { id: item.id, version: row?.version ?? '', pr: row?.pr?.number ?? null };
  });
  const cards = releaseCards(sprints, readings, directory ?? {}, countedSlicesByPlan(whole.readings.items, input), whole.readings, whole.input, carried, tagReadingsOf(input));
  return { cards, rows };
};

/** The Release group, the release rows it binds, and each bound row's PR reading. */
export interface ReleaseGroupOf {
  group: ReleaseGroupView;
  /** By work item id. */
  rows: Record<string, AgentRow>;
  /** Each release row's PR reading, by work item id, for `releaseStatusLine`. */
  prReading: Record<string, ReleasePrReading | null>;
  /** The person hold of a release; `null` or absent where the payload carried none. */
  hold?: ReleaseHoldView | null;
}

/**
 * The Delivery tab header's Release group over the sprints in scope, read from every row the payload carries.
 *
 * Maps `input` in mode `all`, as `releaseCardsOf` does, so the group ignores the Mine mode. The
 * unknown-owner warnings are `sprintCards`' over the same sprints.
 *
 * @param scope - the scope kind and its sprints: every Active sprint for `release`, the reader's selected ones for `my-sprint`.
 * @param reader - who is reading.
 * @param input - the payload's rows, unfiltered by the Sprint filter, and the rest of the Delivery tab's mapping input.
 * @param carried - the Release delivery section's plans and counted slices (`DeliveryView.releaseCarried`).
 * @param last - the payload's `lastRelease`.
 * @returns the group, its rows and their PR readings.
 */
export const releaseGroupOf = (
  scope: { kind: 'release' | 'my-sprint'; sprints: readonly (ReleaseCardSprint & SprintCardSprint)[] },
  reader: Reader,
  input: DeliveryMapInput,
  carried: ReleaseCarried | undefined,
  last: LastRelease | null,
): ReleaseGroupOf => {
  const whole = deliveryMapping({ ...input, mode: 'all' });
  const rows: Record<string, AgentRow> = {};
  const prReading: Record<string, ReleasePrReading | null> = {};
  const readings = whole.readings.items.filter(isReleasePrItem).map((item) => {
    const row = whole.rowsByItem[item.id]?.[0];
    if (row !== undefined) rows[item.id] = row;
    prReading[item.id] = releaseReadingOf(row?.pr ?? null);
    return { id: item.id, version: row?.version ?? '', pr: row?.pr?.number ?? null };
  });
  const directory = reader.directory ?? {};
  const slicesByPlan = countedSlicesByPlan(whole.readings.items, input);
  const group = releaseGroup({
    scope: scope.kind,
    sprints: scope.sprints,
    cards: releaseCards(scope.sprints, readings, directory, slicesByPlan, whole.readings, whole.input, carried, tagReadingsOf(input)),
    rows: readings,
    directory,
    slicesByPlan,
    readings: whole.readings,
    input: whole.input,
    unknownOwners: sprintCards(scope.sprints, reader, slicesByPlan, whole.readings, whole.input).unknownOwners,
    lastRelease: last,
  });
  return { group, rows, prReading, hold: input.releaseHold ?? null };
};
