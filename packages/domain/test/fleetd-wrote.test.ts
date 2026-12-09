import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ticketPlanRecordFile } from '../src/adapters/ticket-plan-record/ticket-plan-record-file.js';
import type { TicketPlanRecord } from '../src/entities/ticket-plan-record.js';
import { answered, failed } from '../src/port-result.js';
import { fleetdWroteKeys, fleetdWroteOf, fleetdWroteOver } from '../src/rules/fleetd-wrote.js';

const record = (ticket: string): TicketPlanRecord => ({ v: 1, ticket, pr: 7, head: 'a'.repeat(40), at: '2026-12-09T10:00:00Z' });

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fleetd-wrote-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The answer for a plan whose `Issue:` names `issues`, read from the store under `root`. */
const wroteFor = async (issues: readonly (string | number)[]) => {
  const store = ticketPlanRecordFile(root);
  const answers = [];
  for (const key of fleetdWroteKeys(issues)) answers.push({ key, wrote: fleetdWroteOf(await store.read(key)) });
  return fleetdWroteOver(answers);
};

describe('fleetdWroteOf', () => {
  it('answers yes for a record, no for none, unread for unreadable and a failed read', () => {
    expect(fleetdWroteOf(answered(record('12')))).toBe('yes');
    expect(fleetdWroteOf(answered('none'))).toBe('no');
    expect(fleetdWroteOf(answered('unreadable'))).toBe('unread');
    expect(fleetdWroteOf(failed())).toBe('unread');
  });
});

describe('fleetdWroteKeys', () => {
  it('drops a leading #, an empty value and an unsafe key', () => {
    expect(fleetdWroteKeys(['#12', '12', '', '../x', 'PROJ-123', 7])).toEqual(['12', 'PROJ-123', '7']);
  });
});

describe('fleetd wrote a plan, read from the start record file', () => {
  it('answers yes for key #12 against Issue: 12', async () => {
    expect((await ticketPlanRecordFile(root).write(record('#12'))).ok).toBe(true);
    expect(await wroteFor(['12'])).toEqual({ fleetdWrote: 'yes', ticket: '12' });
  });

  it('answers yes for key PROJ-123 against Issue: PROJ-123', async () => {
    expect((await ticketPlanRecordFile(root).write(record('PROJ-123'))).ok).toBe(true);
    expect(await wroteFor(['PROJ-123'])).toEqual({ fleetdWrote: 'yes', ticket: 'PROJ-123' });
  });

  it('answers no where no file exists', async () => {
    expect(await wroteFor(['12'])).toEqual({ fleetdWrote: 'no' });
  });

  it('answers no for an empty Issue:', async () => {
    expect(await wroteFor([])).toEqual({ fleetdWrote: 'no' });
  });

  it('answers unread for a file that does not decode, never no', async () => {
    mkdirSync(join(root, '.plot', 'state', 'ticket-plans'), { recursive: true });
    writeFileSync(join(root, '.plot', 'state', 'ticket-plans', '12.json'), '{"v": 99}\n');
    expect(await wroteFor(['12'])).toEqual({ fleetdWrote: 'unread' });
  });

  it('answers yes where one of two tickets has a record and the other is unreadable', async () => {
    mkdirSync(join(root, '.plot', 'state', 'ticket-plans'), { recursive: true });
    writeFileSync(join(root, '.plot', 'state', 'ticket-plans', '12.json'), 'not json');
    expect((await ticketPlanRecordFile(root).write(record('13'))).ok).toBe(true);
    expect(await wroteFor(['12', '13'])).toEqual({ fleetdWrote: 'yes', ticket: '13' });
  });
});
