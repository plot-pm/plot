import { describe, expect, it } from 'vitest';
import { stoppedEntryDecision } from '../src/package-entry.ts';

describe('stoppedEntryDecision', () => {
  it('skips a recorded path that does not exist as worktree-gone', () => {
    expect(stoppedEntryDecision({ worktree: '/desks/a', deskExists: false, mergedPr: null })).toEqual({
      kind: 'skip',
      reason: 'worktree-gone',
    });
  });

  it('skips a gone desk whose branch merged as worktree-gone-merged', () => {
    expect(stoppedEntryDecision({ worktree: '/desks/a', deskExists: false, mergedPr: 42 })).toEqual({
      kind: 'skip',
      reason: 'worktree-gone-merged',
    });
  });

  it('restarts a recorded path that exists, merged or not', () => {
    expect(stoppedEntryDecision({ worktree: '/desks/a', deskExists: true, mergedPr: null })).toEqual({ kind: 'restart' });
    expect(stoppedEntryDecision({ worktree: '/desks/a', deskExists: true, mergedPr: 42 })).toEqual({ kind: 'restart' });
  });

  it('restarts an entry with no recorded path', () => {
    expect(stoppedEntryDecision({ worktree: undefined, deskExists: false, mergedPr: 42 })).toEqual({ kind: 'restart' });
    expect(stoppedEntryDecision({ worktree: '', deskExists: false, mergedPr: null })).toEqual({ kind: 'restart' });
  });

  it('restarts where the existence of the path is unread', () => {
    expect(stoppedEntryDecision({ worktree: '/desks/a', deskExists: 'unread', mergedPr: 42 })).toEqual({ kind: 'restart' });
  });
});
