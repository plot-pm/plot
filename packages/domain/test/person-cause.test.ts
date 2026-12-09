import { describe, expect, it } from 'vitest';

import type { ArmShape } from '../src/rules/approval-arm.js';
import type { ShapeReading } from '../src/rules/shape-reading.js';
import { jurorAbsentWords, personCause, personCauseDetail, shapeLetters } from '../src/rules/person-cause.js';

/** A reading under `disagree` with the given two letters, read at one commit. */
const letters = (author: string, juror: string): ArmShape => ({
  gates: 'disagree',
  reading: {
    author: author as 'V',
    juror: { juror: 'letter', letter: juror as 'V', round: 1, file: 'shape-r1-shape-and-slices.md' },
    slices: [],
  },
  head: '1a2b3c4d5e6f7a8b',
});

describe('personCause', () => {
  it('answers shape-disagree for a disputed Design plan', () => {
    expect(personCause({ phase: 'design', review: 'pr' }, letters('V', 'O'))).toBe('shape-disagree');
  });

  it('answers shape-disagree for a disputed Review: in-session plan', () => {
    expect(personCause({ phase: 'draft', review: 'in-session' }, letters('V', 'O'))).toBe('shape-disagree');
  });

  it('answers design for an agreed Design plan', () => {
    expect(personCause({ phase: 'design', review: 'pr' }, letters('V', 'V'))).toBe('design');
  });

  it('answers in-session for an in-session plan with no shape reading', () => {
    expect(personCause({ phase: 'draft', review: 'in-session' }, { gates: 'off' })).toBe('in-session');
  });
});

describe('personCauseDetail', () => {
  it('names both letters and the short head for shape-disagree', () => {
    expect(personCauseDetail('x', 'shape-disagree', letters('V', 'O'))).toBe(
      "plan 'x' reads author V, juror O on 1a2b3c4 — a person approves it. Name the reviewer with --who.",
    );
  });

  it('keeps the Design sentence byte for byte', () => {
    expect(personCauseDetail('x', 'design', { gates: 'off' })).toBe(
      "plan 'x' is in the Design phase — a person approves it. Name the reviewer with --who.",
    );
  });

  it('keeps the in-session sentence byte for byte', () => {
    expect(personCauseDetail('x', 'in-session', { gates: 'off' })).toBe(
      "plan 'x' declares 'Review: in-session' — name the reviewer with --who.",
    );
  });
});

describe('shapeLetters', () => {
  const reading: ShapeReading = {
    author: 'V',
    juror: { juror: 'letter', letter: 'O', round: 1, file: 'shape-r1-shape-and-slices.md' },
    slices: [],
  };

  it('answers nothing with the gates off', () => {
    expect(shapeLetters({ gates: 'off' })).toBe('');
  });

  it('answers nothing for an absent juror under disagree', () => {
    expect(shapeLetters({ gates: 'disagree', reading: { author: 'V', juror: { juror: 'absent' }, slices: [] } })).toBe('');
  });

  it('answers nothing for agreeing letters', () => {
    expect(shapeLetters(letters('V', 'V'))).toBe('');
  });

  it('answers nothing for a disagreement under on', () => {
    expect(shapeLetters({ gates: 'on', reading, head: '1a2b3c4' })).toBe('');
  });

  it.each([undefined, ''])('says in the checkout for a reading with head %j', (head) => {
    expect(shapeLetters({ gates: 'all', reading, ...(head === undefined ? {} : { head }) })).toBe('author V, juror O in the checkout');
  });
});

describe('personCause — shape-juror-absent', () => {
  /** A fleetd-written plan under `disagree` with the author letter V and the given juror letter. */
  const fleetd = (juror: string | undefined, ticket?: string): ArmShape => ({
    gates: 'disagree',
    reading: {
      author: 'V',
      juror: juror === undefined ? { juror: 'absent' } : { juror: 'letter', letter: juror as 'V', round: 1, file: 'shape-r1-shape-and-slices.md' },
      slices: [],
    },
    head: '1a2b3c4d5e6f7a8b',
    fleetdWrote: 'yes',
    ...(ticket === undefined ? {} : { ticket }),
  });

  it('answers shape-juror-absent for a fleetd-written Design plan with no juror letter, not design', () => {
    expect(personCause({ phase: 'design', review: 'pr' }, fleetd(undefined))).toBe('shape-juror-absent');
  });

  it('answers shape-juror-absent before in-session', () => {
    expect(personCause({ phase: 'draft', review: 'in-session' }, fleetd(undefined))).toBe('shape-juror-absent');
  });

  it('answers shape-disagree for a disputed fleetd-written plan', () => {
    expect(personCause({ phase: 'design', review: 'pr' }, fleetd('O'))).toBe('shape-disagree');
  });

  it('words the ticket and the short head', () => {
    expect(personCauseDetail('x', 'shape-juror-absent', fleetd(undefined, '12'))).toBe(
      "plan 'x' was written by fleetd for #12 and has no juror letter on 1a2b3c4 — a person approves it, or the shape round runs first. Name the reviewer with --who.",
    );
  });

  it('words a tracker key without a #', () => {
    expect(personCauseDetail('x', 'shape-juror-absent', fleetd(undefined, 'PROJ-123'))).toContain('for PROJ-123 and');
  });

  it('names no ticket where the shape carries none', () => {
    expect(personCauseDetail('x', 'shape-juror-absent', fleetd(undefined))).toBe(
      "plan 'x' was written by fleetd and has no juror letter on 1a2b3c4 — a person approves it, or the shape round runs first. Name the reviewer with --who.",
    );
  });
  /** A fleetd-written plan with no juror letter, read at `head`, or with no head. */
  const unread = (fleetdWrote: 'yes' | 'no', head?: string): ArmShape => ({
    gates: 'disagree',
    reading: { author: 'V', juror: { juror: 'absent' }, slices: [] },
    ...(head === undefined ? {} : { head }),
    fleetdWrote,
  });

  it.each([undefined, ''])('reads in the checkout where the head is %j', (head) => {
    expect(jurorAbsentWords(unread('yes', head))).toBe('was written by fleetd and has no juror letter in the checkout');
  });

  it('answers no words under gates off', () => {
    expect(jurorAbsentWords({ gates: 'off' })).toBe('');
  });

  it('answers no words for a plan fleetd did not write', () => {
    expect(jurorAbsentWords(unread('no', '1a2b3c4d'))).toBe('');
  });
});

