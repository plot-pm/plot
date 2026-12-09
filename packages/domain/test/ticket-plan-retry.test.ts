import { describe, expect, it, vi } from 'vitest';

import { answered, failed } from '../src/port-result.js';
import { TICKET_PLAN_RECORD_VERSION, type TicketPlanRecord } from '../src/entities/ticket-plan-record.js';
import type { TicketPlanRecordStore } from '../src/ports/ticket-plan-record.js';
import { ticketPlanRetry, type TicketPlanRetryReadings } from '../src/rules/ticket-plan-retry.js';
import { ticketPlanRun, TICKET_PLAN_START_GRACE_MS } from '../src/rules/ticket-plan-run.js';
import {
  ticketPlanRetryAction,
  ticketPlanRetryAnswerWord,
  ticketPlanRetryKey,
} from '../src/rules/ticket-plan-retry-action.js';
import { ticketPlanRetryAt, type TicketPlanRetryPorts } from '../src/workflows/ticket-plan-retry.js';

const NOW = Date.parse('2026-12-09T12:00:00Z');
const AT = '2026-12-09T10:00:00.000Z';

const settled: TicketPlanRecord = {
  v: TICKET_PLAN_RECORD_VERSION,
  ticket: 'PROJ-12',
  pr: 4001,
  head: 'a'.repeat(40),
  at: AT,
  pid: 321,
  pidStartedAt: Date.parse(AT),
  ended: 'no-plan',
};

const readings = (over: Partial<TicketPlanRetryReadings> = {}): TicketPlanRetryReadings => ({
  key: 'PROJ-12',
  who: 'jwloka',
  record: settled,
  live: 'dead',
  now: NOW,
  planExists: false,
  ...over,
});

const unsettled = (over: Partial<TicketPlanRecord> = {}): TicketPlanRecord => {
  const { ended: _ended, ...rest } = settled;
  return { ...rest, ...over };
};

describe('ticketPlanRetry', () => {
  it('adds retry to a settled record and keeps ended, so ticketPlanRun reads it retry-allowed', () => {
    const answer = ticketPlanRetry({ caller: 'person', ...readings() });
    expect(answer).toEqual({
      ok: true,
      key: 'PROJ-12',
      by: 'jwloka',
      at: new Date(NOW).toISOString(),
      record: { ...settled, retry: { by: 'jwloka', at: new Date(NOW).toISOString() } },
    });
    if (!answer.ok) throw new Error('unreachable');
    expect(answer.record.ended).toBe('no-plan');
    expect(ticketPlanRun({ record: answer.record, now: NOW, live: 'dead' })).toEqual({ run: 'retry-allowed' });
  });

  it('keeps start: lost on a run that never got a pid', () => {
    const { pid: _p, pidStartedAt: _s, ended: _e, ...bare } = settled;
    const lost: TicketPlanRecord = { ...bare, start: 'lost' };
    const answer = ticketPlanRetry({ caller: 'person', ...readings({ record: lost, live: 'unknown' }) });
    expect(answer.ok && answer.record.start).toBe('lost');
    if (!answer.ok) throw new Error('unreachable');
    expect(ticketPlanRun({ record: answer.record, now: NOW, live: 'unknown' })).toEqual({ run: 'retry-allowed' });
  });

  it.each(['unattended', 'fleetd'] as const)('refuses a %s caller as unattended', (caller) => {
    expect(ticketPlanRetry({ caller })).toMatchObject({ ok: false, reason: 'unattended' });
  });

  it('refuses no-record where no record exists', () => {
    expect(ticketPlanRetry({ caller: 'person', ...readings({ record: 'none' }) })).toMatchObject({ ok: false, reason: 'no-record' });
  });

  it('refuses an unreadable record and a failed read as unaskable, never as no-record', () => {
    expect(ticketPlanRetry({ caller: 'person', ...readings({ record: 'unreadable' }) })).toMatchObject({ reason: 'unaskable' });
    expect(ticketPlanRetry({ caller: 'person', ...readings({ record: null }) })).toMatchObject({ reason: 'unaskable' });
  });

  it('refuses run-in-flight for a live pid and for an unknown one', () => {
    for (const live of ['alive', 'unknown'] as const) {
      expect(ticketPlanRetry({ caller: 'person', ...readings({ record: unsettled(), live }) })).toMatchObject({ reason: 'run-in-flight' });
    }
  });

  it('refuses run-in-flight for a record with no pid younger than 10 minutes', () => {
    const young = unsettled({ pid: undefined, pidStartedAt: undefined, at: new Date(NOW - TICKET_PLAN_START_GRACE_MS + 1000).toISOString() });
    expect(ticketPlanRetry({ caller: 'person', ...readings({ record: young, live: 'unknown' }) })).toMatchObject({ reason: 'run-in-flight' });
  });

  it('refuses a record whose time does not parse as unaskable', () => {
    const garbled = unsettled({ pid: undefined, pidStartedAt: undefined, at: 'not a time' });
    expect(ticketPlanRetry({ caller: 'person', ...readings({ record: garbled, live: 'unknown' }) })).toMatchObject({ reason: 'unaskable' });
  });

  it('refuses plan-exists where a plan names the ticket', () => {
    expect(ticketPlanRetry({ caller: 'person', ...readings({ planExists: true }) })).toMatchObject({ reason: 'plan-exists' });
  });

  it('refuses an unread plan search as unaskable rather than allowing the retry', () => {
    expect(ticketPlanRetry({ caller: 'person', ...readings({ planExists: null }) })).toMatchObject({ reason: 'unaskable' });
  });

  it('checks no-record before run-in-flight before plan-exists', () => {
    expect(ticketPlanRetry({ caller: 'person', ...readings({ record: 'none', planExists: true }) })).toMatchObject({ reason: 'no-record' });
    expect(ticketPlanRetry({ caller: 'person', ...readings({ record: unsettled(), live: 'alive', planExists: true }) })).toMatchObject({
      reason: 'run-in-flight',
    });
  });
});

const store = (read: Awaited<ReturnType<TicketPlanRecordStore['read']>>) => ({
  read: vi.fn(async () => read),
  write: vi.fn(async () => answered(undefined)),
});

const ports = (records: TicketPlanRecordStore, over: Partial<TicketPlanRetryPorts> = {}): TicketPlanRetryPorts => ({
  caller: 'person',
  who: 'jwloka',
  records,
  liveness: () => 'dead',
  planExists: async () => false,
  now: () => NOW,
  ...over,
});

describe('ticketPlanRetryAt', () => {
  it('refuses unattended before the record store, the probe or the search is called', async () => {
    const records = store(answered(settled));
    const liveness = vi.fn(() => 'dead' as const);
    const planExists = vi.fn(async () => false);
    const result = await ticketPlanRetryAt(ports(records, { caller: 'unattended', liveness, planExists }), 'PROJ-12');
    expect(result).toMatchObject({ ok: false, reason: 'unattended' });
    expect(records.read).not.toHaveBeenCalled();
    expect(records.write).not.toHaveBeenCalled();
    expect(liveness).not.toHaveBeenCalled();
    expect(planExists).not.toHaveBeenCalled();
  });

  it('writes the record with retry and every other field kept', async () => {
    const records = store(answered(settled));
    const result = await ticketPlanRetryAt(ports(records), 'PROJ-12');
    expect(result).toEqual({ ok: true, key: 'PROJ-12', by: 'jwloka', at: new Date(NOW).toISOString() });
    expect(records.write).toHaveBeenCalledWith({ ...settled, retry: { by: 'jwloka', at: new Date(NOW).toISOString() } });
  });

  it('writes nothing for an unreadable record', async () => {
    const records = store(answered('unreadable'));
    expect(await ticketPlanRetryAt(ports(records), 'PROJ-12')).toMatchObject({ reason: 'unaskable' });
    expect(records.write).not.toHaveBeenCalled();
  });

  it.each([
    ['no-record', store(answered('none')), {}],
    ['unaskable', store(failed()), {}],
    ['run-in-flight', store(answered(unsettled())), { liveness: (): 'alive' => 'alive' }],
    ['plan-exists', store(answered(settled)), { planExists: async (): Promise<boolean | null> => true }],
    ['unaskable', store(answered(settled)), { planExists: async (): Promise<boolean | null> => null }],
  ] as const)('refuses %s and writes nothing', async (reason, records, over) => {
    expect(await ticketPlanRetryAt(ports(records, over), 'PROJ-12')).toMatchObject({ ok: false, reason });
    expect(records.write).not.toHaveBeenCalled();
  });

  it('refuses unaskable where the write fails', async () => {
    const records = { read: async () => answered<TicketPlanRecord | 'none' | 'unreadable'>(settled), write: async () => failed<void>() };
    expect(await ticketPlanRetryAt(ports(records), 'PROJ-12')).toMatchObject({ ok: false, reason: 'unaskable' });
  });
});

describe('ticketPlanRetryAction', () => {
  const on = { enabled: true, reason: null };
  const off = (reason: string) => ({ enabled: false, reason });

  it('enables Retry where the controller would mark the retry', () => {
    expect(ticketPlanRetryAction({ unattended: false, busy: false, key: 'PROJ-12', answer: 'retry' })).toEqual(on);
  });

  it('disables as unattended, then sending, then unread, in that order', () => {
    expect(ticketPlanRetryAction({ unattended: true, busy: true })).toEqual(off('unattended'));
    expect(ticketPlanRetryAction({ unattended: false, busy: true })).toEqual(off('sending'));
    expect(ticketPlanRetryAction({ unattended: false, busy: false, answer: 'retry' })).toEqual(off('unread'));
    expect(ticketPlanRetryAction({ unattended: false, busy: false, key: 'PROJ-12' })).toEqual(off('unread'));
  });

  it.each([
    ['unattended', { caller: 'unattended' as const }],
    ['no-record', { record: 'none' as const }],
    ['run-in-flight', { record: unsettled(), live: 'alive' as const }],
    ['plan-exists', { planExists: true }],
    ['unaskable', { record: 'unreadable' as const }],
  ])('names the same reason the controller refuses with: %s', async (reason, over) => {
    const { caller = 'person', ...rest } = over as { caller?: 'person' | 'unattended' } & Partial<TicketPlanRetryReadings>;
    const r: TicketPlanRetryReadings = readings(rest);
    const exists: boolean | null = r.planExists;
    const live = r.live;
    const records = store(r.record === null ? failed() : answered(r.record));
    const controller = await ticketPlanRetryAt(
      ports(records, { caller, liveness: () => live, planExists: async () => exists }),
      'PROJ-12',
    );
    expect(controller).toMatchObject({ ok: false, reason });
    const control = ticketPlanRetryAction({ unattended: caller === 'unattended', busy: false, key: 'PROJ-12', answer: ticketPlanRetryAnswerWord(r) });
    expect(control).toEqual(off(reason));
  });
});

describe('ticketPlanRetryKey', () => {
  it('reads the key of an opened ticket record and nothing else', () => {
    expect(ticketPlanRetryKey({ v: 1, pr: 4001, ticket: 'opened', id: 'PROJ-12', heads: [] })).toBe('PROJ-12');
    expect(ticketPlanRetryKey({ v: 1, pr: 4001, ticket: 'pending', at: AT })).toBeNull();
    expect(ticketPlanRetryKey('none')).toBeNull();
    expect(ticketPlanRetryKey('unreadable')).toBeNull();
    expect(ticketPlanRetryKey(null)).toBeNull();
  });
});
