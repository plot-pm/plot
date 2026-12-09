import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decodeTicketRecord, encodeTicketRecord, type TicketRecord } from '../src/entities/ticket-record.js';
import { ticketRecordFile, ticketRecordPath } from '../src/adapters/ticket-record/ticket-record-file.js';

const made: string[] = [];
afterEach(() => {
  while (made.length) fs.rmSync(made.pop()!, { recursive: true, force: true });
});
const root = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ticket-record-'));
  made.push(dir);
  return dir;
};

describe('ticketRecordFile', () => {
  it('reads none for a missing file and unreadable for a foreign one', async () => {
    const dir = root();
    const store = ticketRecordFile(dir);
    expect(await store.read(7)).toEqual({ ok: true, value: 'none' });
    fs.mkdirSync(path.dirname(ticketRecordPath(dir, 7)), { recursive: true });
    fs.writeFileSync(ticketRecordPath(dir, 7), '{"v":9}');
    expect(await store.read(7)).toEqual({ ok: true, value: 'unreadable' });
  });

  it('writes, reads back and clears a record keyed by PR', async () => {
    const dir = root();
    const store = ticketRecordFile(dir);
    const record: TicketRecord = { v: 1, pr: 7, ticket: 'opened', id: '#12', heads: ['a'] };
    expect((await store.write(7, record)).ok).toBe(true);
    expect(ticketRecordPath(dir, 7)).toContain(path.join('.plot', 'state', 'tickets', '7.json'));
    expect(await store.read(7)).toEqual({ ok: true, value: record });
    expect((await store.clear(7)).ok).toBe(true);
    expect(await store.read(7)).toEqual({ ok: true, value: 'none' });
    expect((await store.clear(7)).ok).toBe(true);
  });

  it('keeps a route per head through decode, encode and the file', async () => {
    const h1 = '1'.repeat(40);
    const h2 = '2'.repeat(40);
    const record: TicketRecord = { v: 1, pr: 7, ticket: 'opened', id: '#12', heads: [h1, h2], routes: { [h1]: 'next-sprint', [h2]: 'same-sprint' } };
    const decoded = decodeTicketRecord(JSON.stringify(record));
    expect(decoded).toEqual(record);
    expect(decodeTicketRecord(encodeTicketRecord(record))).toEqual(record);
    const store = ticketRecordFile(root());
    expect((await store.write(7, record)).ok).toBe(true);
    expect(await store.read(7)).toEqual({ ok: true, value: record });
  });

  it('reads a record with no routes as before, with no route for any head', () => {
    const decoded = decodeTicketRecord(JSON.stringify({ v: 1, pr: 7, ticket: 'opened', id: '#12', heads: ['a'] }));
    expect(decoded).toEqual({ v: 1, pr: 7, ticket: 'opened', id: '#12', heads: ['a'] });
    expect(decoded !== 'none' && decoded !== 'unreadable' && decoded.ticket === 'opened' && decoded.routes?.['a']).toBeUndefined();
  });

  it('reads a route other than same-sprint or next-sprint as unreadable', () => {
    for (const route of ['ticket', 'fixer', '', 'SAME-SPRINT']) {
      expect(decodeTicketRecord(JSON.stringify({ v: 1, pr: 7, ticket: 'opened', id: '#12', heads: ['a'], routes: { a: route } }))).toBe('unreadable');
    }
  });
});
