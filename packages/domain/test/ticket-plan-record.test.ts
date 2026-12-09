import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  decodeTicketPlanRecord,
  encodeTicketPlanRecord,
  type TicketPlanRecord,
} from '../src/entities/ticket-plan-record.js';
import {
  ticketPlanRecordFile,
  ticketPlanRecordPath,
  ticketPlanRecordStem,
} from '../src/adapters/ticket-plan-record/ticket-plan-record-file.js';

const made: string[] = [];
afterEach(() => {
  while (made.length) fs.rmSync(made.pop()!, { recursive: true, force: true });
});
const root = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ticket-plan-record-'));
  made.push(dir);
  return dir;
};

const record: TicketPlanRecord = {
  v: 1,
  ticket: 'PROJ-123',
  pr: 4074,
  head: 'abc123',
  at: '2026-12-09T12:00:00.000Z',
  pid: 42,
  pidStartedAt: 1765281600000,
  ended: 'plan-written',
};

describe('decodeTicketPlanRecord', () => {
  it('reads empty text as no record', () => {
    expect(decodeTicketPlanRecord('')).toBe('none');
    expect(decodeTicketPlanRecord('  \n')).toBe('none');
  });

  it('reads text that is not JSON as unreadable', () => {
    expect(decodeTicketPlanRecord('{not json')).toBe('unreadable');
  });

  it('reads another version or an extra field as unreadable', () => {
    expect(decodeTicketPlanRecord(JSON.stringify({ ...record, v: 2 }))).toBe('unreadable');
    expect(decodeTicketPlanRecord(JSON.stringify({ ...record, extra: true }))).toBe('unreadable');
  });

  it('round-trips an encoded record', () => {
    const text = encodeTicketPlanRecord(record);
    expect(text.endsWith('\n')).toBe(true);
    expect(decodeTicketPlanRecord(text)).toEqual(record);
  });
});

describe('ticketPlanRecordFile', () => {
  it('names the file by the key, with a leading # removed', () => {
    expect(ticketPlanRecordStem('#12')).toBe('12');
    expect(ticketPlanRecordStem('PROJ-123')).toBe('PROJ-123');
    expect(ticketPlanRecordStem('../x')).toBeNull();
    expect(ticketPlanRecordPath('/r', '../x')).toBeNull();
    expect(ticketPlanRecordPath('/r', '#12')).toBe(path.join('/r', '.plot', 'state', 'ticket-plans', '12.json'));
  });

  it('reads none for a missing file and unreadable for a foreign one', async () => {
    const dir = root();
    const store = ticketPlanRecordFile(dir);
    expect(await store.read('12')).toEqual({ ok: true, value: 'none' });
    const file = ticketPlanRecordPath(dir, '12')!;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"v":9}');
    expect(await store.read('12')).toEqual({ ok: true, value: 'unreadable' });
  });

  it('writes and reads back a record', async () => {
    const store = ticketPlanRecordFile(root());
    expect((await store.write(record)).ok).toBe(true);
    expect(await store.read('PROJ-123')).toEqual({ ok: true, value: record });
  });

  it('leaves one whole record when two writes run at once', async () => {
    const store = ticketPlanRecordFile(root());
    const other = { ...record, ended: undefined, pid: 43 };
    for (let i = 0; i < 20; i += 1) {
      const [a, b] = await Promise.all([store.write(record), store.write(other)]);
      expect(a.ok && b.ok).toBe(true);
      const read = await store.read('PROJ-123');
      expect(read.ok && typeof read.value === 'object').toBe(true);
    }
  });

  it('fails a read or write for a key that is not safe as a file name', async () => {
    const store = ticketPlanRecordFile(root());
    expect((await store.read('../x')).ok).toBe(false);
    expect((await store.write({ ...record, ticket: '../x' })).ok).toBe(false);
  });
});
