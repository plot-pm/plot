import { describe, expect, it } from 'vitest';
import { restartKept } from '../src/rules/restart-kept.ts';

describe('restartKept', () => {
  it('reads a started restart as done', () => {
    expect(restartKept({ kind: 'started' })).toBe('done');
  });

  it.each(['worker-finished', 'pr-open', 'reached-review', 'merged', 'no-work'])('reads the final refusal %s as done', (reason) => {
    expect(restartKept({ kind: 'refused', reason })).toBe('done');
  });

  it.each(['unattended', 'pr-unanswerable', 'unknown-branch', 'worker-alive', 'loop-alive', 'no-pulse', 'blocked-marker', ''])(
    'keeps a branch refused for %s',
    (reason) => {
      expect(restartKept({ kind: 'refused', reason })).toBe('kept');
    },
  );

  it('keeps a branch whose restart failed', () => {
    expect(restartKept({ kind: 'failed' })).toBe('kept');
  });
});
