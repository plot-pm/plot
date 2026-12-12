import { describe, expect, it } from 'vitest';

import type { BlockingRun } from '../src/entities/build.ts';
import {
  decodeMainRunBlocking,
  encodeMainRunBlocking,
  MAIN_RUN_BLOCKING_VERSION,
  type MainRunBlocking,
} from '../src/entities/main-run-blocking.ts';
import { mainRunBlocked, mainRunBlockedFromFile, mainRunBlockedLine, mainRunBlockedRow } from '../src/rules/main-run-blocked.ts';
import { activeRunsOf, type GhRun } from '../src/rules/runs-for-sha.ts';

const WAIT = 3_600_000;
const NOW = Date.parse('2026-12-10T11:23:00Z');
const HEAD = 'ab7149c0000';

const run = (over: Partial<BlockingRun>): BlockingRun => ({
  id: '48626337709',
  sha: '31bb0ab0000',
  workflow: 'CI',
  status: 'in_progress',
  startedAt: '2026-12-10T10:00:00Z',
  url: 'https://ci/48626337709',
  ...over,
});

describe('mainRunBlocked', () => {
  it('an old in_progress run of another commit is blocking and names id, commit and age', () => {
    const reading = mainRunBlocked([run({})], HEAD, NOW, WAIT);
    expect(reading).toEqual({ run: run({}), ageMs: 83 * 60_000, headSha: HEAD, blocking: true, count: 1 });
    expect(reading !== 'none' && mainRunBlockedLine(reading)).toBe(
      "plot-fleetd: main's CI run 48626337709 for 31bb0ab has run 83 min; the tip ab7149c waits behind it (https://ci/48626337709)",
    );
  });

  it('the head’s own run is never blocking', () => {
    expect(mainRunBlocked([run({ sha: HEAD, status: 'pending' })], HEAD, NOW, WAIT)).toBe('none');
  });

  it('a concluded run is never blocking', () => {
    expect(mainRunBlocked([run({ status: 'completed' })], HEAD, NOW, WAIT)).toBe('none');
  });

  it('a run inside the bound is named with blocking false', () => {
    expect(mainRunBlocked([run({ startedAt: '2026-12-10T11:00:00Z' })], HEAD, NOW, WAIT)).toMatchObject({
      run: { id: '48626337709' },
      ageMs: 23 * 60_000,
      blocking: false,
    });
  });

  it('an unparseable startedAt is named with blocking false', () => {
    for (const startedAt of ['', 'not a time', '2026-12-10T12:00:00Z']) {
      expect(mainRunBlocked([run({ startedAt })], HEAD, NOW, WAIT)).toMatchObject({ run: { startedAt }, ageMs: null, blocking: false, count: 1 });
    }
  });

  it('Go’s zero time reads as no start time and never outranks a started run', () => {
    // Run 124 of corpus/fixtures/github-runs-for-sha/several-workflows.json: queued, not started.
    const queued = run({ id: '124', sha: 'b54cda2', status: 'queued', startedAt: '0001-01-01T00:00:00Z' });
    expect(mainRunBlocked([queued], HEAD, NOW, WAIT)).toMatchObject({ run: { id: '124' }, ageMs: null, blocking: false, count: 1 });
    const started = run({ id: '130', sha: '8ff3473', startedAt: '2026-12-10T11:00:00Z' });
    expect(mainRunBlocked([started, queued], HEAD, NOW, WAIT)).toMatchObject({ run: { id: '130' }, ageMs: 23 * 60_000, blocking: false, count: 2 });
  });

  it('with two blockers the oldest is named and the count is two', () => {
    const newer = run({ id: '2', sha: 'b2', startedAt: '2026-12-10T10:10:00Z' });
    const older = run({ id: '1', sha: 'b1', startedAt: '2026-12-10T09:00:00Z' });
    expect(mainRunBlocked([newer, older], HEAD, NOW, WAIT)).toMatchObject({ run: { id: '1' }, blocking: true, count: 2 });
  });
});

describe('mainRunBlockedFromFile', () => {
  const file = { headSha: HEAD, runs: [run({})], askedAt: '2026-12-10T11:00:00Z' };

  it('names the run where the file is current', () => {
    expect(mainRunBlockedFromFile(file, HEAD, NOW, WAIT)).toEqual(mainRunBlocked(file.runs, HEAD, NOW, WAIT));
  });

  it('names no run where askedAt is older than Checks wait or does not parse', () => {
    for (const askedAt of ['2026-12-10T10:22:59Z', '', 'not a time']) {
      expect(mainRunBlockedFromFile({ ...file, askedAt }, HEAD, NOW, WAIT)).toBe('none');
    }
  });

  it('names no run where the file names a head other than the current reading’s, or there is no reading', () => {
    expect(mainRunBlockedFromFile(file, 'ffff0000', NOW, WAIT)).toBe('none');
    expect(mainRunBlockedFromFile(file, undefined, NOW, WAIT)).toBe('none');
  });
});

describe('mainRunBlockedRow', () => {
  it('names the run, both commits, the age and the run’s address', () => {
    const reading = mainRunBlocked([run({}), run({ id: '2', sha: 'b2', startedAt: '2026-12-10T11:00:00Z' })], HEAD, NOW, WAIT);
    expect(reading !== 'none' && mainRunBlockedRow(reading)).toEqual({
      object: 'run 48626337709',
      where: 'for 31bb0ab · tip ab7149c waits · 1 more',
      status: 'in_progress',
      age: '1h',
      open: { label: 'Open run', url: 'https://ci/48626337709' },
    });
  });
});

describe('mainRunBlockedRow without a parseable age', () => {
  it('shows `?` for the age and no count where the run is the only candidate', () => {
    const reading = mainRunBlocked([run({ startedAt: '' })], HEAD, NOW, WAIT);
    expect(reading !== 'none' && mainRunBlockedRow(reading)).toMatchObject({ where: 'for 31bb0ab · tip ab7149c waits', age: '?' });
    expect(reading !== 'none' && mainRunBlockedLine(reading)).toContain('has run 0 min');
  });
});

describe('the main-run-blocking file', () => {
  const reading: MainRunBlocking = {
    v: MAIN_RUN_BLOCKING_VERSION,
    branch: 'main',
    headSha: HEAD,
    runs: [run({})],
    askedAt: '2026-12-10T11:23:00Z',
  };

  it('reads back what it writes', () => {
    expect(decodeMainRunBlocking(encodeMainRunBlocking(reading))).toEqual(reading);
  });

  it('reads empty, unparseable, other-version and other-shape text as null', () => {
    for (const text of ['', '  \n', '{', JSON.stringify({ ...reading, v: 2 }), JSON.stringify({ ...reading, extra: 1 })]) {
      expect(decodeMainRunBlocking(text)).toBeNull();
    }
  });
});

describe('activeRunsOf', () => {
  it('keeps the unconcluded runs of other commits and reads a missing id and workflow as empty', () => {
    const runs: GhRun[] = [
      { headSha: HEAD, conclusion: null, status: 'in_progress', startedAt: 't0', url: 'u0', databaseId: 1, workflowName: 'CI' },
      { headSha: 'b1', conclusion: 'success', status: 'completed', startedAt: 't1', url: 'u1', databaseId: 2, workflowName: 'CI' },
      { headSha: 'b2', conclusion: null, status: 'queued', startedAt: 't2', url: 'u2' },
      { headSha: 'b3', conclusion: null, status: 'in_progress', startedAt: 't3', url: 'u3', databaseId: 4, workflowName: null },
    ];
    expect(activeRunsOf(runs, HEAD)).toEqual([
      { id: '', sha: 'b2', workflow: '', status: 'queued', startedAt: 't2', url: 'u2' },
      { id: '4', sha: 'b3', workflow: '', status: 'in_progress', startedAt: 't3', url: 'u3' },
    ]);
  });
});
