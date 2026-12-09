import { describe, expect, it } from 'vitest';

import type { ArmShape } from '../src/rules/approval-arm.js';
import type { ShapeReading } from '../src/rules/shape-reading.js';
import { personCause, personCauseDetail, shapeLetters } from '../src/rules/person-cause.js';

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
