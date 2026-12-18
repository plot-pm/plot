import http from 'node:http';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startServer } from '../helpers.ts';

/**
 * `GET /api/events` is the board's own event stream: a tab an extension serves
 * subscribes to it for live updates. With no extension loaded the board still
 * answers it as a held-open `text/event-stream`.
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
});
