import type http from 'node:http';
import type { ChannelLink, ChannelMessage, Finding } from '@plot-pm/domain';
import { absorb, ruleEventWindow, SERVER_EVENT_WINDOW_MS, type EventWindow } from '@plot-pm/domain';
import { subscribe, subscribeSnapshot, type Subscribed } from '@plot-pm/domain/adapters/channel/channel-client';
import type { SnapshotLink } from '@plot-pm/domain/rules/snapshot-link';
import { FLEETD_RESTART_COMMAND } from '@plot-pm/domain/rules/board-watch';
import type { HeldSnapshot } from '@plot-pm/domain/rules/snapshot-sync';

/**
 * The board's one subscription to the channel, and the SSE fan-out behind
 * `GET /api/events`.
 *
 * The server is a reader: it never publishes, never calls `seen` and never
 * writes to the channel. An event tells the page that something changed; the page
 * refetches `/api/board` and renders that answer, so the event body is for a log
 * or a test and the page ignores it.
 */

/** First reconnect delay and its cap, in milliseconds. */
export const RECONNECT_START_MS = 2_000;
export const RECONNECT_CAP_MS = 30_000;

export interface EventHubOptions {
  /**
   * The channel's socket path, or `null` where no path may be connected to:
   * the hub then subscribes to nothing and every stream stays silent.
   */
  address: string | null;
  /** Records a transition (connected, lost); called once per transition, not per attempt. */
  log?: (line: string) => void;
  /** Milliseconds clock; defaults to `Date.now`. */
  now?: () => number;
  /** The least gap between two events sent; defaults to {@link SERVER_EVENT_WINDOW_MS}. */
  windowMs?: number;
  /** First reconnect delay; defaults to {@link RECONNECT_START_MS}. */
  reconnectStartMs?: number;
  /** Reconnect delay cap; defaults to {@link RECONNECT_CAP_MS}. */
  reconnectCapMs?: number;
  /**
   * Receives the number of held streams after every attach and every detach,
   * and 0 when `close` ends streams that were held.
   */
  onClients?: (count: number) => void;
  /**
   * Called once each time the held copy of fleetd's snapshot moves to a new
   * generation or epoch. Where it answers true, the hub sends one event to the
   * attached streams, through the same window as a finding.
   */
  onSnapshot?: () => boolean;
}

export interface EventHub {
  /** Hold `res` open as an event stream until the client goes away. */
  attach(req: http.IncomingMessage, res: http.ServerResponse): void;
  /** Whether the subscription is up, down, or has not tried yet. */
  link(): ChannelLink;
  /** Number of streams currently held. */
  clients(): number;
  /**
   * Where the hub's copy of fleetd's snapshot stands: `current`, `resyncing`,
   * `mismatch` (with both protocol versions) or `absent`. The board serves
   * from the copy only while it is `current`; otherwise it reads for itself.
   */
  snapshotLink(): SnapshotLink;
  /** The copy of fleetd's snapshot, or `undefined` before the first one arrives. */
  snapshot(): HeldSnapshot | undefined;
  /**
   * The findings the channel holds, as the subscription last delivered them:
   * the welcome's `current`, and each later finding replaces the one with its key.
   * `null` while the subscription is not up.
   */
  findings(): readonly Finding[] | null;
  /** Stop the subscription and end every stream. */
  close(): void;
}

/** The snapshot reader of a hub with no socket path: it holds nothing and reads `absent`. */
const absentReader: Pick<ReturnType<typeof subscribeSnapshot>, 'held' | 'link' | 'close'> = {
  held: () => undefined,
  link: () => ({ state: 'absent' }),
  close: () => undefined,
};

/**
 * Subscribe once and serve every attached response from that subscription.
 *
 * A missing channel is the normal case: the subscription retries with a doubling
 * delay and never throws into a request. Any end of an `everything` subscription
 * means reconnect, whatever the reason.
 */
export const startEventHub = (options: EventHubOptions): EventHub => {
  const now = options.now ?? Date.now;
  const windowMs = options.windowMs ?? SERVER_EVENT_WINDOW_MS;
  const startMs = options.reconnectStartMs ?? RECONNECT_START_MS;
  const capMs = options.reconnectCapMs ?? RECONNECT_CAP_MS;
  const log = options.log ?? (() => undefined);
  const onClients = options.onClients ?? (() => undefined);
  const onSnapshot = options.onSnapshot ?? (() => false);

  const streams = new Set<http.ServerResponse>();
  let eventWindow: EventWindow = {};
  let trailing: NodeJS.Timeout | undefined;
  let latest = '';
  let held: readonly Finding[] = [];
  let subscription: Subscribed | undefined;
  let timer: NodeJS.Timeout | undefined;
  let delay = startMs;
  let connected = false;
  // Log transitions only: a channel that stays absent is one line, not one per attempt.
  let link: 'unknown' | 'up' | 'down' = 'unknown';
  let stopped = false;

  // A stream leaves once, however many of its close, error and write paths fire.
  const drop = (res: http.ServerResponse): void => {
    if (streams.delete(res)) onClients(streams.size);
  };

  const write = (res: http.ServerResponse, data: string): void => {
    if (res.destroyed || res.writableEnded) {
      drop(res);
      return;
    }
    res.write(`data: ${data}\n\n`);
  };

  const broadcast = (data: string): void => {
    for (const res of [...streams]) write(res, data);
  };

  const onMessage = (message: ChannelMessage): void => {
    if (message.type === 'welcome') {
      // A subscription that opens is current once; it bypasses the window but
      // opens one, so the burst of findings that follows folds into it.
      if (link !== 'up') log('channel: connected');
      link = 'up';
      connected = true;
      delay = startMs;
      eventWindow = { admittedAt: now() };
      held = message.current;
      broadcast(JSON.stringify({ type: 'welcome' }));
      return;
    }
    if (message.type !== 'finding') return;
    held = absorb(held, message.finding);
    latest = JSON.stringify({ type: 'finding', finding: message.finding });
    arrive();
  };

  // A dropped finding still owes the page one event when the window closes; the
  // ruling is asked again then, so a timer that fires early just reschedules.
  const arrive = (): void => {
    const ruling = ruleEventWindow(eventWindow, now(), windowMs);
    eventWindow = ruling.window;
    if (ruling.admit) {
      if (trailing) clearTimeout(trailing);
      trailing = undefined;
      broadcast(latest);
      return;
    }
    if (trailing || ruling.trailingAt === undefined || stopped) return;
    trailing = setTimeout(() => {
      trailing = undefined;
      arrive();
    }, Math.max(1, ruling.trailingAt - now()));
    trailing.unref?.();
  };

  const address = options.address;
  const connect = (): void => {
    timer = undefined;
    if (stopped || address === null) return;
    try {
      subscription = subscribe(
        { address, subscriber: 'board', purpose: { kind: 'everything' } },
        onMessage,
        (reason) => {
          subscription = undefined;
          if (link !== 'down') log(`channel: ${link === 'up' ? 'lost' : 'not reachable'} (${reason || 'closed'}); retrying`);
          link = 'down';
          connected = false;
          if (stopped) return;
          timer = setTimeout(connect, delay);
          timer.unref?.();
          delay = Math.min(delay * 2, capMs);
        },
      );
    } catch (err) {
      // subscribe reports failures through onEnd; this is the unexpected throw.
      log(`channel: subscribe failed (${err instanceof Error ? err.message : String(err)})`);
      timer = setTimeout(connect, delay);
      timer.unref?.();
      delay = Math.min(delay * 2, capMs);
    }
  };
  connect();

  // THE SECOND SUBSCRIPTION, for the snapshot. A socket subscription starts no
  // process. One line names a mismatch the first time it appears and again only
  // after another state intervened, so a sender that stays old logs once.
  let reported = '';
  // The copy the page last heard about, as `epoch:generation`.
  let announced = '';
  const reader = address === null ? absentReader : subscribeSnapshot(
    address,
    (next, held) => {
      if (next.state !== 'mismatch') {
        reported = '';
        // A NEW GENERATION RE-DERIVES THE VIEW AND SENDS ONE EVENT, so the
        // page's refetch reads the view the copy now gives.
        if (next.state === 'current' && held !== undefined) {
          const key = `${held.epoch}:${held.snapshot.generation}`;
          if (key !== announced) {
            announced = key;
            if (onSnapshot()) {
              latest = JSON.stringify({ type: 'snapshot', generation: held.snapshot.generation });
              arrive();
            }
          }
        }
        return;
      }
      const line = `channel: snapshot protocol mismatch (this board speaks ${next.ours}, fleetd ${next.theirs ?? 'a version that refused the purpose'}): ${next.reason}; while fleetd's heartbeat is live the board shows its bridge and reads nothing for itself; run ${FLEETD_RESTART_COMMAND}`;
      if (line !== reported) log(line);
      reported = line;
    },
    { reconnectStartMs: startMs, reconnectCapMs: capMs },
  );

  return {
    attach: (req, res) => {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(': open\n\n');
      streams.add(res);
      onClients(streams.size);
      const release = (): void => drop(res);
      req.on('close', release);
      res.on('close', release);
      res.on('error', release);
      // A page that connects while the subscription is live is current once.
      if (connected) write(res, JSON.stringify({ type: 'welcome' }));
    },
    link: () => link,
    clients: () => streams.size,
    snapshotLink: () => reader.link(),
    snapshot: () => reader.held(),
    findings: () => (link === 'up' ? held : null),
    close: () => {
      stopped = true;
      reader.close();
      if (timer) clearTimeout(timer);
      if (trailing) clearTimeout(trailing);
      subscription?.close();
      const held = streams.size;
      for (const res of [...streams]) res.end();
      streams.clear();
      if (held > 0) onClients(0);
    },
  };
};
