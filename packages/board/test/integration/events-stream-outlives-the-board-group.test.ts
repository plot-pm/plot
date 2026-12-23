import http from 'node:http';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startServer } from '../helpers.ts';

/**
 * `GET /api/events` is the board's own event stream: a tab an extension serves
 * subscribes to it for live updates. With no extension loaded the board still
 * answers it as a held-open `text/event-stream`, and publishes a
 * `board-changed` message when a plan or sprint file changes on disk.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(here, '../fixtures/tiny-garden');

const streamHead = (port: number) => new Promise<{ status: number; type: string }>((resolve, reject) => {
  const req = http.get({ host: '127.0.0.1', port, path: '/api/events' }, (res) => {
    resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? '') });
    req.destroy();
  });
  req.on('error', reject);
});

const firstFrame = (port: number, onOpen: () => void) => new Promise<string>((resolve, reject) => {
  const req = http.get({ host: '127.0.0.1', port, path: '/api/events' }, (res) => {
    let buffered = '';
    res.setEncoding('utf8');
    res.on('data', (chunk: string) => {
      buffered += chunk;
      const line = buffered.split('\n').find((l) => l.startsWith('data: '));
      if (line) {
        resolve(line.slice('data: '.length));
        req.destroy();
      }
    });
    onOpen();
  });
  req.on('error', reject);
});

describe('the event stream with no extension loaded', () => {
  let scratch: string;
  let registry: string;

  beforeAll(() => {
    scratch = mkdtempSync(path.join(os.tmpdir(), 'plot-board-events-'));
    registry = path.join(scratch, 'registry');
    mkdirSync(registry);
  });

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it('answers GET /api/events with an event stream', async () => {
    const server = await startServer(FIXTURE, { PLOT_PLUGIN_ROOT: registry });
    try {
      const head = await streamHead(server.port);
      expect(head.status).toBe(200);
      expect(head.type).toContain('text/event-stream');
    } finally {
      server.kill();
    }
  });

  it('carries a board-changed message when a plan file changes on disk', async () => {
    const repo = path.join(scratch, 'repo');
    cpSync(FIXTURE, repo, { recursive: true });
    const server = await startServer(repo, { PLOT_PLUGIN_ROOT: registry });
    try {
      // The watcher's first pass is its baseline, so the write waits one interval past it.
      const frame = firstFrame(server.port, () => {
        setTimeout(() => writeFileSync(path.join(repo, 'docs/plans/2026-12-19-e2e.md'), '# E2e\n'), 1500);
      });
      const message = JSON.parse(await frame) as { type: string; paths: string[] };
      expect(message.type).toBe('board-changed');
      expect(message.paths).toContain('docs/plans/2026-12-19-e2e.md');
    } finally {
      server.kill();
    }
  }, 15_000);
});
