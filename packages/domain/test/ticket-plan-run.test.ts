import { describe, expect, it } from 'vitest';

import type { TicketPlanRecord } from '../src/entities/ticket-plan-record.ts';
import { decodeTicketPlanRecord } from '../src/entities/ticket-plan-record.ts';
import { ticketPlanRun } from '../src/rules/ticket-plan-run.ts';

const now = Date.parse('2026-12-09T12:00:00Z');
const minutesAgo = (m: number): string => new Date(now - m * 60_000).toISOString();
const record = (over: Partial<TicketPlanRecord> = {}): TicketPlanRecord => ({
  v: 1,
  ticket: '12',
  pr: 4074,
  head: 'abc',
  at: minutesAgo(1),
  ...over,
});

describe('ticketPlanRun', () => {
  it('reads a record with no pid 9 minutes old as in flight', () => {
    expect(ticketPlanRun({ record: record({ at: minutesAgo(9) }), now, live: 'unknown' })).toEqual({ run: 'in-flight' });
  });

  it('reads a record with no pid 11 minutes old as lost', () => {
    expect(ticketPlanRun({ record: record({ at: minutesAgo(11) }), now, live: 'unknown' })).toEqual({ run: 'lost' });
  });

  it('reads an unparseable record as held, never as none', () => {
    const decoded = decodeTicketPlanRecord('{"v":1,"ticket":');
    expect(decoded).toBe('unreadable');
    expect(ticketPlanRun({ record: 'unreadable', now, live: 'unknown' })).toEqual({ run: 'held' });
  });

  it('reads a future version as unreadable', () => {
    expect(decodeTicketPlanRecord(JSON.stringify({ ...record(), v: 2 }))).toBe('unreadable');
  });

  it('reads a record whose at does not parse as held', () => {
    expect(ticketPlanRun({ record: record({ at: 'yesterday' }), now, live: 'unknown' })).toEqual({ run: 'held' });
  });

  it('reads a live or unreadable pid as in flight, however old', () => {
    const old = record({ at: minutesAgo(600), pid: 42, pidStartedAt: now });
    expect(ticketPlanRun({ record: old, now, live: 'alive' })).toEqual({ run: 'in-flight' });
    expect(ticketPlanRun({ record: old, now, live: 'unknown' })).toEqual({ run: 'in-flight' });
  });

  it('reads a dead pid as an ended run still to settle', () => {
    expect(ticketPlanRun({ record: record({ pid: 42 }), now, live: 'dead' })).toEqual({ run: 'ended', settled: null });
  });

  it('reads a settled record as ended with its outcome', () => {
    expect(ticketPlanRun({ record: record({ pid: 42, ended: 'no-plan' }), now, live: 'alive' })).toEqual({
      run: 'ended',
      settled: 'no-plan',
    });
    expect(ticketPlanRun({ record: record({ start: 'lost', at: minutesAgo(30) }), now, live: 'unknown' })).toEqual({
      run: 'ended',
      settled: 'lost',
    });
  });

  it('reads a settled record with a retry mark as retry-allowed', () => {
    const marked = record({ ended: 'no-plan', retry: { by: 'jwloka', at: minutesAgo(1) } });
    expect(ticketPlanRun({ record: marked, now, live: 'dead' })).toEqual({ run: 'retry-allowed' });
  });
});
