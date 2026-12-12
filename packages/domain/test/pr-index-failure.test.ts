import { describe, it, expect } from 'vitest';
import { prIndexFailure, PR_INDEX_COLD_FAILURE, PR_INDEX_WARM_FAILURE } from '../src/rules/pr-index-failure.ts';

describe('prIndexFailure', () => {
  for (const outcome of ['missing', 'unreadable'] as const) {
    it(`answers the published error over the generic text on a cold ${outcome} read`, () => {
      expect(prIndexFailure(outcome, false, 'gh: 503')).toBe('gh: 503');
    });
    it(`answers the published error over the generic text on a warm ${outcome} read`, () => {
      expect(prIndexFailure(outcome, true, 'gh: 503')).toBe('gh: 503');
    });
    it(`answers the cold text for a ${outcome} read before any success`, () => {
      expect(prIndexFailure(outcome, false, null)).toBe(PR_INDEX_COLD_FAILURE);
    });
    it(`answers the warm text for a ${outcome} read after a success`, () => {
      expect(prIndexFailure(outcome, true, null)).toBe(PR_INDEX_WARM_FAILURE);
    });
  }

  it('answers null for a read with no published error, cold or warm', () => {
    expect(prIndexFailure('read', false, null)).toBeNull();
    expect(prIndexFailure('read', true, null)).toBeNull();
  });

  it('answers the published error for a read', () => {
    expect(prIndexFailure('read', true, 'gh: 503')).toBe('gh: 503');
  });
});
