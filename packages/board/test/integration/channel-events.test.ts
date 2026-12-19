import { afterEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import { startEventHub, type EventHub } from '../../src/server/channel-events.ts';

/**
 * The SSE hub against a real HTTP listener. The hub subscribes to no channel:
 * a stream receives its opening comment and no event. Waits are on `until`,
 * never on a bare sleep.
 */

const until = async (holds: () => boolean, ms = 4000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!holds()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

interface Client {
  events: string[];
  status: () => number | undefined;
  type: () => string | undefined;
  abort: () => void;
}

let hub: EventHub | undefined;
let server: http.Server | undefined;
const clients: Client[] = [];

const startHttp = async (): Promise<number> => {
  server = http.createServer((req, res) => {
    if (req.url === '/api/events') hub!.attach(req, res);
    else res.end('ok');
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return (server.address() as { port: number }).port;
};

const open = (port: number): Client => {
  const events: string[] = [];
  let status: number | undefined;
  let type: string | undefined;
  const req = http.get({ port, host: '127.0.0.1', path: '/api/events' }, (res) => {
    status = res.statusCode;
    type = res.headers['content-type'];
    res.setEncoding('utf8');
    let buffer = '';
    res.on('data', (chunk: string) => {
      buffer += chunk;
      let index = buffer.indexOf('\n\n');
      while (index !== -1) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        index = buffer.indexOf('\n\n');
        if (block.startsWith('data: ')) events.push(block.slice(6));
      }
    });
    res.on('error', () => undefined);
  });
  req.on('error', () => undefined);
  const client = { events, status: () => status, type: () => type, abort: () => req.destroy() };
  clients.push(client);
  return client;
};

afterEach(async () => {
  for (const c of clients.splice(0)) c.abort();
  hub?.close();
  hub = undefined;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server?.closeAllConnections();
  server = undefined;
});

describe('GET /api/events', () => {
  it('answers 200 text/event-stream and sends no event', async () => {
    hub = startEventHub();
    const port = await startHttp();
    const client = open(port);
    await until(() => client.status() !== undefined);
    expect(client.status()).toBe(200);
    expect(client.type()).toContain('text/event-stream');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(client.events).toEqual([]);
  });

  it('releases a client that goes away and keeps serving the rest', async () => {
    hub = startEventHub();
    const port = await startHttp();
    const gone = open(port);
    const stays = open(port);
    await until(() => hub!.clients() === 2);
    gone.abort();
    await until(() => hub!.clients() === 1);
    expect(stays.status()).toBe(200);
  });

  it('does not keep the server from closing once streams are ended', async () => {
    hub = startEventHub();
    const port = await startHttp();
    const client = open(port);
    await until(() => client.status() === 200);
    hub!.close();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  });
});
