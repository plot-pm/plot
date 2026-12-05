import { describe, expect, it } from 'vitest';
import { parsePersonDirectory } from '../src/entities/person.js';
import { releasePlanCounts, releasePlanOwnership, releasePlanShown } from '../src/rules/release-plan-shown.js';

const reader = { hostUser: 'me', directory: parsePersonDirectory('me = Me, me@example.com; them = Them') };

describe('releasePlanOwnership', () => {
  it('reads the reader\'s handle and a declared spelling of it as mine', () => {
    expect(releasePlanOwnership('me', reader)).toBe('mine');
    expect(releasePlanOwnership('Me', reader)).toBe('mine');
  });

  it('reads another Owner as theirs and no Owner as unknown', () => {
    expect(releasePlanOwnership('them', reader)).toBe('theirs');
    expect(releasePlanOwnership('', reader)).toBe('unknown');
    expect(releasePlanOwnership('  ', reader)).toBe('unknown');
  });

  it('compares the handles alone for a reader with no People directory', () => {
    expect(releasePlanOwnership('me', { hostUser: 'me' })).toBe('mine');
    expect(releasePlanOwnership('them', { hostUser: 'me' })).toBe('theirs');
  });

  it('reads every Owner as unknown for a reader with no comparable login', () => {
    expect(releasePlanOwnership('me', { hostUser: 'me@example.com' })).toBe('unknown');
  });
});

describe('releasePlanShown', () => {
  it('shows every plan in all', () => {
    for (const owner of ['me', 'them', '']) expect(releasePlanShown(owner, reader, 'all')).toBe(true);
  });

  it('hides another Owner\'s plan and keeps an unowned one in mine-and-unknown', () => {
    expect([releasePlanShown('me', reader, 'mine-and-unknown'), releasePlanShown('them', reader, 'mine-and-unknown'), releasePlanShown('', reader, 'mine-and-unknown')])
      .toEqual([true, false, true]);
  });

  it('keeps only the reader\'s plan in mine', () => {
    expect([releasePlanShown('me', reader, 'mine'), releasePlanShown('them', reader, 'mine'), releasePlanShown('', reader, 'mine')])
      .toEqual([true, false, false]);
  });
});

describe('releasePlanCounts', () => {
  it('counts the plans by ownership, one per plan', () => {
    expect(releasePlanCounts(new Map([['a', 'me'], ['b', 'them'], ['c', ''], ['d', 'them']]), reader)).toEqual({ theirs: 2, unknown: 1 });
  });
});
