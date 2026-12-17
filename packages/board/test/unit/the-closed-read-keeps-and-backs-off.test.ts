import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IssueIndexRow } from '@plot-pm/domain';

import {
  NO_DELIVERY_READINGS,
  registerDeliveryReadings,
  type IssueReading,
  type TicketLaneData,
} from '../../src/server/delivery-readings.ts';
import { discoveryLanes } from '../../src/server/discovery-lanes.ts';
import { rmTree } from '../helpers.ts';

// Issue #1670 H2 and H3: the Discovery lanes read the closed rows that
// `GET /api/issues/closed` kept, keep the last good lanes when the plans cannot
// be read, and carry the tracker's failure text. The readings arrive through a
// registered `DeliveryReadings` provider.

const temps: string[] = [];
afterEach(() => {
  registerDeliveryReadings(null);
  for (const d of temps.splice(0)) rmTree(d);
});

const DAY_MS = 86_400_000;

const closedRow = (n: number, daysAgo: number): IssueIndexRow => ({
  number: String(n),
  title: `closed ${n}`,
  url: `u${n}`,
  closedAt: new Date(Date.now() - daysAgo * DAY_MS).toISOString(),
  statusCategory: 'Done',
});

/** A scratch repository root whose `plot-config.sh` answers every key with its default. */
const fixture = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-closed-read-'));
  temps.push(dir);
  fs.writeFileSync(path.join(dir, 'plot-config.sh'), '#!/usr/bin/env bash\nprintf \'%s\\n\' "$3"\n');
  fs.chmodSync(path.join(dir, 'plot-config.sh'), 0o755);
  return { repoRoot: dir, scriptsDir: dir };
};

const laneData = (over: Partial<TicketLaneData> = {}): TicketLaneData => ({
  open: [],
  closed: [],
  plans: new Map(),
  categoryStated: false,
  ticketSource: null,
  directory: {},
  ...over,
});

/** Registers a provider answering the kept closed rows and the tracker reading given. */
const readings = (kept: readonly IssueIndexRow[] | null, issue: Partial<IssueReading> = {}): void => {
  registerDeliveryReadings({
    ...NO_DELIVERY_READINGS,
    keptClosedRows: () => kept,
    issueReading: () => ({ issueAnswer: null, issueAbsence: null, issueError: null, ...issue }),
  });
};

const NO_FACTS = { ticketStories: { value: {} }, available: {} };

describe('the Discovery lanes read what the route kept', () => {
  const board = { stories: [], archivedStories: [] };

  it('lanes a ticket closed 40 days ago into Done only with the toggle on', async () => {
    const opts = fixture();
    readings([closedRow(1, 40), closedRow(2, 2)]);
    const data = laneData({ closed: [closedRow(2, 2)] });
    const recent = await discoveryLanes(opts, board, false, data, NO_FACTS);
    expect(recent.tickets?.done.map((r) => r.id)).toEqual(['2']);
    const on = await discoveryLanes(opts, board, true, data, NO_FACTS);
    expect(on.tickets?.done.map((r) => r.id).sort()).toEqual(['1', '2']);
  });

  it('draws the kept lanes when the plans cannot be read', async () => {
    const opts = fixture();
    readings(null);
    const open = [{ number: '7', title: 'open 7', url: 'u7' }];
    const fresh = await discoveryLanes(opts, board, false, laneData({ open }), NO_FACTS);
    expect(fresh.plansUnreadable).toBe(false);
    expect(fresh.tickets?.open.map((r) => r.id)).toEqual(['7']);
    const kept = await discoveryLanes(opts, board, false, laneData({ open, plans: null }), NO_FACTS);
    expect(kept.plansUnreadable).toBe(true);
    expect(kept.tickets?.open.map((r) => r.id)).toEqual(['7']);
    // Plans unread: the card reads the lineage as unknown and offers no enabled create.
    const read = fresh.tickets?.open[0]?.facts?.next.primary;
    expect(read?.reason).toBeNull();
    const unread = kept.tickets?.open[0]?.facts;
    expect(unread?.lineage.plans).toEqual({ unknown: 'failed' });
    expect(unread?.next.primary).toMatchObject({ action: 'create-plan', enabled: false, reason: { kind: 'lineage-unknown' } });
  });
});

describe('the Discovery lanes carry the issue failure text', () => {
  const board = { stories: [], archivedStories: [] };

  it('returns issueError beside issueAnswer', async () => {
    const opts = fixture();
    readings(null, { issueAnswer: 'failed', issueError: 'the issue index was written for another source' });
    const lanes = await discoveryLanes(opts, board, false, null, NO_FACTS);
    expect(lanes).toMatchObject({ issueAnswer: 'failed', issueError: 'the issue index was written for another source' });
  });
});
