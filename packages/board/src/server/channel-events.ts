import type http from 'node:http';

/**
 * The SSE fan-out behind `GET /api/events`.
 *
 * The hub holds each attached response open as an event stream and writes
 * each published message to every held stream as one `data:` line of JSON.
 * The board publishes its own file changes (`board-file-events.ts`); a page
 * still polls `/api/board` for the state itself.
 */

export interface EventHubOptions {
  /**
   * Receives the number of held streams after every attach and every detach,
   * and 0 when `close` ends streams that were held.
   */
  onClients?: (count: number) => void;
}

export interface EventHub {
  /** Hold `res` open as an event stream until the client goes away. */
  attach(req: http.IncomingMessage, res: http.ServerResponse): void;
  /** Write `message` as one JSON `data:` event to every held stream. */
  publish(message: Readonly<Record<string, unknown>>): void;
  /** Number of streams currently held. */
  clients(): number;
  /** End every stream. */
  close(): void;
}

/**
 * Start the hub that holds every attached response.
 *
 * @param options - the optional stream-count observer.
 * @returns the hub.
 */
export const startEventHub = (options: EventHubOptions = {}): EventHub => {
  const onClients = options.onClients ?? (() => undefined);
  const streams = new Set<http.ServerResponse>();

  // A stream leaves once, however many of its close and error paths fire.
  const drop = (res: http.ServerResponse): void => {
    if (streams.delete(res)) onClients(streams.size);
  };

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
    },
    publish: (message) => {
      const frame = `data: ${JSON.stringify(message)}\n\n`;
      for (const res of streams) res.write(frame);
    },
    clients: () => streams.size,
    close: () => {
      const held = streams.size;
      for (const res of [...streams]) res.end();
      streams.clear();
      if (held > 0) onClients(0);
    },
  };
};
