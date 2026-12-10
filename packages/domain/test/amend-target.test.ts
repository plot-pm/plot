import { describe, expect, it } from 'vitest';
import { amendInstruction, amendTarget, type AmendDesk, type AmendReadings } from '../src/rules/amend-target.js';

const desk = (over: Partial<AmendDesk> = {}): AmendDesk => ({
  pr: { kind: 'open', number: 42, head: 'abc123' },
  blockedMarker: false,
  fixerInFlight: false,
  loop: { kind: 'none' },
  loopWaitsFree: false,
  ...over,
});

const readings = (over: Partial<AmendReadings> = {}): AmendReadings => ({
  caller: 'person',
  lookup: 'listed',
  worktree: '/w/desk',
  desk: desk(),
  ...over,
});

const alive = { kind: 'alive', pid: '4242', source: 'pid-file' } as const;

describe('amendTarget', () => {
  it('amends a slice with an open PR, no marker, no fixer in flight and no live loop', () => {
    expect(amendTarget(readings())).toEqual({ kind: 'amend', pr: 42, head: 'abc123' });
  });

  it('answers read-desk where every refusal that needs no read has passed and the desk is unread', () => {
    expect(amendTarget(readings({ desk: null }))).toEqual({ kind: 'read-desk' });
  });

  it('stops a free-waiting loop rather than refusing it', () => {
    expect(amendTarget(readings({ desk: desk({ loop: alive, loopWaitsFree: true }) }))).toEqual({
      kind: 'amend',
      pr: 42,
      head: 'abc123',
      stop: { pid: '4242' },
    });
  });

  it('answers every refusal by its own name', () => {
    const reason = (r: AmendReadings) => {
      const t = amendTarget(r);
      return t.kind === 'refused' ? t.reason : t.kind;
    };
    expect(reason(readings({ caller: 'unattended' }))).toBe('unattended');
    expect(reason(readings({ lookup: 'no-pulse' }))).toBe('no-pulse');
    expect(reason(readings({ lookup: 'pulse-partial' }))).toBe('pulse-partial');
    expect(reason(readings({ lookup: 'unknown-branch' }))).toBe('unknown-branch');
    expect(reason(readings({ worktree: '' }))).toBe('no-worktree');
    expect(reason(readings({ desk: desk({ pr: { kind: 'none' } }) }))).toBe('no-pr');
    expect(reason(readings({ desk: desk({ pr: { kind: 'merged', number: 42 } }) }))).toBe('pr-merged');
    expect(reason(readings({ desk: desk({ pr: { kind: 'closed', number: 42 } }) }))).toBe('pr-closed');
    expect(reason(readings({ desk: desk({ pr: { kind: 'unanswerable' } }) }))).toBe('pr-unanswerable');
    expect(reason(readings({ desk: desk({ blockedMarker: true }) }))).toBe('blocked-marker');
    expect(reason(readings({ desk: desk({ fixerInFlight: true }) }))).toBe('fixer-in-flight');
    expect(reason(readings({ desk: desk({ loop: alive }) }))).toBe('loop-alive');
  });

  // One case per adjacent pair in the plan's order: each reading holds both
  // refusals and must answer the earlier one.
  describe('asks in the plan order', () => {
    const cases: Array<[string, AmendReadings]> = [
      ['unattended', readings({ caller: 'unattended', lookup: 'no-pulse' })],
      ['no-pulse', readings({ lookup: 'no-pulse', worktree: '' })],
      ['pulse-partial', readings({ lookup: 'pulse-partial', worktree: '' })],
      ['unknown-branch', readings({ lookup: 'unknown-branch', worktree: '' })],
      ['no-worktree', readings({ worktree: '', desk: desk({ pr: { kind: 'none' } }) })],
      ['no-pr', readings({ desk: desk({ pr: { kind: 'none' }, blockedMarker: true }) })],
      ['pr-merged', readings({ desk: desk({ pr: { kind: 'merged', number: 42 }, blockedMarker: true }) })],
      ['pr-closed', readings({ desk: desk({ pr: { kind: 'closed', number: 42 }, blockedMarker: true }) })],
      ['pr-unanswerable', readings({ desk: desk({ pr: { kind: 'unanswerable' }, blockedMarker: true }) })],
      ['blocked-marker', readings({ desk: desk({ blockedMarker: true, fixerInFlight: true }) })],
      ['fixer-in-flight', readings({ desk: desk({ fixerInFlight: true, loop: alive }) })],
    ];
    for (const [expected, r] of cases) {
      it(`answers ${expected} first`, () => {
        expect(amendTarget(r)).toMatchObject({ kind: 'refused', reason: expected });
      });
    }

    it('refuses unattended before it asks for the desk', () => {
      expect(amendTarget(readings({ caller: 'unattended', desk: null }))).toMatchObject({ kind: 'refused', reason: 'unattended' });
    });
  });

  it('carries the PR number on a PR-specific refusal', () => {
    expect(amendTarget(readings({ desk: desk({ pr: { kind: 'merged', number: 77 } }) }))).toEqual({ kind: 'refused', reason: 'pr-merged', pr: 77 });
  });
});

describe('amendInstruction', () => {
  it('names the open PR, the held files and the supersession, then the person text', () => {
    const text = amendInstruction('bug/x', 42, '  Rename the flag.  ', ['src/a.ts', 'docs/b.md']);
    expect(text).toContain('Pull request #42 for `bug/x` is open');
    expect(text).toContain('Never open a second pull request');
    expect(text).toContain('- `src/a.ts`');
    expect(text).toContain('- `docs/b.md`');
    expect(text).toContain("a person's edits");
    expect(text).toContain('supersedes the plan');
    expect(text.endsWith('Rename the flag.')).toBe(true);
  });

  it('says the files could not be listed where the read failed', () => {
    const text = amendInstruction('bug/x', 42, 'Do it.', null);
    expect(text).toContain('could not be listed');
    expect(text).not.toContain('- `');
  });

  it('says the desk holds no uncommitted files where the list is empty', () => {
    expect(amendInstruction('bug/x', 42, 'Do it.', [])).toContain('holds no uncommitted files');
  });
});
