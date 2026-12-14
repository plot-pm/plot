import { describe, it, expect } from 'vitest';
import { rowsFromPulse } from '../../src/server/fleet.ts';
import { sliceRowReading } from '../../src/app/lib/agent-rows/slice-reading.ts';
import { AgentRowSchema, type AgentRow, type FleetReading } from '../../src/contract/schema.ts';

// A SLICE WHOSE DECLARED `Base:` DOES NOT READ SHOWS ITS HOLD.
//
// `docs/plans/2026-12-14-a-slice-is-cut-from-its-plans-base.md`, slice 4:
// fleetd holds such a slice as `base-unreadable`, and the Delivery row must
// not offer a Dispatch that fleetd then refuses.

const HELD = '2026-12-01-held-plan.md';
const OTHER = '2026-12-02-other-plan.md';

const branch = (name: string) => ({
  branch: name, state: 'open', deferred: false, claimed: '', worker: 'none', worker_pid: '', worker_exit: '',
});

const pulse = {
  generated: '2026-12-14T12:00:00Z',
  root: '/repo',
  main: 'main',
  head: 'abc1234',
  plans: [
    { file: HELD, phase: 'approved', slices: [{ name: 'One', verdict: 'eligible', branches: [branch('feature/held-a'), branch('feature/held-b')] }] },
    { file: OTHER, phase: 'approved', slices: [{ name: 'Two', verdict: 'eligible', branches: [branch('feature/other')] }] },
  ],
  summary: { plans: 2, waves: 2, branches: 3, claimed: 0, eligible: 2, blocked: 0, deferred: 0 },
} as never as FleetReading;

const rowsWith = (baseHolds?: Map<string, 'base-unreadable'>): AgentRow[] =>
  rowsFromPulse(
    pulse, new Map(), 'plot', 30, new Map(), '', null, Date.parse('2026-12-14T12:00:00Z'),
    null, null, null, null, null, undefined, null, null, undefined, null, null, undefined, null, null, null,
    baseHolds,
  );

const holdOf = (rows: AgentRow[]) => Object.fromEntries(rows.map((r) => [r.branch, r.baseHold ?? null]));

describe('rowsFromPulse — the base hold', () => {
  it('writes baseHold on every branch row of a held plan and on no row of another plan', () => {
    expect(holdOf(rowsWith(new Map([[HELD, 'base-unreadable']])))).toEqual({
      'feature/held-a': 'base-unreadable',
      'feature/held-b': 'base-unreadable',
      'feature/other': null,
    });
  });

  it('writes no baseHold where the map holds no plan, or where no map is passed', () => {
    for (const rows of [rowsWith(new Map()), rowsWith()]) {
      expect(rows.length).toBe(3);
      expect(rows.every((r) => !('baseHold' in r))).toBe(true);
    }
  });
});

describe('AgentRowSchema — baseHold', () => {
  const [row] = rowsWith();
  it('parses a row without baseHold and a row with it', () => {
    expect(AgentRowSchema.parse(row).baseHold).toBeUndefined();
    expect(AgentRowSchema.parse({ ...row, baseHold: 'base-unreadable' }).baseHold).toBe('base-unreadable');
  });

  it('refuses any other value', () => {
    expect(AgentRowSchema.safeParse({ ...row, baseHold: 'base-mismatch' }).success).toBe(false);
    expect(AgentRowSchema.safeParse({ ...row, baseHold: '' }).success).toBe(false);
  });
});

describe('sliceRowReading — the base hold', () => {
  const r = (name: string, over: Partial<AgentRow> = {}) =>
    ({ branch: name, state: 'open', startability: 'start-work', note: '', ...over }) as const;

  it('reads a slice whose every row carries baseHold as held, naming base-unreadable, with no dispatch', () => {
    const reading = sliceRowReading('eligible', [r('a', { baseHold: 'base-unreadable' }), r('b', { baseHold: 'base-unreadable' })]);
    expect(reading.held).toBe(true);
    expect(reading.note).toContain('base-unreadable');
    expect(reading.baseHold).toBe(reading.note);
    expect(reading.dispatch).toBe(false);
  });

  it('reads a slice where only some rows carry baseHold as before', () => {
    expect(sliceRowReading('eligible', [r('a', { baseHold: 'base-unreadable' }), r('b')]))
      .toEqual(sliceRowReading('eligible', [r('a'), r('b')]));
  });

  it('keeps the foreign answer where the rows also carry foreignReason', () => {
    const foreign = 'not startable here: it lives in o/r';
    const reading = sliceRowReading('eligible', [r('a', { baseHold: 'base-unreadable', foreignReason: foreign })]);
    expect(reading.word).toBe('foreign');
    expect(reading.note).toBe(foreign);
    expect(reading.baseHold).toBeUndefined();
  });
});
