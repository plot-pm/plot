import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { prHoldPersonAt } from '../src/adapters/pr-hold-person/pr-hold-person-file.js';
import type { PrHoldPersonRecord } from '../src/entities/pr-hold-person.js';
import { answered } from '../src/port-result.js';
import { prPersonHold } from '../src/rules/pr-hold-person.js';

const hold = (over: Partial<PrHoldPersonRecord> = {}): PrHoldPersonRecord => ({
  v: 1, pr: 12, act: 'hold', at: '2026-12-06T21:53:42.000Z', by: 'jwloka', reason: 'waiting on the customer', ...over,
});

describe('prPersonHold', () => {
  it('holds while the record reads hold, however old its at is', () => {
    expect(prPersonHold(12, { kind: 'record', record: hold({ at: '2001-01-01T00:00:00.000Z' }) })).toEqual({
      holds: true, word: 'person-hold', pr: 12, since: '2001-01-01T00:00:00.000Z', by: 'jwloka', reason: 'waiting on the customer',
    });
  });

  it('holds a record whose at does not parse: the rule reads no clock', () => {
    expect(prPersonHold(12, { kind: 'record', record: hold({ at: 'not a time' }) })).toMatchObject({ holds: true, word: 'person-hold' });
  });

  it('holds nothing for a lift', () => {
    expect(prPersonHold(12, { kind: 'record', record: hold({ act: 'lift', reason: '' }) })).toEqual({ holds: false, reason: 'lifted' });
  });

  it('holds nothing for a missing file', () => {
    expect(prPersonHold(12, { kind: 'absent' })).toEqual({ holds: false, reason: 'no-record' });
  });

  it('holds an unreadable file as pr-hold-unreadable', () => {
    expect(prPersonHold(12, { kind: 'unreadable' })).toEqual({
      holds: true, word: 'pr-hold-unreadable', pr: 12, since: null, by: null, reason: 'pr-hold-unreadable',
    });
  });
});

describe('prHoldPersonAt', () => {
  let dir = '';
  beforeEach(() => {
    dir = join(mkdtempSync(join(tmpdir(), 'plot-pr-hold-')), 'pr-hold');
  });
  afterEach(() => {
    if (dir !== '') rmSync(join(dir, '..'), { recursive: true, force: true });
    dir = '';
  });

  const holdOf = async (pr: number) => {
    const read = await prHoldPersonAt(dir).read(pr);
    if (!read.ok) throw new Error('read failed');
    return prPersonHold(pr, read.value);
  };

  it('reads a missing directory and a missing file as absent, which holds nothing', async () => {
    expect(await prHoldPersonAt(dir).read(12)).toEqual(answered({ kind: 'absent' }));
    expect(await holdOf(12)).toEqual({ holds: false, reason: 'no-record' });
  });

  it('creates the directory on write and reads the record back', async () => {
    expect((await prHoldPersonAt(dir).write(hold())).ok).toBe(true);
    expect(await prHoldPersonAt(dir).read(12)).toEqual(answered({ kind: 'record', record: hold() }));
    expect(await holdOf(12)).toMatchObject({ holds: true, word: 'person-hold' });
  });

  it('a lift holds nothing, and a hold written after it holds again', async () => {
    const store = prHoldPersonAt(dir);
    await store.write(hold());
    await store.write(hold({ act: 'lift', reason: '' }));
    expect(await holdOf(12)).toEqual({ holds: false, reason: 'lifted' });
    await store.write(hold({ at: '2026-12-07T08:00:00.000Z' }));
    expect(await holdOf(12)).toMatchObject({ holds: true, since: '2026-12-07T08:00:00.000Z' });
  });

  it('a hold on PR 12 does not change what PR 13 reads', async () => {
    await prHoldPersonAt(dir).write(hold());
    expect(await holdOf(13)).toEqual({ holds: false, reason: 'no-record' });
    expect(readdirSync(dir).sort()).toEqual(['12.json']);
  });

  it.each([
    ['unparseable', '{"v": 1, "pr": 12,'],
    ['empty', ''],
    ['another version', JSON.stringify({ ...hold(), v: 2 })],
    ['another shape', JSON.stringify({ ...hold(), extra: true })],
    ['another PR in the content', JSON.stringify(hold({ pr: 99 }))],
  ])('reads an existing %s file as unreadable, which holds the PR', async (_name, text) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '12.json'), text);
    expect(await prHoldPersonAt(dir).read(12)).toEqual(answered({ kind: 'unreadable' }));
    expect(await holdOf(12)).toMatchObject({ holds: true, word: 'pr-hold-unreadable', pr: 12, reason: 'pr-hold-unreadable' });
  });

  it('answers failed, not absent, where the read itself breaks', async () => {
    mkdirSync(join(dir, '12.json'), { recursive: true });
    expect((await prHoldPersonAt(dir).read(12)).ok).toBe(false);
  });

  it('writes through a temp file and a rename: a successful write leaves only the record', async () => {
    await prHoldPersonAt(dir).write(hold());
    expect(readdirSync(dir)).toEqual(['12.json']);
    expect(JSON.parse(readFileSync(join(dir, '12.json'), 'utf8'))).toEqual(hold());
  });

  it('an interrupted write answers failed and leaves no half file', async () => {
    mkdirSync(join(dir, '12.json', 'occupied'), { recursive: true });
    expect((await prHoldPersonAt(dir).write(hold())).ok).toBe(false);
    expect(readdirSync(dir)).toEqual(['12.json']);
    expect(readdirSync(join(dir, '12.json'))).toEqual(['occupied']);
  });
});
