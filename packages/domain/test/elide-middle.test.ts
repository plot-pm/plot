import { describe, it, expect } from 'vitest';
import { ACTING_ON_CHARS, WORK_BRANCH_CHARS, charsFor, elideMiddle } from '../src/rules/elide-middle.ts';

describe('elideMiddle', () => {
  it('keeps infra/ and the end of infra/base-without-probe at 18 characters', () => {
    const shown = elideMiddle('infra/base-without-probe', 18);
    expect(shown).toBe('infra/…thout-probe');
    expect(shown).toHaveLength(18);
    expect(shown.startsWith('infra/…')).toBe(true);
    expect(shown.endsWith('hout-probe')).toBe(true);
  });

  it('returns a name that fits unchanged, also at max equal to its length', () => {
    expect(elideMiddle('bug/x', 40)).toBe('bug/x');
    expect(elideMiddle('infra/base-without-probe', 24)).toBe('infra/base-without-probe');
    expect(elideMiddle('infra/base-without-probe', 23)).toHaveLength(23);
  });

  it('keeps the start and the end of a name with no slash', () => {
    const shown = elideMiddle('the-delivery-tab-names-the-branch', 15);
    expect(shown).toBe('the-del…-branch');
    expect(shown).toHaveLength(15);
    expect(shown.endsWith('-branch')).toBe(true);
    expect(shown.startsWith('the-')).toBe(true);
  });

  it('returns at most max characters and keeps the end where the prefix is longer than max', () => {
    const shown = elideMiddle('feature/long-slice-name', 6);
    expect(shown.length).toBeLessThanOrEqual(6);
    expect(shown).toBe('fe…ame');
    expect(shown.endsWith('ame')).toBe(true);
  });

  it('keeps the end rather than a prefix that would take more room than the end', () => {
    const shown = elideMiddle('feature/start-refusal-exit', 12);
    expect(shown).toHaveLength(12);
    expect(shown).toBe('featu…l-exit');
  });

  it('answers an empty name below max 1 and the ellipsis alone at max 1', () => {
    expect(elideMiddle('feature/x', 0)).toBe('');
    expect(elideMiddle('feature/x', 1)).toBe('…');
  });

  it('derives the column budgets from their widths in rem', () => {
    expect(charsFor(16)).toBe(32);
    expect(ACTING_ON_CHARS).toBe(32);
    expect(WORK_BRANCH_CHARS).toBe(24);
  });
});
