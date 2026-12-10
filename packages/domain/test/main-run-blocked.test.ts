import { describe, expect, it } from 'vitest';

import type { BlockingRun } from '../src/entities/build.js';
import { mainRunBlocked, mainRunBlockedLine, mainRunBlockedRow } from '../src/rules/main-run-blocked.js';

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

  it('with two blockers the oldest is named and the count is two', () => {
    const newer = run({ id: '2', sha: 'b2', startedAt: '2026-12-10T10:10:00Z' });
    const older = run({ id: '1', sha: 'b1', startedAt: '2026-12-10T09:00:00Z' });
    expect(mainRunBlocked([newer, older], HEAD, NOW, WAIT)).toMatchObject({ run: { id: '1' }, blocking: true, count: 2 });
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
