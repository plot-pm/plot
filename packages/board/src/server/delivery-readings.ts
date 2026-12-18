import type { FleetReading, IssueAnswer, Landed, IssueIndexRow, PersonDirectory, TicketPlan, TicketSource } from '@plot-pm/domain';
import type { ReleaseHoldView } from '@plot-pm/domain/entities/release-hold-person';
import type { EditHold } from '@plot-pm/domain/rules/edit-hold';
import type { PrRecord } from '@plot-pm/domain/rules/pr-maps';
import type { BoardInputs } from '@plot-pm/domain/workflows/board-inputs';
import type { BuildBoardOptions } from './board.ts';
import type { Fleet } from '../contract/schema.ts';
import type { FleetStateQuery } from './controllers/board-state.ts';

/** What `ticketLane` needs beyond the rows themselves, read from the cache without a new tracker call. */
export interface TicketLaneData {
  /** The open rows the last read left, unfiltered. */
  readonly open: readonly IssueIndexRow[];
  /** The closed rows of the last `ISSUE_INDEX_CLOSED_DAYS` days, unfiltered. */
  readonly closed: readonly IssueIndexRow[];
  /** The plans naming each issue key, or null where the plans could not be read. */
  readonly plans: ReadonlyMap<string, readonly TicketPlan[]> | null;
  /** Whether the connector's `statusCategory` is stated rather than derived — true only for Jira. */
  readonly categoryStated: boolean;
  /** How this repository's issue source writes assignees, or null where it cannot be determined. */
  readonly ticketSource: TicketSource | null;
  /** The declared `People` spellings. */
  readonly directory: PersonDirectory;
}

/** The tracker reading the Discovery tab shows beside its ticket lanes. */
export interface IssueReading {
  issueAnswer: IssueAnswer | null;
  issueAbsence: string | null;
  issueError: string | null;
}

/** An action's availability on this server's binding. */
export interface Availability {
  available: boolean;
  reason: string;
}

/** The Delivery actions a board payload names, each answered for one binding. */
export interface DeliveryAvailability {
  continue: Availability;
  restart: Availability;
  reslice: Availability;
  drop: Availability;
}

/**
 * The fleet's readings that kept board code reads.
 *
 * The Delivery tab registers the one provider through {@link registerDeliveryReadings}.
 * Kept code reads through {@link deliveryReadings} and imports no module of the
 * Delivery tab. With no provider registered, every reading answers as a board
 * with no fleet: no pulse, no PR map, no snapshot and no Delivery view.
 */
export interface DeliveryReadings {
  /** The open and merged PRs by number, or null before the first read. */
  prsByNumber(opts: BuildBoardOptions): ReadonlyMap<number, PrRecord> | null;
  /** The host's branch-page prefix, or `''` where unknown. */
  branchUrlBase(opts: BuildBoardOptions): string;
  /** The host's issue-page prefix where the git host answers the issues, or `''`. */
  issueUrlBase(opts: BuildBoardOptions, declaredTracker: string | null): string;
  /** The live pulse, or null on a cold cache. */
  pulse(opts: BuildBoardOptions): FleetReading | null;
  /** Whether the live pulse came from a finished scan. */
  pulseComplete(opts: BuildBoardOptions): boolean;
  /** The last finished scan's pulse, or null. */
  lastCompletePulse(opts: BuildBoardOptions): FleetReading | null;
  /** Records the issue keys the plan cards name as refuted, for the fleet payload. */
  recordRefutedIssues(opts: BuildBoardOptions, keys: Iterable<string>): void;
  /** Whether the dispatcher left a log for the plan `slug`. */
  dispatchLogExists(repoRoot: string, slug: string): boolean;
  /** The person hold of a release, or undefined where none holds or nothing reads. */
  releaseHoldView(opts: BuildBoardOptions, checksWaitMs: number): Promise<ReleaseHoldView | undefined>;
  /** The edit holds of this machine's desks, or undefined where they cannot be read. */
  editHolds(opts: BuildBoardOptions): Promise<Extract<EditHold, { holds: true }>[] | undefined>;
  /** The age of the plan ref the fleet cache read, in seconds; null where unknown, undefined with no fleet. */
  planRefAgeSeconds(opts: BuildBoardOptions): number | null | undefined;
  /** The ticket rows and readings the Discovery lanes group, or null where no issue cache exists. */
  ticketLaneData(opts: BuildBoardOptions): Promise<TicketLaneData | null>;
  /** The closed rows `GET /api/issues/closed` kept, or null. */
  keptClosedRows(opts: BuildBoardOptions): readonly IssueIndexRow[] | null;
  /** The tracker's answer, its absence sentence and its failure text. */
  issueReading(opts: BuildBoardOptions): IssueReading;
  /** The board's plan-card inputs from fleetd's snapshot and the snapshot's key, or null. */
  boardInputs(opts: BuildBoardOptions): Promise<{ key: string; inputs: BoardInputs } | null>;
  /** The Delivery actions' availability on the binding `host`. */
  availability(host: string): DeliveryAvailability;
  /** The fleet's row-shaped view of the estate, from the query's source where it answers one. */
  fleetState(query: FleetStateQuery): Promise<Fleet>;
  /**
   * Whether every non-deferred slice of each plan merged, as the host answers
   * it, keyed by plan file. The board reads it only where no pulse is
   * registered; a plan the map does not name reads `unknown`.
   */
  hostLanded(opts: BuildBoardOptions, plans: readonly HostLandedPlan[]): Promise<ReadonlyMap<string, Landed>>;
}

/** A plan whose slices {@link DeliveryReadings.hostLanded} asks the host about. */
export interface HostLandedPlan {
  readonly slug: string;
  /** The plan file, as the card's plan meta names it. */
  readonly file: string;
}

/** The readings of a board with no fleet. `fleetState` throws, because no row can be read. */
export const NO_DELIVERY_READINGS: DeliveryReadings = {
  prsByNumber: () => null,
  branchUrlBase: () => '',
  issueUrlBase: () => '',
  pulse: () => null,
  pulseComplete: () => false,
  lastCompletePulse: () => null,
  recordRefutedIssues: () => undefined,
  dispatchLogExists: () => false,
  releaseHoldView: async () => undefined,
  editHolds: async () => undefined,
  planRefAgeSeconds: () => undefined,
  ticketLaneData: async () => null,
  keptClosedRows: () => null,
  issueReading: () => ({ issueAnswer: null, issueAbsence: null, issueError: null }),
  boardInputs: async () => null,
  availability: () => {
    const absent = { available: false, reason: '' };
    return { continue: absent, restart: absent, reslice: absent, drop: absent };
  },
  fleetState: async () => {
    throw new Error('no fleet: this process registered no Delivery readings');
  },
  hostLanded: async () => new Map(),
};

let registered: DeliveryReadings | null = null;

/**
 * Records the provider of the fleet's readings. A second registration replaces the first.
 *
 * @param provider - the readings, or null to remove the provider.
 */
export const registerDeliveryReadings = (provider: DeliveryReadings | null): void => {
  registered = provider;
};

/**
 * Whether a provider answers the pulse.
 *
 * @param readings - the readings to ask.
 * @returns false where the provider keeps the pulse of {@link NO_DELIVERY_READINGS}.
 */
export const pulseRegistered = (readings: DeliveryReadings): boolean => readings.pulse !== NO_DELIVERY_READINGS.pulse;

/** Whether a provider is registered. */
export const deliveryReadingsRegistered = (): boolean => registered !== null;

/**
 * The fleet's readings for kept board code.
 *
 * @returns the registered provider, or {@link NO_DELIVERY_READINGS} where none is registered.
 */
export const deliveryReadings = (): DeliveryReadings => registered ?? NO_DELIVERY_READINGS;
