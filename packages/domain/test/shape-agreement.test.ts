import { describe, expect, it } from 'vitest';
import { shapeAgreement, type JurorReading, type ShapeReading } from '../src/rules/shape-reading.js';
import type { ShapeRead } from '../src/rules/plan-shape.js';

const letter = (l: 'V' | 'A' | 'H' | 'I' | 'O'): JurorReading => ({ juror: 'letter', letter: l, round: 1, file: 'shape-r1-shape-and-slices.md' });
const absent: JurorReading = { juror: 'absent' };
const ambiguous: JurorReading = { juror: 'ambiguous', round: 1, files: ['shape-r1-a.md', 'shape-r1-b.md'] };
const unreadable: JurorReading = { juror: 'unreadable', round: 1, file: 'shape-r1-a.md', why: "no 'Shape:' line" };
const reading = (author: ShapeRead, juror: JurorReading): ShapeReading => ({ author, juror, slices: [] });

describe('shapeAgreement', () => {
  it.each([
    ['V', letter('V'), 'agree'],
    ['V', letter('O'), 'disagree'],
    ['NONE', letter('H'), 'juror-only'],
    ['UNKNOWN', letter('O'), 'juror-only'],
    ['V', absent, 'author-only'],
    ['NONE', absent, 'unread'],
    ['UNKNOWN', absent, 'unread'],
    ['V', ambiguous, 'author-only'],
    ['NONE', ambiguous, 'unread'],
    ['V', unreadable, 'author-only'],
    ['UNKNOWN', unreadable, 'unread'],
  ] as const)('author %s and juror %o answer %s', (author, juror, answer) => {
    expect(shapeAgreement(reading(author, juror))).toBe(answer);
  });
});
