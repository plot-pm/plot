import { describe, it, expect } from 'vitest';
import { planHeadFold, type PlanHeadFoldReadings } from '../src/rules/plan-head-fold.js';

const KEY = 'you\u0000p';
const none = new Set<string>();
const head = (over: Partial<PlanHeadFoldReadings>): PlanHeadFoldReadings => ({
  key: KEY, mode: 'progress', sliceFold: true, exceptions: false, slices: 2, ...over,
});

describe('planHeadFold', () => {
  it('opens a progress head over two slices with an exception until a person shuts it', () => {
    const r = head({ exceptions: true });
    expect(planHeadFold(r, none)).toEqual({ shown: true, toggleKey: `shut:${KEY}` });
    expect(planHeadFold(r, new Set([`shut:${KEY}`])).shown).toBe(false);
  });

  it('opens a start head with a slice fold and an exception until a person shuts it', () => {
    const r = head({ mode: 'start', exceptions: true });
    expect(planHeadFold(r, none)).toEqual({ shown: true, toggleKey: `shut:${KEY}` });
    expect(planHeadFold(r, new Set([`shut:${KEY}`])).shown).toBe(false);
  });

  it('gives a start head with no slice fold no fold', () => {
    expect(planHeadFold(head({ mode: 'start', sliceFold: false, exceptions: true }), none)).toEqual({ shown: null, toggleKey: null });
    expect(planHeadFold(head({ mode: 'start', sliceFold: false }), none)).toEqual({ shown: null, toggleKey: null });
  });

  it('folds a start head with no exception until a person opens it', () => {
    const r = head({ mode: 'start' });
    expect(planHeadFold(r, none)).toEqual({ shown: false, toggleKey: `open:${KEY}` });
    expect(planHeadFold(r, new Set([`open:${KEY}`])).shown).toBe(true);
  });

  it('folds a progress head over several slices with no exception until a person opens it', () => {
    const r = head({});
    expect(planHeadFold(r, none)).toEqual({ shown: false, toggleKey: `open:${KEY}` });
    expect(planHeadFold(r, new Set([`open:${KEY}`])).shown).toBe(true);
  });

  it('opens a progress head over one slice with no exception until a person shuts it', () => {
    const r = head({ slices: 1 });
    expect(planHeadFold(r, none)).toEqual({ shown: true, toggleKey: `shut:${KEY}` });
    expect(planHeadFold(r, new Set([`shut:${KEY}`])).shown).toBe(false);
  });

  it('reads no override of another plan head', () => {
    expect(planHeadFold(head({ exceptions: true }), new Set(['shut:other'])).shown).toBe(true);
    expect(planHeadFold(head({}), new Set(['open:other'])).shown).toBe(false);
  });
});
