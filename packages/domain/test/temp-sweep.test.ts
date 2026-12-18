import { describe, it, expect } from 'vitest';
import { tempSweepDue, TEMP_SWEEP_EVERY_MS } from '../src/rules/temp-sweep.ts';

describe('tempSweepDue', () => {
  it('is due when no sweep has run', () => {
    expect(tempSweepDue(null, 0)).toBe(true);
  });

  it('is due an hour after the last sweep and not before', () => {
    expect(tempSweepDue(1000, 1000 + TEMP_SWEEP_EVERY_MS - 1)).toBe(false);
    expect(tempSweepDue(1000, 1000 + TEMP_SWEEP_EVERY_MS)).toBe(true);
  });
});
