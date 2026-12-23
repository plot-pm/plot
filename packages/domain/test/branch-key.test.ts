import { describe, it, expect } from 'vitest';
import { branchKey } from '../src/rules/branch-key.ts';

describe('branchKey', () => {
  it('keeps branches with one last segment apart', () => {
    expect(branchKey('feature/x')).toBe('feature--x');
    expect(branchKey('feature/x')).not.toBe(branchKey('bug/x'));
  });
});
