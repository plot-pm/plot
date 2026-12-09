import { describe, expect, it } from 'vitest';

import { approvalArm, type ArmShape } from '../src/rules/approval-arm.js';
import type { ShapeReading } from '../src/rules/shape-reading.js';

const OFF: ArmShape = { gates: 'off' };

/** A reading with the given author letter and juror letter; `undefined` for an absent one. */
const reading = (author: string | undefined, juror: string | undefined): ShapeReading => ({
  author: (author ?? 'NONE') as ShapeReading['author'],
  juror:
    juror === undefined
      ? { juror: 'absent' }
      : { juror: 'letter', letter: juror as 'V', round: 1, file: 'shape-r1-shape-and-slices.md' },
  slices: [],
});

/** The shape value a caller passes under the given level. */
const at = (gates: 'on' | 'disagree' | 'all', author: string | undefined, juror: string | undefined): ArmShape => ({
  gates,
  reading: reading(author, juror),
  head: '1a2b3c4d5e6f',
});

describe('approvalArm', () => {
  it.each(['pr', 'in-session', 'NONE', 'none', ''])('answers person for a design plan on Review: %j', (review) => {
    expect(approvalArm({ phase: 'design', review }, OFF)).toBe('person');
  });

  it.each(['design', 'draft', 'approved', 'none'])('answers ballot for a ballot plan in phase %s', (phase) => {
    expect(approvalArm({ phase, review: 'ballot' }, OFF)).toBe('ballot');
  });

  it.each(['draft', 'approved', 'none'])('answers pr for a %s plan on Review: pr', (phase) => {
    expect(approvalArm({ phase, review: 'pr' }, OFF)).toBe('pr');
  });

  it('answers person for an in-session plan in any phase', () => {
    expect(approvalArm({ phase: 'draft', review: 'in-session' }, OFF)).toBe('person');
  });

  it('answers pr for an unrecognised review on a Design plan', () => {
    expect(approvalArm({ phase: 'design', review: 'vote' }, OFF)).toBe('pr');
  });
});

describe('approvalArm — the shape reading', () => {
  const draft = { phase: 'draft', review: 'pr' };

  it('answers person for a draft pr plan whose letters disagree under disagree', () => {
    expect(approvalArm(draft, at('disagree', 'V', 'O'))).toBe('person');
  });

  it('answers person for the same disagreement under all', () => {
    expect(approvalArm(draft, at('all', 'V', 'O'))).toBe('person');
  });

  it('answers pr for the same disagreement under on', () => {
    expect(approvalArm(draft, at('on', 'V', 'O'))).toBe('pr');
  });

  it('answers pr for agreeing letters under disagree', () => {
    expect(approvalArm(draft, at('disagree', 'V', 'V'))).toBe('pr');
  });

  it.each([
    ['author-only', 'V', undefined],
    ['juror-only', undefined, 'O'],
    ['unread', undefined, undefined],
  ])('answers pr for an %s reading under disagree', (_, author, juror) => {
    expect(approvalArm(draft, at('disagree', author, juror))).toBe('pr');
  });

  it('answers pr for the same disagreement with the gates off', () => {
    expect(approvalArm(draft, OFF)).toBe('pr');
  });

  it('answers ballot for a disagreeing ballot plan, since the channel decides first', () => {
    expect(approvalArm({ phase: 'draft', review: 'ballot' }, at('disagree', 'V', 'O'))).toBe('ballot');
  });
});

describe('approvalArm — a fleetd-written plan with no juror letter', () => {
  const wrote = (
    gates: 'on' | 'disagree' | 'all',
    fleetdWrote: 'yes' | 'no' | 'unread',
    juror: ShapeReading['juror'] = { juror: 'absent' },
  ): ArmShape => ({ gates, reading: { author: 'V', juror, slices: [] }, head: '1a2b3c4d5e6f', fleetdWrote });
  const DRAFT = { phase: 'draft', review: 'pr' };

  it.each(['disagree', 'all'] as const)('answers person for yes and author-only under %s', (gates) => {
    expect(approvalArm(DRAFT, wrote(gates, 'yes'))).toBe('person');
  });

  it('answers pr for the same plan under on', () => {
    expect(approvalArm(DRAFT, wrote('on', 'yes'))).toBe('pr');
  });

  it('answers pr where no start record names the plan', () => {
    expect(approvalArm(DRAFT, wrote('disagree', 'no'))).toBe('pr');
  });

  it('answers pr where the shape carries no fleetdWrote at all', () => {
    expect(approvalArm(DRAFT, at('disagree', 'V', undefined))).toBe('pr');
  });

  it('answers person where the start record is unread', () => {
    expect(approvalArm(DRAFT, wrote('disagree', 'unread'))).toBe('person');
  });

  it('answers person where neither letter reads', () => {
    expect(approvalArm(DRAFT, { gates: 'disagree', reading: reading(undefined, undefined), fleetdWrote: 'yes' })).toBe('person');
  });

  it('answers pr where the juror letter agrees', () => {
    expect(approvalArm(DRAFT, { gates: 'disagree', reading: reading('V', 'V'), fleetdWrote: 'yes' })).toBe('pr');
  });

  it('does not take the cause for an ambiguous juror reading', () => {
    expect(approvalArm(DRAFT, wrote('disagree', 'yes', { juror: 'ambiguous', round: 1, files: ['a.md', 'b.md'] }))).toBe('pr');
  });

  it('does not take the cause for an unreadable juror reading', () => {
    expect(approvalArm(DRAFT, wrote('disagree', 'yes', { juror: 'unreadable', round: 1, file: 'a.md', why: 'no position' }))).toBe('pr');
  });
});

describe('approvalArm — an O plan', () => {
  const draft = { phase: 'draft', review: 'pr' };
  /** A V plan, both letters agreeing, whose first slice line carries O. */
  const oSlice = (gates: 'on' | 'disagree' | 'all'): ArmShape => ({
    gates,
    reading: { ...reading('V', 'V'), slices: [{ branch: 'feature/s1', shape: 'O' }, { branch: 'feature/s2' }] },
  });

  it('answers person for a draft pr plan agreeing on O under all', () => {
    expect(approvalArm(draft, at('all', 'O', 'O'))).toBe('person');
  });

  it.each(['on', 'disagree'] as const)('answers pr for the same agreed O plan under %s', (gates) => {
    expect(approvalArm(draft, at(gates, 'O', 'O'))).toBe('pr');
  });

  it('answers person for a V plan with an O slice letter under all', () => {
    expect(approvalArm(draft, oSlice('all'))).toBe('person');
  });

  it('answers pr for the same O slice letter under disagree', () => {
    expect(approvalArm(draft, oSlice('disagree'))).toBe('pr');
  });

  it.each([
    ['author-only', 'O', undefined],
    ['juror-only', undefined, 'O'],
    ['juror-only on an unknown author', 'UNKNOWN', 'O'],
  ])('answers person for an %s O reading under all', (_, author, juror) => {
    expect(approvalArm(draft, at('all', author, juror))).toBe('person');
  });

  it('answers pr for an unread plan under all', () => {
    expect(approvalArm(draft, at('all', undefined, undefined))).toBe('pr');
  });

  it('answers pr for an agreed V plan under all', () => {
    expect(approvalArm(draft, at('all', 'V', 'V'))).toBe('pr');
  });
});
