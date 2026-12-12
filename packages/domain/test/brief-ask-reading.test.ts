import { describe, it, expect } from 'vitest';
import { briefAskReading, type BriefAskReadings } from '../src/rules/brief-ask-reading.ts';
import { branchKey } from '../src/rules/branch-key.ts';

const NONE = { askedAt: null, failed: null, writing: false, spent: null };
const base: BriefAskReadings = { briefPresent: false, asks: [], run: null, spent: null };
const run = (state: 'running' | 'done' | 'failed' | 'unknown', over: Partial<NonNullable<BriefAskReadings['run']>> = {}) => ({
  state, ownBranch: true, logAt: 100, recordedAt: 100, log: '.worktrees/plot-implement-p.log', ...over,
});

describe('briefAskReading', () => {
  it('reads nothing where no asker left a trace', () => {
    expect(briefAskReading(base)).toEqual(NONE);
  });

  it('reads the earliest ask', () => {
    expect(briefAskReading({ ...base, asks: [300, 200] }).askedAt).toBe(200);
  });

  it('reads a running writer of its own branch as writing', () => {
    expect(briefAskReading({ ...base, run: run('running') })).toEqual({ ...NONE, askedAt: 100, writing: true });
    expect(briefAskReading({ ...base, run: run('running', { ownBranch: false }) }).writing).toBe(false);
  });

  it('reads a failure unless a newer ask followed it', () => {
    expect(briefAskReading({ ...base, run: run('failed') }).failed).toBe('.worktrees/plot-implement-p.log');
    expect(briefAskReading({ ...base, asks: [200], run: run('failed') }).failed).toBeNull();
  });

  it('reads nothing where the brief is present, whatever the run and the spent record say', () => {
    const spent = { ends: 2, log: 'x.log' };
    expect(briefAskReading({ briefPresent: true, asks: [100], run: run('failed'), spent })).toEqual(NONE);
    expect(briefAskReading({ briefPresent: true, asks: [], run: run('running'), spent: null })).toEqual(NONE);
  });

  it('keeps the reading where the brief was not read', () => {
    expect(briefAskReading({ ...base, briefPresent: null, run: run('failed') }).failed).not.toBeNull();
  });
});

describe('branchKey', () => {
  it('keeps branches with one last segment apart', () => {
    expect(branchKey('feature/x')).toBe('feature--x');
    expect(branchKey('feature/x')).not.toBe(branchKey('bug/x'));
  });
});
