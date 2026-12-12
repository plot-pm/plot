// The board serves its service worker at /sw.js with `Cache-Control: no-cache`,
// so a browser asks the server for the worker on every update check and a new
// board version replaces the old worker.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, fetchRaw } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures/tiny-garden');

describe('the board serves its service worker', () => {
  let server: { port: number; kill: () => void } | undefined;
  before(async () => {
    server = await startServer(FIXTURE);
  });
  after(() => server?.kill());

  it('answers /sw.js as JavaScript with Cache-Control: no-cache', async () => {
    const res = await fetchRaw(server!.port, '/sw.js');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /^text\/javascript/);
    assert.equal(res.headers['cache-control'], 'no-cache');
    assert.match(res.body, /X-Plot-Offline-Copy/);
  });

  it('names the served repository in the worker it serves', async () => {
    const worker = (await fetchRaw(server!.port, '/sw.js')).body;
    const board = JSON.parse((await fetchRaw(server!.port, '/api/board')).body);
    assert.ok(worker.includes(JSON.stringify(board.server.repo)), 'the worker carries server.repo');
  });
});
