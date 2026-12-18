// An Approved plan's card stays in Development on a board with no fleet.
//
// A plan reaches the phase after Development on its own only where a fleet
// pulse says every slice merged. This board reads no pulse, so the card stays
// where its `Phase:` line puts it, and a Delivered plan stays past Development.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, fetchBoard, rmTree, type RunningServer } from './helpers.ts';
import type { Board } from '../src/contract/schema.ts';

const APPROVED = '2026-08-21-all-waves-merged.md';
const DELIVERED = '2026-08-21-already-delivered.md';

const approvedPlan = (title: string) => `# ${title}
## Status
- **Phase:** Approved
- **Type:** bug

## Branches

- \`feature/a\` — the first slice
`;

const deliveredPlan = (title: string) => `# ${title}
## Status
- **Phase:** Delivered
- **Type:** bug
- **Delivered:** 2026-08-20, jwloka, everything landed
`;

/** A scratch git repository with the two plan files. */
const makeRepo = () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-merged-waves-'));
  execFileSync('git', ['init', '-q', '-b', 'main', tmp], { stdio: 'ignore' });
  const plans = path.join(tmp, 'docs/plans');
  fs.mkdirSync(plans, { recursive: true });
  fs.writeFileSync(path.join(plans, APPROVED), approvedPlan('Every wave merged'), 'utf8');
  fs.writeFileSync(path.join(plans, DELIVERED), deliveredPlan('Already delivered'), 'utf8');
  return { tmp, cleanup: () => rmTree(tmp) };
};

const cardIn = (board: { columns: any[]; }, phase: string, name: string) =>
  board.columns.find((c: { phase: any; }) => c.phase === phase)?.cards.find((k: { path: string; }) => path.basename(k.path) === name);

describe('a board with no fleet moves no plan past Development', () => {
  let fixture: { tmp: string; cleanup: () => void; }, server: RunningServer, board: Board;

  before(async () => {
    fixture = makeRepo();
    server = await startServer(fixture.tmp);
    board = await fetchBoard(server.port);
  });

  after(() => {
    server?.kill();
    fixture?.cleanup();
  });

  it('keeps an approved plan in Development', () => {
    assert.ok(cardIn(board, 'Development', APPROVED), 'with no pulse the card stays in Development');
    assert.ok(!cardIn(board, 'Testing', APPROVED), 'and does not reach the later phase');
  });

  it('does not drag an already delivered plan back to Development', () => {
    assert.ok(cardIn(board, 'Testing', DELIVERED), 'a delivered plan stays where the mapper put it');
    assert.ok(!cardIn(board, 'Development', DELIVERED), 'and is never pulled back to Development');
  });
});
