import { describe, expect, it } from 'vitest';
import type { ShapeRoundRecord } from '../src/entities/shape-round-record.js';
import { shapeRoundNext } from '../src/rules/shape-round-next.js';
import { shapeRoundPrompt } from '../src/rules/shape-round-prompt.js';

const NOW = Date.parse('2026-12-09T12:00:00Z');
const HEAD = 'a'.repeat(40);
const HEAD2 = 'b'.repeat(40);
const base: ShapeRoundRecord = { v: 1, plan: 'p', head: HEAD, at: new Date(NOW - 60_000).toISOString() };

const next = (over: Partial<Parameters<typeof shapeRoundNext>[0]> = {}) =>
  shapeRoundNext({ record: 'none', head: HEAD, juror: 'absent', command: true, live: 'unknown', now: NOW, ...over });

describe('shapeRoundNext', () => {
  it('starts a round for a head with no record and no juror file', () => {
    expect(next()).toEqual({ next: 'start' });
  });

  it('answers no-command where no usable Interrogate command exists', () => {
    expect(next({ command: false })).toEqual({ next: 'no-command' });
  });

  it('starts nothing for a juror letter, an ambiguous round or an unreadable juror file', () => {
    expect(next({ juror: 'letter' })).toEqual({ next: 'skip', why: 'juror-letter' });
    expect(next({ juror: 'ambiguous' })).toEqual({ next: 'skip', why: 'juror-ambiguous' });
    expect(next({ juror: 'unreadable' })).toEqual({ next: 'skip', why: 'juror-unreadable' });
  });

  it('holds an unreadable or unread record rather than starting a second round', () => {
    expect(next({ record: 'unreadable' })).toEqual({ next: 'skip', why: 'held' });
    expect(next({ record: 'unread' })).toEqual({ next: 'skip', why: 'held' });
  });

  it('starts nothing for a settled record of the same head', () => {
    expect(next({ record: { ...base, ended: 'x' } })).toEqual({ next: 'skip', why: 'settled' });
    expect(next({ record: { ...base, start: 'no-command' }, command: true })).toEqual({ next: 'skip', why: 'settled' });
  });

  it('reads a live or unanswerable pid of the same head as in flight', () => {
    expect(next({ record: { ...base, pid: 7 }, live: 'alive' })).toEqual({ next: 'skip', why: 'in-flight' });
    expect(next({ record: { ...base, pid: 7 }, live: 'unknown' })).toEqual({ next: 'skip', why: 'in-flight' });
  });

  it('settles ended with the time where the pid no longer lives', () => {
    expect(next({ record: { ...base, pid: 7 }, live: 'dead' })).toEqual({
      next: 'settle',
      fields: { ended: new Date(NOW).toISOString() },
    });
  });

  it('settles lost a record with no pid older than the start grace', () => {
    const old = { ...base, at: new Date(NOW - 11 * 60_000).toISOString() };
    expect(next({ record: old })).toEqual({ next: 'settle', fields: { start: 'lost' } });
    expect(next({ record: base })).toEqual({ next: 'skip', why: 'in-flight' });
    expect(next({ record: { ...base, at: 'garbage' } })).toEqual({ next: 'skip', why: 'held' });
  });

  it('starts one more round on a new head once the old round is settled or gone', () => {
    expect(next({ head: HEAD2, record: { ...base, ended: 'x' } })).toEqual({ next: 'start' });
    expect(next({ head: HEAD2, record: { ...base, pid: 7 }, live: 'dead' })).toEqual({ next: 'start' });
  });

  it('holds a new head while the old head round still runs', () => {
    expect(next({ head: HEAD2, record: { ...base, pid: 7 }, live: 'alive' })).toEqual({ next: 'skip', why: 'in-flight' });
    expect(next({ head: HEAD2, record: base })).toEqual({ next: 'skip', why: 'in-flight' });
  });
});

describe('shapeRoundPrompt', () => {
  it('names the skill, the plan, the shape round files and the branch it pushes to', () => {
    const text = shapeRoundPrompt({ planPath: 'docs/plans/2026-12-08-x.md', branch: 'idea/x', head: HEAD });
    expect(text.split('\n')[0]).toBe('/challenge-the-plan docs/plans/2026-12-08-x.md');
    expect(text).toContain('.plot/panels/2026-12-08-x/shape-r<N>-shape-and-slices.md');
    expect(text).toContain('.plot/panels/2026-12-08-x/shape-r<N>-panel.md');
    expect(text).toContain('git push origin HEAD:idea/x');
  });
});
