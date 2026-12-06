import { describe, it, expect } from 'vitest';
import { markReadyDecision, type MarkReadyReadings } from '../src/rules/mark-ready.js';
import type { AgentState } from '../src/entities/agent.js';

const SHA = 'abc1234';

const readings = (over: Partial<MarkReadyReadings> = {}): MarkReadyReadings => ({
  worker: 'finished',
  prOpen: true,
  draft: true,
  headSha: SHA,
  lastPushSha: SHA,
  held: false,
  ...over,
});

describe('markReadyDecision — one worker state per test', () => {
  const NOT_FINISHED: readonly AgentState[] = ['running', 'failed', 'ended', 'stalled', 'waiting', 'none', 'elsewhere'];

  it('answers true for finished with an open draft whose head matches the last push', () => {
    expect(markReadyDecision(readings({ worker: 'finished' }))).toBe(true);
  });

  for (const worker of NOT_FINISHED) {
    it(`answers false for ${worker}`, () => {
      expect(markReadyDecision(readings({ worker }))).toBe(false);
    });
  }
});

describe('markReadyDecision — head must equal the last push', () => {
  it('answers false when the PR head moved past the agent\'s last push', () => {
    expect(markReadyDecision(readings({ headSha: 'moved-on', lastPushSha: SHA }))).toBe(false);
  });
});

describe('markReadyDecision — not a draft', () => {
  it('answers false for an already-ready (non-draft) open PR', () => {
    expect(markReadyDecision(readings({ draft: false }))).toBe(false);
  });

  it('answers false for a closed PR', () => {
    expect(markReadyDecision(readings({ prOpen: false }))).toBe(false);
  });
});

describe('markReadyDecision — absent is not false read as true', () => {
  it('answers false when the PR head could not be read', () => {
    expect(markReadyDecision(readings({ headSha: undefined }))).toBe(false);
  });
});

describe('markReadyDecision — a short host head against a full push', () => {
  const FULL = '0123456789abcdef0123456789abcdef01234567';

  it('answers true for a 12-character head that prefixes the 40-character push', () => {
    expect(markReadyDecision(readings({ headSha: FULL.slice(0, 12), lastPushSha: FULL }))).toBe(true);
  });

  it('answers false for a 12-character head that does not prefix the push', () => {
    expect(markReadyDecision(readings({ headSha: 'fedcba987654', lastPushSha: FULL }))).toBe(false);
  });

  it('answers false for a 6-character head below the prefix floor', () => {
    expect(markReadyDecision(readings({ headSha: FULL.slice(0, 6), lastPushSha: FULL }))).toBe(false);
  });
});

describe('markReadyDecision — a person holds the PR', () => {
  it('answers false for a finished worker, an open draft and a matching head while the PR is held', () => {
    expect(markReadyDecision(readings({ held: true }))).toBe(false);
  });
});
