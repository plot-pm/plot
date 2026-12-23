import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  connectorHttps,
  headerNumber,
  REQUEST_BOUND_MS,
  throttledOf,
  type ConnectorCall,
  type ConnectorReply,
} from '../src/adapters/host/connector-https.ts';
import type { LimitObservation } from '../src/ports/host.ts';

const servers: net.Server[] = [];
let root = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'plot-connector-https-'));
});

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          (server as http.Server).closeAllConnections?.();
          server.close(() => resolve());
        }),
    ),
  );
  rmSync(root, { recursive: true, force: true });
});

interface Seen {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

const stub = async (handler: (seen: Seen, res: http.ServerResponse) => void) => {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const one = { method: req.method ?? '', path: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks).toString('utf8') };
      seen.push(one);
      handler(one, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return { seen, url: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}` };
};

const BITBUCKET = (url: string, over: Partial<ConnectorCall> = {}): ConnectorCall => ({
  url: new URL(`${url}/2.0/repositories/ws/repo/pullrequests`),
  method: 'GET',
  headers: { Authorization: 'Basic Zml4dHVyZQ==' },
  ...over,
});

const transport = (over: Parameters<typeof connectorHttps>[0] = {}) => ({ https: connectorHttps({ env: {}, ...over }) });

describe('one request through the shared transport', () => {
  it('sends the caller headers and JSON body, and parses a JSON reply', async () => {
    const api = await stub((_, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"size":1}');
    });
    const { https } = transport();
    const sent = await https.send(BITBUCKET(api.url, { method: 'POST', body: { a: 1 } }));
    expect(sent).toMatchObject({ reply: { status: 200, body: { size: 1 } } });
    expect(api.seen[0]?.headers.authorization).toBe('Basic Zml4dHVyZQ==');
    expect(api.seen[0]?.headers['content-type']).toBe('application/json');
    expect(api.seen[0]?.body).toBe('{"a":1}');
  });

  it('sends a form body urlencoded, with its length, and leaves the JSON path alone', async () => {
    const api = await stub((_, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    const { https } = transport();
    const sent = await https.send(
      BITBUCKET(api.url, { method: 'POST', form: { grant_type: 'refresh_token', refresh_token: 'a b&c=d' } }),
    );
    expect(sent).toMatchObject({ reply: { status: 200, body: { ok: true } } });
    expect(api.seen[0]?.headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(api.seen[0]?.body).toBe('grant_type=refresh_token&refresh_token=a+b%26c%3Dd');
    expect(api.seen[0]?.headers['content-length']).toBe(String(Buffer.byteLength(api.seen[0]?.body ?? '')));
  });

  it('follows no redirect: a 302 is the answer, and the Location is not requested', async () => {
    const other = await stub((_, res) => {
      res.writeHead(200);
      res.end('{}');
    });
    const api = await stub((_, res) => {
      res.writeHead(302, { Location: `${other.url}/landed` });
      res.end();
    });
    const { https } = transport();
    const sent = await https.send(BITBUCKET(api.url));
    expect(sent).toMatchObject({ reply: { status: 302, headers: { location: `${other.url}/landed` } } });
    expect(other.seen).toEqual([]);
  });

  it('returns the raw text where the body is not JSON, and null where it is empty', async () => {
    const api = await stub((seen, res) => {
      res.writeHead(200);
      res.end(seen.path.endsWith('empty') ? '' : 'plain');
    });
    const { https } = transport();
    const plain = await https.send(BITBUCKET(api.url));
    const empty = await https.send(BITBUCKET(api.url, { url: new URL(`${api.url}/empty`) }));
    expect(plain).toMatchObject({ reply: { body: 'plain' } });
    expect(empty).toMatchObject({ reply: { body: null } });
  });
});

describe('the request bound', () => {
  it('is 30 s by default', () => {
    expect(REQUEST_BOUND_MS).toBe(30_000);
    expect(transport().https.boundMs).toBe(30_000);
  });

  it('ends a request the server never answers with timedOut', async () => {
    const api = await stub(() => undefined);
    const { https } = transport({ boundMs: 80 });
    expect(await https.send(BITBUCKET(api.url))).toEqual({ error: 'timeout', timedOut: true });
  });
});

describe('throttledOf', () => {
  const reply = (status: number, headers: Record<string, string> = {}): ConnectorReply => ({ status, headers, body: null });

  it('maps a 429 with Retry-After to throttled with the wait, and reports it', () => {
    const observed: LimitObservation[] = [];
    expect(throttledOf(reply(429, { 'retry-after': '7' }), 'Too many requests', (o) => observed.push(o))).toEqual({
      kind: 'throttled',
      said: 'Too many requests',
      waitMs: 7000,
    });
    expect(observed).toEqual(['throttled']);
  });

  it('maps a 429 with no Retry-After to throttled with no wait', () => {
    expect(throttledOf(reply(429), 'slow down')).toEqual({ kind: 'throttled', said: 'slow down' });
  });

  it('answers null for any other status', () => {
    expect(throttledOf(reply(200), 'ok')).toBeNull();
    expect(throttledOf(reply(403, { 'retry-after': '3' }), 'no')).toBeNull();
  });
});

describe('headerNumber', () => {
  it('reads an integer and nothing else', () => {
    expect(headerNumber(' 42 ')).toBe(42);
    expect(headerNumber('-1')).toBe(-1);
    expect(headerNumber('4.5')).toBeNull();
    expect(headerNumber(undefined)).toBeNull();
  });
});
