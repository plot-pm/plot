import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  decodeShapeRoundRecord,
  encodeShapeRoundRecord,
  type ShapeRoundRecord,
} from '../src/entities/shape-round-record.js';
import { shapeRoundRecordFile, shapeRoundRecordPath } from '../src/adapters/shape-round-record/shape-round-record-file.js';

const made: string[] = [];
afterEach(() => {
  while (made.length) fs.rmSync(made.pop()!, { recursive: true, force: true });
});
const root = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shape-round-record-'));
  made.push(dir);
  return dir;
};

const record: ShapeRoundRecord = { v: 1, plan: '2026-12-08-a-plan', head: 'abc123', at: '2026-12-09T12:00:00.000Z' };

describe('decodeShapeRoundRecord', () => {
  it('reads empty text as none', () => {
    expect(decodeShapeRoundRecord('')).toBe('none');
    expect(decodeShapeRoundRecord('  \n')).toBe('none');
  });

  it('reads text that is not JSON as unreadable', () => {
    expect(decodeShapeRoundRecord('{not json')).toBe('unreadable');
  });

  it('reads a foreign version as unreadable, never as none', () => {
    expect(decodeShapeRoundRecord(JSON.stringify({ ...record, v: 2 }))).toBe('unreadable');
  });

  it('reads an unknown field and an unknown start word as unreadable', () => {
    expect(decodeShapeRoundRecord(JSON.stringify({ ...record, extra: 1 }))).toBe('unreadable');
    expect(decodeShapeRoundRecord(JSON.stringify({ ...record, start: 'maybe' }))).toBe('unreadable');
  });

  it('round-trips a settled record through encode', () => {
    const full: ShapeRoundRecord = { ...record, pid: 42, pidStartedAt: 1000, ended: '2026-12-09T13:00:00.000Z' };
    expect(decodeShapeRoundRecord(encodeShapeRoundRecord(full))).toEqual(full);
    const none: ShapeRoundRecord = { ...record, start: 'no-command' };
    expect(decodeShapeRoundRecord(encodeShapeRoundRecord(none))).toEqual(none);
  });
});

describe('shapeRoundRecordFile', () => {
  it('reads none where no file exists, and the record once written', async () => {
    const repo = root();
    const store = shapeRoundRecordFile(repo);
    expect(await store.read(record.plan)).toEqual({ ok: true, value: 'none' });
    expect((await store.write(record)).ok).toBe(true);
    expect(await store.read(record.plan)).toEqual({ ok: true, value: record });
    expect(fs.existsSync(path.join(repo, '.plot', 'state', 'shape-rounds', `${record.plan}.json`))).toBe(true);
  });

  it('reads a file of a foreign version as unreadable', async () => {
    const repo = root();
    const file = shapeRoundRecordPath(repo, record.plan)!;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ ...record, v: 9 }));
    expect(await shapeRoundRecordFile(repo).read(record.plan)).toEqual({ ok: true, value: 'unreadable' });
  });

  it('fails a basename that is not safe as a file name', async () => {
    const store = shapeRoundRecordFile(root());
    expect(shapeRoundRecordPath('/r', '../x')).toBeNull();
    expect((await store.read('../x')).ok).toBe(false);
    expect((await store.write({ ...record, plan: '.hidden' })).ok).toBe(false);
  });
});
