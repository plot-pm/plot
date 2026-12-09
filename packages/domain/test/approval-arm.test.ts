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
