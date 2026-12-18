// `GET /api/board`'s `dispatch` field: the loopback availability answer the
// client renders a write control from. Bound to a non-loopback address the
// board says the control is unavailable and names the reason.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, fetchBoard, makeRepo, rmTree, type RunningServer } from './helpers.ts';

const APPROVED = `# Ship the widget
## Status
- **Phase:** Approved
- **Type:** feature
`;

describe('GET /api/board reports dispatch as unavailable off localhost', () => {
  let tmp: string, server: RunningServer;

  before(async () => {
    tmp = makeRepo({ plans: [{ name: '2026-08-16-ship-the-widget.md', content: APPROVED }] });
    server = await startServer(tmp, { HOST: '0.0.0.0' });
  });

  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('tells the board so, that the button may render disabled with the reason', async () => {
    // A control that looks live and 403s on click is a worse answer than one
    // that says up front what it cannot do.
    const board = await fetchBoard(server.port);
    assert.equal(board.dispatch.available, false);
    assert.match(board.dispatch.reason, /localhost/);
  });
});

describe('GET /api/board reports dispatch as available on localhost', () => {
  let tmp: string, server: RunningServer;

  before(async () => {
    tmp = makeRepo({ plans: [{ name: '2026-08-16-ship-the-widget.md', content: APPROVED }] });
    server = await startServer(tmp);
  });

  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('available, with no reason to give', async () => {
    const board = await fetchBoard(server.port);
    assert.deepEqual(board.dispatch, { available: true, reason: '' });
  });
});
