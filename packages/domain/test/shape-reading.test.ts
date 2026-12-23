import { describe, expect, it } from 'vitest';
import { shapeReadingAt } from '../src/rules/shape-reading.ts';

/** A plan whose Status names the given shape, or no Shape line. */
const plan = (shape?: string): string =>
  ['# A plan', '', '## Status', '', '- **State:** Draft', ...(shape ? [`- **Shape:** ${shape}`] : []), '', '## Slices', ''].join('\n');

/** A juror file that commits to the given letter. */
const juror = (letter: string): string => `# Shape\n\nShape: ${letter}\n\nThe reasons.\n`;

/** A file of a panel directory. */
const file = (name: string, text: string) => ({ name, text });

describe('shapeReadingAt', () => {
  it('reads the juror letter of the newest round, not the first', () => {
    const reading = shapeReadingAt(plan('V'), [
      file('shape-r1-shape-and-slices.md', juror('V')),
      file('shape-r1-panel.md', 'moderation'),
      file('shape-r2-shape-and-slices.md', juror('O')),
      file('shape-r2-panel.md', 'moderation'),
    ]);
    expect(reading.juror).toEqual({ juror: 'letter', letter: 'O', round: 2, file: 'shape-r2-shape-and-slices.md' });
  });

  it('reads a juror file beside the moderation as one letter, not ambiguous', () => {
    const reading = shapeReadingAt(plan('V'), [
      file('shape-r2-shape-and-slices.md', juror('A')),
      file('shape-r2-panel.md', 'moderation'),
    ]);
    expect(reading.juror).toEqual({ juror: 'letter', letter: 'A', round: 2, file: 'shape-r2-shape-and-slices.md' });
  });

  it('reads a newest round holding only the moderation as juror absent, never falling back to round 1', () => {
    const reading = shapeReadingAt(plan('V'), [
      file('shape-r1-shape-and-slices.md', juror('V')),
      file('shape-r2-panel.md', 'refused'),
    ]);
    expect(reading.juror).toEqual({ juror: 'absent', round: 2 });
  });

  it('reads two juror files in the newest round as ambiguous and names both', () => {
    const reading = shapeReadingAt(plan('V'), [file('shape-r2-a.md', juror('V')), file('shape-r2-b.md', juror('O'))]);
    expect(reading.juror).toEqual({ juror: 'ambiguous', round: 2, files: ['shape-r2-a.md', 'shape-r2-b.md'] });
  });

  it('reads a juror file whose letter is outside V, A, H, I, O as unreadable and names the file', () => {
    const reading = shapeReadingAt(plan('V'), [file('shape-r2-shape-and-slices.md', juror('X'))]);
    expect(reading.juror).toMatchObject({ juror: 'unreadable', round: 2, file: 'shape-r2-shape-and-slices.md' });
  });

  it('reads a juror file with no Shape line as unreadable and names the file', () => {
    const reading = shapeReadingAt(plan('V'), [file('shape-r2-shape-and-slices.md', '# Shape\n\nNo letter here.\n')]);
    expect(reading.juror).toMatchObject({ juror: 'unreadable', round: 2, file: 'shape-r2-shape-and-slices.md' });
  });

  it('reads unprefixed shape-panel.md and shape-lens.md as juror absent', () => {
    const reading = shapeReadingAt(plan('V'), [file('shape-panel.md', juror('O')), file('shape-lens.md', juror('O'))]);
    expect(reading.juror).toEqual({ juror: 'absent' });
  });

  it('reads no file as juror absent', () => {
    expect(shapeReadingAt(plan('V'), []).juror).toEqual({ juror: 'absent' });
  });

  it('reads round 10 over round 9, in numeric order', () => {
    const reading = shapeReadingAt(plan('V'), [
      file('shape-r9-shape-and-slices.md', juror('V')),
      file('shape-r10-shape-and-slices.md', juror('H')),
    ]);
    expect(reading.juror).toEqual({ juror: 'letter', letter: 'H', round: 10, file: 'shape-r10-shape-and-slices.md' });
  });

  it('reads a moderation that quotes Shape: O, with no juror file, as juror absent', () => {
    const reading = shapeReadingAt(plan('V'), [file('shape-r2-panel.md', 'The juror wrote:\n\nShape: O\n')]);
    expect(reading.juror).toEqual({ juror: 'absent', round: 2 });
  });

  it('reads the author letter from the plan, and a plan with no panel directory reads juror absent', () => {
    expect(shapeReadingAt(plan('I'), [])).toEqual({ author: 'I', domain: { expert: '', examples: false }, juror: { juror: 'absent' }, slices: [] });
  });

  it('carries every branch line with its slice letter, in file order, beside every juror reading', () => {
    const text = `${plan('V')}- \`feature/one\` <!-- shape: A -->\n- \`feature/two\`\n`;
    const slices = [{ branch: 'feature/one', shape: 'A' }, { branch: 'feature/two' }];
    expect(shapeReadingAt(text, []).slices).toEqual(slices);
    expect(shapeReadingAt(text, [file('shape-r1-panel.md', 'moderation')]).slices).toEqual(slices);
    expect(shapeReadingAt(text, [file('shape-r1-a.md', juror('V')), file('shape-r1-b.md', juror('V'))]).slices).toEqual(slices);
    expect(shapeReadingAt(text, [file('shape-r1-a.md', 'no letter')]).slices).toEqual(slices);
    expect(shapeReadingAt(text, [file('shape-r1-a.md', juror('V'))]).slices).toEqual(slices);
  });

  it('reads a plan with no Shape line as author NONE', () => {
    expect(shapeReadingAt(plan(), []).author).toBe('NONE');
  });
});
