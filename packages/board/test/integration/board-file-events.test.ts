// A change to a file the board watches reaches a subscriber of `/api/events`.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { changedPaths, watchBoardFiles, type BoardFileEvent } from '../../src/server/board-file-events.ts';
import { startEventHub } from '../../src/server/channel-events.ts';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

const repo = (): string => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'board-file-events-')));
  fs.mkdirSync(path.join(root, 'docs/plans/active'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs/sprints'), { recursive: true });
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};

const waitFor = async <T>(read: () => T | undefined, ms = 5000): Promise<T> => {
  const until = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

describe('the board publishes its file changes on /api/events', () => {
  it('sends a board-changed message to an attached stream when a plan file is written', async () => {
    const root = repo();
    const hub = startEventHub();
    cleanups.push(() => hub.close());
    const server = http.createServer((req, res) => hub.attach(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => server.close());
    cleanups.push(watchBoardFiles({ root, dirs: ['docs/plans/', 'docs/sprints/'], publish: (e) => hub.publish({ ...e }), intervalMs: 50 }));

    let body = '';
    const req = http.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/events`, (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
      });
    });
    cleanups.push(() => req.destroy());
    await waitFor(() => (hub.clients() === 1 ? true : undefined));

    fs.writeFileSync(path.join(root, 'docs/plans/2026-12-19-x.md'), '# X\n');
    const frame = await waitFor(() => body.split('\n').find((line) => line.startsWith('data: ')));
    const message = JSON.parse(frame.slice('data: '.length)) as BoardFileEvent;
    expect(message.type).toBe('board-changed');
    expect(message.paths).toContain('docs/plans/2026-12-19-x.md');
  });

  it('watches a nested directory once, skips a missing one, and sends nothing after stop', async () => {
    const root = repo();
    const events: BoardFileEvent[] = [];
    const stop = watchBoardFiles({
      root,
      dirs: ['docs/plans/', 'docs/plans/active/', 'docs/plans/active/', 'docs/missing/'],
      publish: (e) => events.push(e),
      intervalMs: 50,
    });
    fs.writeFileSync(path.join(root, 'docs/plans/active/x.md'), 'x');
    fs.writeFileSync(path.join(root, 'docs/plans/active/y.md'), 'y');
    const first = await waitFor(() => events[0]);
    expect(first.paths).toEqual(['docs/plans/active/x.md', 'docs/plans/active/y.md']);

    stop();
    const seen = events.length;
    fs.writeFileSync(path.join(root, 'docs/plans/active/z.md'), 'z');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(events.length).toBe(seen);
  });

  it('writes a published message to every held stream and none after close', () => {
    const hub = startEventHub();
    const writes: string[] = [];
    const stream = () => {
      const on = () => undefined;
      return {
        req: { on } as unknown as http.IncomingMessage,
        res: { on, writeHead: () => undefined, write: (s: string) => writes.push(s), end: () => undefined } as unknown as http.ServerResponse,
      };
    };
    const a = stream();
    const b = stream();
    hub.attach(a.req, a.res);
    hub.attach(b.req, b.res);
    hub.publish({ type: 'board-changed', paths: ['docs/sprints/s.md'] });
    expect(writes.filter((w) => w.startsWith('data: '))).toEqual([
      'data: {"type":"board-changed","paths":["docs/sprints/s.md"]}\n\n',
      'data: {"type":"board-changed","paths":["docs/sprints/s.md"]}\n\n',
    ]);
    hub.close();
    hub.publish({ type: 'board-changed', paths: [] });
    expect(writes.filter((w) => w.startsWith('data: '))).toHaveLength(2);
  });

  it('names an added, a changed and a removed path, and nothing for an unchanged one', () => {
    const before = new Map([['a', '1:1'], ['b', '1:1'], ['c', '1:1']]);
    const after = new Map([['a', '1:1'], ['b', '2:1'], ['d', '1:1']]);
    expect(changedPaths(before, after)).toEqual(['b', 'c', 'd']);
  });
});
