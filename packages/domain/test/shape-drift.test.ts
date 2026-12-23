import { describe, expect, it } from 'vitest';
import { shapeDrift } from '../src/rules/shape-drift.ts';
import type { ShapeReading, JurorReading } from '../src/rules/shape-reading.ts';
import type { ShapeRead, SliceShape } from '../src/rules/plan-shape.ts';

/** A reading with the given author letter, juror reading and slice lines. */
const reading = (author: ShapeRead, juror: JurorReading = { juror: 'absent' }, slices: SliceShape[] = []): ShapeReading => ({
  author,
  juror,
  slices,
});

const letter = (l: 'V' | 'A' | 'H' | 'I' | 'O'): JurorReading => ({ juror: 'letter', letter: l, round: 1, file: 'shape-r1-shape-and-slices.md' });

describe('shapeDrift', () => {
  it('answers drift naming the author letter where the author moved from V to O', () => {
    expect(shapeDrift(reading('V'), reading('O'))).toEqual({
      drift: 'drift',
      changes: [{ what: 'author', from: 'V', to: 'O' }],
    });
  });

  it('answers drift naming the juror letter where only the juror moved from V to H', () => {
    expect(shapeDrift(reading('V', letter('V')), reading('V', letter('H')))).toEqual({
      drift: 'drift',
      changes: [{ what: 'juror', from: 'V', to: 'H' }],
    });
  });

  it('answers drift naming the branch where a slice letter was added after approval', () => {
    const then = reading('V', { juror: 'absent' }, [{ branch: 'feature/a' }]);
    const now = reading('V', { juror: 'absent' }, [{ branch: 'feature/a', shape: 'V' }]);
    expect(shapeDrift(then, now)).toEqual({
      drift: 'drift',
      changes: [{ what: 'slice', branch: 'feature/a', from: 'none', to: 'V' }],
    });
  });

  it('answers drift for a slice line that only the current reading names', () => {
    const then = reading('V', { juror: 'absent' }, [{ branch: 'feature/a', shape: 'V' }]);
    const now = reading('V', { juror: 'absent' }, [{ branch: 'feature/a', shape: 'V' }, { branch: 'feature/b', shape: 'A' }]);
    expect(shapeDrift(then, now)).toEqual({
      drift: 'drift',
      changes: [{ what: 'slice', branch: 'feature/b', from: 'none', to: 'A' }],
    });
  });

  it('answers drift for a slice line that the current reading no longer names', () => {
    const then = reading('V', { juror: 'absent' }, [{ branch: 'feature/a', shape: 'V' }, { branch: 'feature/b', shape: 'A' }]);
    const now = reading('V', { juror: 'absent' }, [{ branch: 'feature/a', shape: 'V' }]);
    expect(shapeDrift(then, now)).toEqual({
      drift: 'drift',
      changes: [{ what: 'slice', branch: 'feature/b', from: 'A', to: 'none' }],
    });
  });

  it('reads the first line of a branch named twice', () => {
    const then = reading('V', { juror: 'absent' }, [{ branch: 'feature/a', shape: 'V' }, { branch: 'feature/a', shape: 'O' }]);
    const now = reading('V', { juror: 'absent' }, [{ branch: 'feature/a', shape: 'V' }]);
    expect(shapeDrift(then, now)).toEqual({ drift: 'clean' });
  });

  it('answers clean where every letter is equal', () => {
    const slices: SliceShape[] = [{ branch: 'feature/a', shape: 'V' }, { branch: 'feature/b' }];
    expect(shapeDrift(reading('V', letter('V'), slices), reading('V', letter('V'), slices))).toEqual({ drift: 'clean' });
  });

  it('answers no-reading where the approval-time reading holds no letter', () => {
    const then = reading('NONE', { juror: 'absent' }, [{ branch: 'feature/a' }, { branch: 'feature/b', shape: 'UNKNOWN' }]);
    expect(shapeDrift(then, reading('V', letter('O'), [{ branch: 'feature/a', shape: 'V' }]))).toEqual({ drift: 'no-reading' });
    expect(shapeDrift(reading('UNKNOWN'), reading('UNKNOWN'))).toEqual({ drift: 'no-reading' });
  });

  it('answers drift where the author letter appears after approval: NONE to V is a change', () => {
    expect(shapeDrift(reading('NONE', letter('V')), reading('V', letter('V')))).toEqual({
      drift: 'drift',
      changes: [{ what: 'author', from: 'none', to: 'V' }],
    });
  });

  it('answers drift where the author letter disappears after approval', () => {
    expect(shapeDrift(reading('V'), reading('UNKNOWN'))).toEqual({
      drift: 'drift',
      changes: [{ what: 'author', from: 'V', to: 'none' }],
    });
  });

  it('counts an ambiguous or unreadable juror reading as no juror letter on both sides', () => {
    const ambiguous: JurorReading = { juror: 'ambiguous', round: 2, files: ['shape-r2-a.md', 'shape-r2-b.md'] };
    const unreadable: JurorReading = { juror: 'unreadable', round: 2, file: 'shape-r2-a.md', why: 'no position' };
    expect(shapeDrift(reading('V', ambiguous), reading('V', unreadable))).toEqual({ drift: 'clean' });
    expect(shapeDrift(reading('V', letter('V')), reading('V', ambiguous))).toEqual({ drift: 'clean' });
    expect(shapeDrift(reading('NONE', unreadable), reading('V'))).toEqual({ drift: 'no-reading' });
  });

  it('answers drift where the juror letter disappears because its file is gone', () => {
    expect(shapeDrift(reading('V', letter('V')), reading('V'))).toEqual({
      drift: 'drift',
      changes: [{ what: 'juror', from: 'V', to: 'none' }],
    });
  });

  it('names every changed place in order: author, juror, then slices', () => {
    const then = reading('V', letter('V'), [{ branch: 'feature/a', shape: 'V' }]);
    const now = reading('O', letter('O'), [{ branch: 'feature/a', shape: 'O' }]);
    expect(shapeDrift(then, now)).toEqual({
      drift: 'drift',
      changes: [
        { what: 'author', from: 'V', to: 'O' },
        { what: 'juror', from: 'V', to: 'O' },
        { what: 'slice', branch: 'feature/a', from: 'V', to: 'O' },
      ],
    });
  });
});
