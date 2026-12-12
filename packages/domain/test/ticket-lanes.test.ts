import { describe, expect, it } from 'vitest';
import { doneTickets, DONE_LANE_LIMIT } from '../src/rules/ticket-lane.ts';
import type { TicketPlan } from '../src/rules/ticket-phase.ts';
import {
  ownerOf,
  ticketLanes,
  typeOf,
  type TicketLaneGroups,
  type TicketLanesReading,
  type TicketSourceRow,
} from '../src/rules/ticket-lanes.ts';

const APPROVED_PLAN: TicketPlan = { slug: 'p', title: 'P', story: '', state: 'approved', total: 0, merged: null };

const NOW = Date.parse('2026-10-14T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const ago = (days: number): string => new Date(NOW - days * DAY_MS).toISOString();

const row = (number: string, over: Partial<TicketSourceRow> = {}): TicketSourceRow => ({
  number,
  title: `t${number}`,
  url: `https://x/${number}`,
  ...over,
});
const closedRow = (number: string, days: number): TicketSourceRow =>
  row(number, { closedAt: ago(days), status: 'closed', createdAt: ago(100) });

const reading = (over: Partial<TicketLanesReading> = {}): TicketLanesReading => ({
  categoryStated: false,
  plans: new Map(),
  kept: null,
  ...over,
});
const ids = (rows: readonly { id: string }[] | undefined): string[] => (rows ?? []).map((r) => r.id);

describe('ticketLanes type and owner', () => {
  const lane = (r: TicketSourceRow, over: Partial<TicketLanesReading> = {}) =>
    ticketLanes([r], [], null, reading(over), false, NOW).lanes?.open[0];
  const jira = { service: 'jira', match: 'tracker-account', prefix: 'jira:' } as const;
  const github = { service: 'github', match: 'host-login' } as const;

  it('carries the tracker type lowercased', () => {
    expect(lane(row('1', { type: 'Story' }))?.type).toBe('story');
  });

  it('carries no type where the row has none, or an empty one', () => {
    expect(lane(row('1'))?.type).toBeNull();
    expect(lane(row('1', { type: '' }))?.type).toBeNull();
  });

  it('resolves a Jira account through its jira: spelling', () => {
    const r = row('P-1', { assignees: ['a@x.io'] });
    expect(lane(r, { source: jira, directory: { 'jira:a@x.io': 'jwloka' } })?.owner).toBe('jwloka');
  });

  it('shows an undeclared host login as written', () => {
    expect(lane(row('1', { assignees: ['Someone-Else'] }), { source: github, directory: {} })?.owner).toBe('Someone-Else');
  });

  it('names no owner for a Jira account the directory does not declare', () => {
    expect(lane(row('P-1', { assignees: ['a@x.io'] }), { source: jira, directory: {} })?.owner).toBeNull();
    expect(lane(row('P-1', { assignees: ['5b10ac8d82e05b22cc7d4ef5'] }), { source: jira, directory: { 'jira:b@x.io': 'max' } })?.owner).toBeNull();
  });

  it('keeps an undeclared Jira account on the row, unmasked, for the Mine filter', () => {
    expect(lane(row('P-1', { assignees: ['a@x.io'] }), { source: jira, directory: {} })?.assignees).toEqual(['a@x.io']);
  });

  it('names a declared Jira account beside an undeclared one by its handle', () => {
    const r = row('P-1', { assignees: ['a@x.io', 'b@x.io'] });
    expect(lane(r, { source: jira, directory: { 'jira:b@x.io': 'max' } })?.owner).toBe('max');
  });

  it('resolves a host login through the directory', () => {
    expect(lane(row('1', { assignees: ['JWloka'] }), { source: github, directory: { jwloka: 'jan' } })?.owner).toBe('jan');
  });

  it('resolves a later assignee the directory declares, not just the first', () => {
    const r = row('1', { assignees: ['unknown-bot', 'JWloka'] });
    expect(lane(r, { source: github, directory: { jwloka: 'jan' } })?.owner).toBe('jan');
  });

  it('falls back to the first assignee as written where none resolves', () => {
    const r = row('1', { assignees: ['unknown-bot', 'also-unknown'] });
    expect(lane(r, { source: github, directory: { jwloka: 'jan' } })?.owner).toBe('unknown-bot');
  });

  it('carries the source onto the row', () => {
    expect(lane(row('1'), { source: github })?.source).toEqual(github);
    expect(lane(row('1'), { source: jira })?.source).toEqual(jira);
    expect(lane(row('1'))?.source).toBeNull();
  });

  it('carries every assignee onto the row, not just the one owner names', () => {
    const r = row('1', { assignees: ['alice', 'jwloka'] });
    expect(lane(r, { source: github })?.assignees).toEqual(['alice', 'jwloka']);
    expect(lane(row('2'))?.assignees).toEqual([]);
  });

  it('carries no type where the row states null', () => {
    expect(lane(row('1', { type: null }))?.type).toBeNull();
  });

  it('reads an assignee as written where the reading names no source and no directory', () => {
    expect(lane(row('1', { assignees: ['Alice'] }))?.owner).toBe('Alice');
  });

  it('carries no owner for a null or blank assignee list', () => {
    expect(lane(row('1', { assignees: null }))?.owner).toBeNull();
    expect(lane(row('1', { assignees: ['  '] }))?.owner).toBeNull();
  });

  it('carries no owner where nobody is assigned', () => {
    expect(lane(row('1', { assignees: [] }))?.owner).toBeNull();
    expect(lane(row('1'))?.owner).toBeNull();
  });
});

describe('ownerOf with a reader', () => {
  const jira = { service: 'jira', match: 'tracker-account', prefix: 'jira:' } as const;
  const directory = { 'jira:me@x.io': 'jwloka', jwloka: 'jwloka' };

  it("names the reader's handle where the reader's own Jira account is assigned", () => {
    expect(ownerOf(['me@x.io'], { source: jira, directory }, { hostUser: 'jwloka', directory })).toBe('jwloka');
  });

  it('names no owner where the Jira account is neither the reader nor declared', () => {
    expect(ownerOf(['other@x.io'], { source: jira, directory }, { hostUser: 'jwloka', directory })).toBeNull();
  });
});

describe('ticketLanes', () => {
  it('lanes open rows by plan naming and a recent closed row as Done', () => {
    const result = ticketLanes(
      [row('1'), row('2')], [closedRow('3', 3)], null, reading({ plans: new Map([['2', [APPROVED_PLAN]]]) }), false, NOW,
    );
    expect(result.plansUnreadable).toBe(false);
    expect(ids(result.lanes?.open)).toEqual(['1']);
    expect(ids(result.lanes?.['in-progress'])).toEqual(['2']);
    expect(ids(result.lanes?.done)).toEqual(['3']);
  });

  it('maps absent optional fields to empty strings and nulls', () => {
    const result = ticketLanes([row('1', { createdAt: null, status: null, statusCategory: null, closedAt: null })], [], null, reading(), false, NOW);
    expect(result.lanes?.open[0]).toEqual({
      id: '1', title: 't1', url: 'https://x/1', createdAt: null, body: null, status: '', statusCategory: '', closedAt: null,
      type: null, owner: null, assignees: [], source: null,
    });
    const bare = ticketLanes([row('2')], [], null, reading(), false, NOW);
    expect(bare.lanes?.open[0]).toMatchObject({ createdAt: null, status: '', statusCategory: '', closedAt: null });
  });

  it('leaves a ticket closed 30 days ago out of every lane with the toggle off', () => {
    const result = ticketLanes([], [closedRow('3', 30)], null, reading(), false, NOW);
    expect(result.lanes).toEqual({ open: [], 'in-progress': [], done: [], moreCount: 0 });
  });

  it('puts a ticket closed 30 days ago in Done with the toggle on', () => {
    const result = ticketLanes([], [closedRow('3', 30)], null, reading(), true, NOW);
    expect(ids(result.lanes?.done)).toEqual(['3']);
  });

  it('puts a stated Done ticket with no closedAt in Done with the toggle on only', () => {
    const stated = reading({ categoryStated: true });
    const undated = row('4', { statusCategory: 'Done' });
    expect(ids(ticketLanes([], [undated], null, stated, false, NOW).lanes?.done)).toEqual([]);
    expect(ids(ticketLanes([], [undated], null, stated, true, NOW).lanes?.done)).toEqual(['4']);
  });

  it('reads the toggle rows beside the window rows with the toggle on, newest first and uncapped', () => {
    const toggleRows = Array.from({ length: 25 }, (_, i) => closedRow(String(i + 1), 40 + i));
    const on = ticketLanes([], [closedRow('99', 1)], toggleRows, reading(), true, NOW);
    expect(on.lanes?.done).toHaveLength(26);
    expect(on.lanes?.moreCount).toBe(0);
    expect(ids(on.lanes?.done).slice(0, 2)).toEqual(['99', '1']);
  });

  it('lanes a row the window holds and the toggle read lacks, with the toggle on', () => {
    const result = ticketLanes([], [closedRow('99', 1)], [closedRow('1', 40)], reading(), true, NOW);
    expect(ids(result.lanes?.done)).toEqual(['99', '1']);
  });

  it('lanes a row only the toggle read holds, with the toggle on', () => {
    const result = ticketLanes([], [], [closedRow('1', 40)], reading(), true, NOW);
    expect(ids(result.lanes?.done)).toEqual(['1']);
  });

  it('keeps the window row where both closed lists hold one number, with the toggle on', () => {
    const fresh = row('7', { closedAt: ago(2), status: 'closed', title: 'fresh', createdAt: ago(100) });
    const stale = row('7', { closedAt: ago(50), status: 'closed', title: 'stale', createdAt: ago(100) });
    const result = ticketLanes([], [fresh], [stale], reading(), true, NOW);
    expect(result.lanes?.done.map((r) => r.title)).toEqual(['fresh']);
  });

  it('lanes an open number once although both closed lists hold it, with the toggle on', () => {
    const result = ticketLanes([row('5')], [closedRow('5', 1)], [closedRow('5', 40)], reading(), true, NOW);
    expect(ids(result.lanes?.open)).toEqual(['5']);
    expect(result.lanes?.done).toEqual([]);
  });

  it('ignores the toggle rows with the toggle off', () => {
    const result = ticketLanes([], [closedRow('99', 1)], [closedRow('1', 40)], reading(), false, NOW);
    expect(ids(result.lanes?.done)).toEqual(['99']);
  });

  it('falls back to the window rows with the toggle on and no toggle read', () => {
    const result = ticketLanes([], [closedRow('99', 1)], null, reading(), true, NOW);
    expect(ids(result.lanes?.done)).toEqual(['99']);
  });

  it('caps Done at the limit with the toggle off and counts the rest', () => {
    const closed = Array.from({ length: DONE_LANE_LIMIT + 3 }, (_, i) => closedRow(String(i + 1), 1 + i * 0.1));
    const result = ticketLanes([], closed, null, reading(), false, NOW);
    expect(result.lanes?.done).toHaveLength(DONE_LANE_LIMIT);
    expect(result.lanes?.moreCount).toBe(3);
  });

  it('lanes a number once when it is in both lists', () => {
    const result = ticketLanes([row('5')], [closedRow('5', 1)], null, reading(), false, NOW);
    expect(ids(result.lanes?.open)).toEqual(['5']);
    expect(result.lanes?.done).toEqual([]);
  });

  it('answers the kept lanes with plansUnreadable where the plans could not be read', () => {
    const kept: TicketLaneGroups = { open: [], 'in-progress': [], done: [], moreCount: 7 };
    const result = ticketLanes([row('1')], [], null, reading({ plans: null, kept }), false, NOW);
    expect(result).toEqual({ lanes: kept, plansUnreadable: true });
  });

  it('answers null lanes where the plans could not be read and nothing is kept', () => {
    expect(ticketLanes([row('1')], [], null, reading({ plans: null }), false, NOW))
      .toEqual({ lanes: null, plansUnreadable: true });
  });

  it('keeps a released plan\'s issue named — it lanes Open rather than dropping out of every lane', () => {
    const released: TicketPlan = { slug: 'p', title: 'P', story: '', state: 'released', total: 1, merged: 1 };
    const result = ticketLanes([row('1')], [], null, reading({ plans: new Map([['1', [released]]]) }), false, NOW);
    expect(ids(result.lanes?.open)).toEqual(['1']);
  });
});

describe('doneTickets expanded', () => {
  it('returns every row ordered with no remainder', () => {
    const rows = Array.from({ length: DONE_LANE_LIMIT + 2 }, (_, i) => ({ closedAt: ago(i + 1) }));
    const result = doneTickets(rows, true);
    expect(result.rows).toHaveLength(DONE_LANE_LIMIT + 2);
    expect(result.moreCount).toBe(0);
  });
});

describe('typeOf', () => {
  it('trims and lowercases the tracker\'s word', () => {
    expect(typeOf('  Bug ')).toBe('bug');
  });

  it('answers null where the tracker stated no word', () => {
    for (const type of [undefined, null, '', '   ']) expect(typeOf(type)).toBeNull();
  });
});
