// The card's claimed/eligible counts on a board with no fleet. The counts come
// from a fleet pulse, and this board reads none, so a card must omit them
// rather than report 0. The plan-derived shape stays.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, fetchBoard, rmTree, type RunningServer } from './helpers.ts';

// Two branches in one wave, neither annotated as claimed in the plan file.
const PLAN = `# The board asks git about work in flight

## Status
- **Phase:** Approved
- **Type:** bug

## Branches

### Fixes

- \`bug/board-claimed-from-git\` — the card reads claims from the pulse
- \`bug/dispatch-records-started\` — dispatch books what it started
`;

describe('board: no pulse means no counts, never zero counts', () => {
  let tmp: string, server: RunningServer;

  before(async () => {
    // A plans directory with no git repo at all: the scan can say nothing. This
    // is the same condition as a cold cache, reached deterministically.
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-board-nogit-'));
    const plans = path.join(tmp, 'docs/plans');
    fs.mkdirSync(path.join(plans, 'active'), { recursive: true });
    const name = '2026-08-16-board-reads-git.md';
    fs.writeFileSync(path.join(plans, name), PLAN, 'utf8');
    fs.symlinkSync(path.join(plans, name), path.join(plans, 'active', name));
    server = await startServer(tmp);
  });

  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('omits claimed and eligible rather than reporting 0', async () => {
    // The distinction the whole change turns on. "I have not looked" must not
    // render as "nobody is working on this" — that indistinguishability is the
    // defect, and a card that says 0 here would have re-created it in a new
    // place.
    const board = await fetchBoard(server.port);
    const card = board.columns.flatMap((c: { cards: any; }) => c.cards).find((c: { slug: string; }) => c.slug === 'board-reads-git');
    assert.ok(card, 'the plan should still render as a card without git');
    assert.equal(card.sliceSummary.claimed, undefined);
    assert.equal(card.sliceSummary.eligible, undefined);
    // Plan-derived shape survives: it never needed git.
    assert.equal(card.sliceSummary.branches, 2);
  });

  it('carries the plan-derived counts on a SINGLE-wave plan', async () => {
    // The old `meta.waves.length > 1` guard would have withheld the summary
    // from this plan — and from most plans in this repo.
    const board = await fetchBoard(server.port);
    const card = board.columns.flatMap((c: { cards: any; }) => c.cards).find((c: { slug: string; }) => c.slug === 'board-reads-git');
    assert.ok(card?.sliceSummary);
    assert.equal(card.sliceSummary.slices, 1);
    assert.equal(card.sliceSummary.branches, 2);
  });
});
