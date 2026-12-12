import { describe, expect, it } from 'vitest';
import { restartOffered } from '../src/rules/restart-offer.ts';
import { WorkerStateSchema } from '../src/entities/fleet.ts';

describe('restartOffered', () => {
  it.each(['stalled', 'failed', 'ended', 'none'] as const)('offers Restart for a %s worker', (state) => {
    expect(restartOffered(state, null)).toBe(true);
  });

  it.each(['running', 'waiting', 'finished', 'elsewhere'] as const)('offers nothing for a %s worker', (state) => {
    expect(restartOffered(state, null)).toBe(false);
  });

  it('decides every worker state', () => {
    expect(WorkerStateSchema.options.filter((state) => restartOffered(state, null)).sort()).toEqual(['ended', 'failed', 'none', 'stalled']);
  });

  it.each(['stalled', 'failed', 'ended', 'none'] as const)('offers nothing for a %s worker whose branch merged', (state) => {
    expect(restartOffered(state, 77)).toBe(false);
  });
});
