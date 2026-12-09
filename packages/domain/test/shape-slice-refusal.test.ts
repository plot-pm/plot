import { describe, expect, it } from 'vitest';
import { planShape, type ShapeRead, type SliceShape } from '../src/rules/plan-shape.js';
import type { JurorReading, ShapeReading } from '../src/rules/shape-reading.js';
import { planLetter, shapeSliceRefusal } from '../src/rules/shape-slice-refusal.js';

/** Branch lines named `feature/s1`, `feature/s2`…, each with the given annotation; `undefined` for none. */
const slices = (...notes: (string | undefined)[]): readonly SliceShape[] =>
  planShape(
    ['## Slices', '', ...notes.map((n, i) => `- \`feature/s${i + 1}\`${n === undefined ? '' : ` <!-- shape: ${n} -->`}`)].join('\n'),
  ).slices;

const letterJuror = (l: 'V' | 'A' | 'H' | 'I' | 'O'): JurorReading => ({ juror: 'letter', letter: l, round: 1, file: 'shape-r1-x.md' });

/** The refusal for a reading with the given author, juror and slices. */
const refusal = (author: ShapeRead, juror: JurorReading, s: readonly SliceShape[]) => {
  const reading: ShapeReading = { author, juror, slices: s };
  return shapeSliceRefusal(planLetter(reading), reading.slices);
};

describe('shapeSliceRefusal', () => {
  it('refuses an I plan with three slices as shape-i-slices, naming the merge to two', () => {
    const out = shapeSliceRefusal('I', slices(undefined, undefined, undefined));
    expect(out?.reason).toBe('shape-i-slices');
    expect(out?.detail).toContain('merge the slices to two');
  });

  it('answers none for an I plan with two slices and no letter', () => {
    expect(shapeSliceRefusal('I', slices(undefined, undefined))).toBeUndefined();
  });

  it('refuses an I plan with a slice letter as shape-slice-letter-on-i', () => {
    expect(shapeSliceRefusal('I', slices('A', undefined))?.reason).toBe('shape-slice-letter-on-i');
  });

  it('refuses an I plan with three slices and a slice letter as shape-i-slices, the first rule', () => {
    expect(shapeSliceRefusal('I', slices('A', undefined, undefined))?.reason).toBe('shape-i-slices');
  });

  it.each(['V', 'I'])('refuses a V plan with a slice letter %s as shape-slice-letter-invalid', (l) => {
    expect(shapeSliceRefusal('V', slices(l, undefined))?.reason).toBe('shape-slice-letter-invalid');
  });

  it('refuses an invalid letter on the second slice as shape-slice-letter-invalid, not not-first', () => {
    expect(shapeSliceRefusal('V', slices(undefined, 'H'))?.reason).toBe('shape-slice-letter-invalid');
  });

  it('refuses an annotation that names no letter as shape-slice-letter-invalid', () => {
    const s = slices('X', undefined);
    expect(s[0]!.shape).toBe('UNKNOWN');
    expect(shapeSliceRefusal('V', s)?.reason).toBe('shape-slice-letter-invalid');
  });

  it('refuses an empty annotation as shape-slice-letter-invalid', () => {
    const s = slices('', undefined);
    expect(s[0]!.shape).toBe('NONE');
    expect(shapeSliceRefusal('V', s)?.reason).toBe('shape-slice-letter-invalid');
  });

  it('refuses a slice letter equal to the plan letter as shape-slice-letter-invalid', () => {
    expect(shapeSliceRefusal('A', slices('A', undefined))?.reason).toBe('shape-slice-letter-invalid');
  });

  it('refuses a V plan with an A letter on its second slice as shape-slice-exception-not-first, naming the move', () => {
    const out = shapeSliceRefusal('V', slices(undefined, 'A'));
    expect(out?.reason).toBe('shape-slice-exception-not-first');
    expect(out?.detail).toContain('move the lettered slice first');
  });

  it.each(['A', 'O'])('answers none for a V plan with an %s letter on its first slice', (l) => {
    expect(shapeSliceRefusal('V', slices(l, undefined, undefined))).toBeUndefined();
  });

  it('answers none for an A plan with an O letter on its first slice', () => {
    expect(shapeSliceRefusal('A', slices('O', undefined))).toBeUndefined();
  });

  it('answers none for a NONE plan with no juror and a slice letter', () => {
    expect(refusal('NONE', { juror: 'absent' }, slices(undefined, 'V'))).toBeUndefined();
  });

  it('refuses a NONE plan with juror I and three slices as shape-i-slices', () => {
    expect(refusal('NONE', letterJuror('I'), slices(undefined, undefined, undefined))?.reason).toBe('shape-i-slices');
  });

  it('refuses an UNKNOWN plan with juror I and three slices as shape-i-slices', () => {
    expect(refusal('UNKNOWN', letterJuror('I'), slices(undefined, undefined, undefined))?.reason).toBe('shape-i-slices');
  });

  it('reads the juror letter where the author reads NONE: an A on the second slice of a juror V plan is not first', () => {
    expect(refusal('NONE', letterJuror('V'), slices(undefined, 'A'))?.reason).toBe('shape-slice-exception-not-first');
  });

  it('reads the author letter over the juror letter', () => {
    expect(refusal('V', letterJuror('I'), slices(undefined, undefined, undefined))).toBeUndefined();
  });

  it('counts a deferred branch line as a slice', () => {
    const s = planShape('## Slices\n\n- `feature/a`\n- `feature/b`\n- `feature/c` <!-- deferred: later -->').slices;
    expect(shapeSliceRefusal('I', s)?.reason).toBe('shape-i-slices');
  });
});
