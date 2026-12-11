import { describe, expect, it } from 'vitest';

import { slicePrNumber } from '../src/rules/slice-pr-number.js';

describe('slicePrNumber — the PR of this repository a slice line names', () => {
  it('reads the number of an arrow', () => {
    expect(slicePrNumber('- `bug/a` — fix it → #12')).toBe(12);
  });

  it('reads the first of two references', () => {
    expect(slicePrNumber('- `bug/a` — fix it → #12 → #13')).toBe(12);
  });

  it('reads a PR: reference', () => {
    expect(slicePrNumber('- `bug/a` — fix it PR: #12')).toBe(12);
  });

  it('reads no number from a reference to another repository', () => {
    expect(slicePrNumber('- `bug/a` — fix it → owner/repo#12')).toBeNull();
  });

  it('reads no number from a reference in a code span or an HTML comment', () => {
    expect(slicePrNumber('- `bug/a` — the line reads `→ #12` after a merge')).toBeNull();
    expect(slicePrNumber('- `bug/a` — fix it <!-- was → #12 -->')).toBeNull();
  });

  it('reads no number from a line with no reference', () => {
    expect(slicePrNumber('- `bug/a` — fix it → TBD')).toBeNull();
  });
});
