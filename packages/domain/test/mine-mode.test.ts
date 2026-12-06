import { describe, it, expect } from 'vitest';
import {
  MINE_STRICT_MINE_OFF,
  MINE_STRICT_NO_UNKNOWN,
  mineCounts,
  mineDisabledReason,
  mineHiddenCount,
  mineMode,
  mineStrictControl,
  parsePersonDirectory,
  type MineModeStorage,
  type Reader,
} from '../src/index.js';

const reader: Reader = { hostUser: 'jwloka' };
const storage = (mineOnly?: string, strict?: string): MineModeStorage => ({ mineOnly, strict });

describe('mineMode computes the effective «Mine» mode', () => {
  it('is all where the mineOnly key is absent', () => {
    expect(mineMode(reader, storage(), 'delivery')).toBe('all');
  });

  it('is all where the mineOnly key is off', () => {
    expect(mineMode(reader, storage('0'), 'delivery')).toBe('all');
  });

  it('is mine-and-unknown on planning and delivery where strict is absent', () => {
    expect(mineMode(reader, storage('1'), 'planning')).toBe('mine-and-unknown');
    expect(mineMode(reader, storage('1'), 'delivery')).toBe('mine-and-unknown');
  });

  it('is mine on discovery where mineOnly is on and strict is absent', () => {
    expect(mineMode(reader, storage('1'), 'discovery')).toBe('mine');
  });

  it('is mine-and-unknown on discovery where strict is \'0\'', () => {
    expect(mineMode(reader, storage('1', '0'), 'discovery')).toBe('mine-and-unknown');
  });

  it('is mine on every surface where strict is \'1\'', () => {
    for (const surface of ['discovery', 'planning', 'delivery'] as const) {
      expect(mineMode(reader, storage('1', '1'), surface)).toBe('mine');
    }
  });

  it('is all on discovery where mineOnly is off or the reader has no comparable login, whatever strict holds', () => {
    expect(mineMode(reader, storage(), 'discovery')).toBe('all');
    expect(mineMode(reader, storage('0'), 'discovery')).toBe('all');
    expect(mineMode({ gitEmail: 'jan.wloka@quatico.com' }, storage('1'), 'discovery')).toBe('all');
  });

  it('is mine-and-unknown where mineOnly is on and strict is off', () => {
    expect(mineMode(reader, storage('1', '0'), 'delivery')).toBe('mine-and-unknown');
  });

  it('is mine where both keys are on', () => {
    expect(mineMode(reader, storage('1', '1'), 'delivery')).toBe('mine');
  });

  it('ignores strict while mineOnly is off, never reading mine with Mine off', () => {
    expect(mineMode(reader, storage(undefined, '1'), 'delivery')).toBe('all');
    expect(mineMode(reader, storage('0', '1'), 'delivery')).toBe('all');
  });

  it('reads an unparseable or other-valued key as off, never as an error', () => {
    expect(mineMode(reader, storage('yes'), 'delivery')).toBe('all');
    expect(mineMode(reader, storage('1', 'yes'), 'delivery')).toBe('mine-and-unknown');
  });

  it('is all where comparableLogin is empty, whatever either key holds — a reader with only a git email', () => {
    const emailOnly: Reader = { gitEmail: 'jan.wloka@quatico.com' };
    expect(mineMode(emailOnly, storage('1', '1'), 'delivery')).toBe('all');
  });

  it('is all for an email-shaped hostUser, whatever either key holds', () => {
    const emailLogin: Reader = { hostUser: 'jan.wloka@quatico.com' };
    expect(mineMode(emailLogin, storage('1', '1'), 'delivery')).toBe('all');
  });

  it('is all for a reader with no identity at all', () => {
    expect(mineMode({}, storage('1', '1'), 'delivery')).toBe('all');
  });
});

describe('mineCounts counts rows by ownership, one per branch', () => {
  const known: Reader = { hostUser: 'jwloka', directory: parsePersonDirectory('jwloka = Jan Wloka; eins78 = Max Albrecht') };

  it('counts somebody else\'s rows as theirs and ownerless rows as unknown', () => {
    const counts = mineCounts([
      { kind: 'pr', author: 'jwloka' },
      { kind: 'pr', author: 'eins78' },
      { kind: 'pr', author: undefined },
      { kind: 'other' },
    ], known);
    expect(counts).toEqual({ theirs: 1, unknown: 2 });
  });

  it('counts a branch once where its row and its agent both hide', () => {
    const counts = mineCounts([
      { kind: 'other', branch: 'feature/x' },
      { kind: 'agent', state: 'elsewhere', branch: 'feature/x' },
    ], known);
    expect(counts).toEqual({ theirs: 0, unknown: 1 });
  });

  it('counts a branch as theirs, not unknown, where any of its entries is theirs', () => {
    const counts = mineCounts([
      { kind: 'pr', author: 'eins78', branch: 'feature/y' },
      { kind: 'agent', state: 'elsewhere', branch: 'feature/y' },
    ], known);
    expect(counts).toEqual({ theirs: 1, unknown: 0 });
  });

  it('counts entries with no branch one by one', () => {
    const counts = mineCounts([{ kind: 'other', branch: '' }, { kind: 'other', branch: null }, { kind: 'other' }], known);
    expect(counts).toEqual({ theirs: 0, unknown: 3 });
  });
});

describe('mineHiddenCount', () => {
  it('is theirs in mine-and-unknown and in all', () => {
    expect(mineHiddenCount({ theirs: 2, unknown: 5 }, 'mine-and-unknown')).toBe(2);
    expect(mineHiddenCount({ theirs: 2, unknown: 5 }, 'all')).toBe(2);
  });

  it('is theirs plus unknown in mine', () => {
    expect(mineHiddenCount({ theirs: 2, unknown: 5 }, 'mine')).toBe(7);
  });
});

describe('mineStrictControl always returns the control', () => {
  const on = (mode: 'mine-and-unknown' | 'mine', unknownCount: number) => mineStrictControl({ reader, mineOnly: true, mode, unknownCount });

  it('is a disabled control naming why in all mode', () => {
    expect(mineStrictControl({ reader, mineOnly: false, mode: 'all', unknownCount: 23 })).toEqual({
      label: 'hide 23 unknown',
      pressed: false,
      unknownCount: 23,
      disabled: MINE_STRICT_MINE_OFF,
    });
  });

  it('is a disabled control naming why with no unknown row', () => {
    expect(on('mine-and-unknown', 0)).toEqual({ label: 'hide 0 unknown', pressed: false, unknownCount: 0, disabled: MINE_STRICT_NO_UNKNOWN });
    expect(on('mine', 0)).toEqual({ label: 'show 0 unknown', pressed: true, unknownCount: 0, disabled: MINE_STRICT_NO_UNKNOWN });
  });

  it('names the missing login before Mine is off', () => {
    const emailOnly: Reader = { gitEmail: 'jan@example.com' };
    expect(mineStrictControl({ reader: emailOnly, mineOnly: false, mode: 'all', unknownCount: 0 }).disabled).toBe(mineDisabledReason(emailOnly));
    expect(mineStrictControl({ reader: {}, mineOnly: true, mode: 'all', unknownCount: 4 }).disabled).toBe(mineDisabledReason({}));
  });

  it('offers to hide the unknown rows in mine-and-unknown', () => {
    expect(on('mine-and-unknown', 23)).toEqual({ label: 'hide 23 unknown', pressed: false, unknownCount: 23, disabled: null });
  });

  it('offers to show the unknown rows in mine', () => {
    expect(on('mine', 23)).toEqual({ label: 'show 23 unknown', pressed: true, unknownCount: 23, disabled: null });
  });
});
