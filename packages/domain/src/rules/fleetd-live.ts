import type { FleetdHeartbeat, FleetdLoop } from '../entities/fleetd-heartbeat.ts';
import { pulseWanted } from './board-watch.ts';
import { missedBeatsTolerance } from './channel.ts';
import type { ReaderVerdict } from './reader-election.ts';
import type { SnapshotLink } from './snapshot-link.ts';

/** What the board knows when it decides whether to start this machine's PR reader. */
export interface ReaderWatchReading {
  /** Event streams held open on `GET /api/events`. */
  clients: number;
  /** The board's verdict over the reader lock. */
  verdict: ReaderVerdict;
  /** Whether a fresh `fleetd` heartbeat exists under the lock. */
  fleetdLive: boolean;
}

/**
 * Whether the board starts this machine's `plot-pr-reader.mjs`.
 *
 * The board starts the reader only while an event stream is attached, the lock
 * elects, and no live `fleetd` heartbeat already reads PRs. A plain request
 * with no stream attached starts no reader.
 *
 * @param reading the attached streams, the lock verdict and the fleetd heartbeat
 * @returns true when the board starts the reader
 */
export const readerWanted = ({ clients, verdict, fleetdLive }: ReaderWatchReading): boolean =>
  pulseWanted({ clients }) && verdict === 'elect' && !fleetdLive;

/** What the board knows about fleetd's channel when it picks where its view comes from. */
export interface BoardSourceReading {
  /** Event streams held open on `GET /api/events`. */
  clients: number;
  /** The `fleetdLiveness` answer for the heartbeat under the reader lock. */
  fleetd: 'live' | 'stale' | 'absent';
  /** Whether the heartbeat's observer stamp is fresh (`observerFresh`). */
  observerFresh: boolean;
  /**
   * The board's channel to fleetd: `current` holds a snapshot of this
   * protocol and generation, `mismatch` speaks another protocol, `resyncing`
   * waits for a full snapshot, and `none` holds no snapshot.
   */
  channel: 'current' | 'mismatch' | 'resyncing' | 'none';
}

/**
 * Where the board's view comes from: fleetd's snapshot, the board's own reads,
 * nowhere, or the last view held while a live fleetd speaks another protocol.
 */
export type BoardSource = 'snapshot' | 'own' | 'idle' | 'held';

/**
 * Picks the source of the board's view.
 *
 * @param reading the attached streams, fleetd's liveness and the channel state
 * @returns `held` while fleetd is `live` and the channel is `mismatch`, with or
 *   without a stream attached; `idle` with no stream attached; `snapshot` while
 *   fleetd is `live`, its observer is fresh and the channel is `current`; `own`
 *   otherwise
 */
export const boardSource = (reading: BoardSourceReading): BoardSource => {
  if (reading.fleetd === 'live' && reading.channel === 'mismatch') return 'held';
  if (!pulseWanted(reading)) return 'idle';
  return reading.fleetd === 'live' && reading.observerFresh && reading.channel === 'current' ? 'snapshot' : 'own';
};

/** What the board reads when it picks its source on one beat. */
export interface BoardSourceFacts {
  /** Event streams held open on `GET /api/events`. */
  clients: number;
  /** fleetd's heartbeat, or null where there is none to read. */
  heartbeat: FleetdHeartbeat | null;
  /** The hub's snapshot link, or undefined where the board has no hub. */
  link: SnapshotLink | undefined;
  /** The current time, epoch milliseconds. */
  now: number;
}

/**
 * The channel state `boardSource` reads, from the hub's snapshot link.
 *
 * @param link - the hub's snapshot link, or undefined where the board has no hub.
 * @returns `none` for no hub and for an `absent` link; the link's state otherwise.
 */
export const boardChannelOf = (link: SnapshotLink | undefined): BoardSourceReading['channel'] =>
  link === undefined || link.state === 'absent' ? 'none' : link.state;

/**
 * Picks the source of the board's view from the heartbeat and the snapshot link.
 *
 * @param facts - the attached streams, the heartbeat, the link and the clock.
 * @returns `boardSource` over `fleetdLiveness`, `observerFresh` and `boardChannelOf`.
 */
export const boardSourceOf = ({ clients, heartbeat, link, now }: BoardSourceFacts): BoardSource =>
  boardSource({
    clients,
    fleetd: fleetdLiveness(heartbeat, now),
    observerFresh: heartbeat !== null && observerFresh(heartbeat, now),
    channel: boardChannelOf(link),
  });

/** The command that reloads fleetd on the current bundle and signals no agent. */
export const FLEETD_RESTART_COMMAND = 'skills/plot/scripts/plot-fleetctl.sh --restart';

/**
 * The page's note for a board that holds its view because fleetd speaks
 * another snapshot protocol.
 *
 * @param source - where the board's last refresh took its view from, or null before the first.
 * @param link - the hub's snapshot link, or undefined where the board has no hub.
 * @returns null unless `source` is `held` and `link` is `mismatch`; otherwise
 *   one sentence naming both protocols and {@link FLEETD_RESTART_COMMAND}.
 */
export const heldViewNote = (source: BoardSource | null, link: SnapshotLink | undefined): string | null => {
  if (source !== 'held' || link === undefined || link.state !== 'mismatch') return null;
  const theirs = link.theirs === undefined
    ? 'fleetd refused this board\'s snapshot request'
    : `fleetd speaks snapshot protocol ${link.theirs}`;
  return `This board speaks snapshot protocol ${link.ours} and ${theirs}, so the board reads nothing for itself and shows fleetd's last bridge. `
    + `Run \`${FLEETD_RESTART_COMMAND}\` to load the current bundle into fleetd; it signals no agent.`;
};

/** How often fleetd writes its heartbeat, in milliseconds: the fleet's 5 s beat. */
export const FLEETD_HEARTBEAT_MS = 5_000;

/** Whether fleetd's heartbeat reads as alive, late or missing. */
export type FleetdLiveness = 'live' | 'stale' | 'absent';

/**
 * How long each loop may go without completing a pass before it reads late.
 *
 * `scan` is twice the scan budget (`FLEET_SCAN_BUDGET_MS`, 90 s). `tick` is
 * five of its default 60 s intervals. `pr-reader` and `issue-reader` allow ten
 * minutes, because their gates back off after a host refusal.
 */
export const FLEETD_LOOP_BOUND_MS: Readonly<Record<FleetdLoop, number>> = {
  tick: 300_000,
  scan: 180_000,
  'pr-reader': 600_000,
  'issue-reader': 600_000,
};

/**
 * Reads whether fleetd is alive from its heartbeat.
 *
 * `live` while the heartbeat is at most three beats old. A heartbeat dated
 * after `now` reads `stale`, because a clock that moved backwards or a copied
 * checkout proves nothing about this process.
 *
 * @param heartbeat - the heartbeat read, or null where there is none.
 * @param now - the current time, epoch milliseconds.
 * @returns `absent` for no heartbeat, `live` for a recent one, `stale` otherwise.
 */
export const fleetdLiveness = (heartbeat: FleetdHeartbeat | null, now: number): FleetdLiveness => {
  if (heartbeat === null) return 'absent';
  const age = now - heartbeat.beatAt;
  return age >= 0 && age <= missedBeatsTolerance(2 * FLEETD_HEARTBEAT_MS) ? 'live' : 'stale';
};

/**
 * Reads whether every loop fleetd runs completed a pass within its own bound.
 *
 * A fresh `beatAt` proves the timer runs and nothing else; this answers the
 * wedged loop under a healthy timer. A loop that has not yet passed is judged
 * from `startedAt`. A loop absent from the heartbeat is not run and not judged.
 *
 * @param heartbeat - the heartbeat read.
 * @param now - the current time, epoch milliseconds.
 * @returns true when no loop is late.
 */
export const observerFresh = (heartbeat: FleetdHeartbeat, now: number): boolean =>
  lateLoops(heartbeat, now).length === 0;

/**
 * Reads whether fleetd is alive and its PR loop is not late.
 *
 * @param heartbeat - the heartbeat read, or null where there is none.
 * @param now - the current time, epoch milliseconds.
 * @returns true when the heartbeat reads `live` and `pr-reader` is not in {@link lateLoops}.
 */
export const fleetdReadsPrs = (heartbeat: FleetdHeartbeat | null, now: number): boolean =>
  heartbeat !== null && fleetdLiveness(heartbeat, now) === 'live' && !lateLoops(heartbeat, now).includes('pr-reader');

/**
 * Reads whether fleetd is alive and its issue loop is not late.
 *
 * A loop absent from the heartbeat is not run and not judged, as in {@link fleetdReadsPrs}.
 * A late `tick` or `scan` loop does not count: the issue index is written by `issue-reader` alone.
 *
 * @param heartbeat - the heartbeat read, or null where there is none.
 * @param now - the current time, epoch milliseconds.
 * @returns true when the heartbeat reads `live` and `issue-reader` is not in {@link lateLoops}.
 */
export const fleetdReadsIssues = (heartbeat: FleetdHeartbeat | null, now: number): boolean =>
  heartbeat !== null && fleetdLiveness(heartbeat, now) === 'live' && !lateLoops(heartbeat, now).includes('issue-reader');

/** The loops whose lateness is the heartbeat's age: a quiet fleetd runs no pass for them. */
const BY_BEAT: readonly FleetdLoop[] = ['tick', 'scan'];

/**
 * Names the loops that are late.
 *
 * `scan` and `tick` are late when `beatAt` is at least the loop's bound old, not
 * when the last finished pass is: a scan that starts only on a trigger leaves
 * no pass on a quiet repository. `pr-reader` and `issue-reader` are late when
 * their last pass is older than the bound.
 *
 * @param heartbeat - the heartbeat read.
 * @param now - the current time, epoch milliseconds.
 * @returns the late loops, in `tick`, `scan`, `pr-reader`, `issue-reader` order.
 */
export const lateLoops = (heartbeat: FleetdHeartbeat, now: number): FleetdLoop[] =>
  (Object.keys(FLEETD_LOOP_BOUND_MS) as FleetdLoop[]).filter((loop) => {
    const pass = heartbeat.loops[loop];
    if (pass === undefined) return false;
    const since = BY_BEAT.includes(loop) ? heartbeat.beatAt : (pass.lastPassAt ?? heartbeat.startedAt);
    return now - since >= FLEETD_LOOP_BOUND_MS[loop];
  });

/**
 * Reads whether fleetd vouches for a bridge as its latest write.
 *
 * True while the heartbeat reads `live`, its `scan` loop is not late and its
 * `bridgeAt` equals the bridge's `at`. An idle repository writes no new bridge, so the bridge ages
 * while fleetd is healthy; the heartbeat's `bridgeAt` names the one bridge
 * fleetd still stands behind. A heartbeat naming another bridge, or none,
 * vouches for nothing.
 *
 * @param bridge - the bridge read, by its `at` in epoch milliseconds.
 * @param heartbeat - the heartbeat read, or null where there is none.
 * @param now - the current time, epoch milliseconds.
 * @returns true when fleetd is live, its scan is on time and it names this bridge.
 */
export const bridgeVouched = (bridge: { at: number }, heartbeat: FleetdHeartbeat | null, now: number): boolean =>
  heartbeat !== null &&
  fleetdLiveness(heartbeat, now) === 'live' &&
  !lateLoops(heartbeat, now).includes('scan') &&
  heartbeat.bridgeAt === bridge.at;

/**
 * The sentence the board shows while a live fleetd leaves the scan to it
 * because a loop is late.
 *
 * @param loops - the late loops, from {@link lateLoops}.
 * @returns the note, or null where no loop is late.
 */
export const lateLoopNote = (loops: readonly FleetdLoop[]): string | null =>
  loops.length === 0 ? null : `the fleet is beating but its ${loops.join(', ')} loop has not completed a pass in time; the board scans in its place`;
