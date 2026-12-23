import { describe, it, expect } from 'vitest';
import { planStatusWord } from '../src/rules/plan-status-word.ts';
import { PlanStatusSchema } from '../src/rules/phase.ts';

describe('planStatusWord', () => {
  it('answers the word proven for a proven plan', () => {
    expect(planStatusWord('proven')).toEqual({ word: 'proven', tone: 'neutral' });
  });

  it.each(PlanStatusSchema.options.filter((s) => s !== 'proven'))('answers no word for %s', (status) => {
    expect(planStatusWord(status)).toBeNull();
  });

  it('answers no word for a card that carries no status', () => {
    expect(planStatusWord(undefined)).toBeNull();
  });
});
