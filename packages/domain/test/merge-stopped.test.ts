import { describe, expect, it } from 'vitest';
import { FLEET_STOPPED_VERSION, type FleetStopped } from '../src/entities/fleet-stopped.js';
import { mergeStopped } from '../src/rules/merge-stopped.js';

const first: FleetStopped = {
  v: FLEET_STOPPED_VERSION,
  branches: ['feature/a', 'feature/b'],
  worktrees: { 'feature/a': '/desks/a', 'feature/b': '/desks/b' },
  at: '2026-12-01T00:00:00.000Z',
};
const AT = '2026-12-02T00:00:00.000Z';

describe('mergeStopped', () => {
  it('answers null for no rows, so the existing record stays', () => {
    expect(mergeStopped(first, [], AT)).toBeNull();
    expect(mergeStopped(null, [], AT)).toBeNull();
  });

  it('writes the new rows where no record exists', () => {
    expect(mergeStopped(null, [{ branch: 'feature/a', worktree: '/desks/a' }, { branch: 'feature/b' }], AT)).toEqual({
      v: FLEET_STOPPED_VERSION,
      branches: ['feature/a', 'feature/b'],
      worktrees: { 'feature/a': '/desks/a' },
      at: AT,
    });
  });

  it('holds the existing branches first and appends a new one', () => {
    const merged = mergeStopped(first, [{ branch: 'feature/c', worktree: '/desks/c' }], AT);
    expect(merged?.branches).toEqual(['feature/a', 'feature/b', 'feature/c']);
    expect(merged?.worktrees).toEqual({ 'feature/a': '/desks/a', 'feature/b': '/desks/b', 'feature/c': '/desks/c' });
    expect(merged?.at).toBe(AT);
  });

  it('lists a branch in both once, in its existing place, with the newer desk path', () => {
    const merged = mergeStopped(first, [{ branch: 'feature/b', worktree: '/desks/b2' }, { branch: 'feature/a' }], AT);
    expect(merged?.branches).toEqual(['feature/a', 'feature/b']);
    expect(merged?.worktrees).toEqual({ 'feature/a': '/desks/a', 'feature/b': '/desks/b2' });
  });

  it('keeps the old desk path for a row with an empty path', () => {
    expect(mergeStopped(first, [{ branch: 'feature/a', worktree: '' }], AT)?.worktrees?.['feature/a']).toBe('/desks/a');
  });

  it('does not change the existing record', () => {
    const before = structuredClone(first);
    mergeStopped(first, [{ branch: 'feature/c', worktree: '/desks/c' }], AT);
    expect(first).toEqual(before);
  });
});
