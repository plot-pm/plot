import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blindPlanText, maskCode, maskCodeInPlace, planShape } from '../src/rules/plan-shape.js';

const repo = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

const THIS_PLAN = 'docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md';

/** The first line of `path` that contains `needle`. */
const lineOf = (path: string, needle: string): string => {
  const line = repo(path)
    .split('\n')
    .find((l) => l.includes(needle));
  if (line === undefined) throw new Error(`${path} holds no line with ${needle}`);
  return line;
};

/** A plan with `status` lines in `## Status`, optional front matter, body and slice lines. */
const plan = ({
  status = [] as string[],
  front = undefined as string[] | undefined,
  slices = [] as string[],
  body = [] as string[],
} = {}): string =>
  [
    ...(front ? ['---', ...front, '---'] : []),
    '# A plan',
    '',
    '## Status',
    '',
    '- **State:** Draft',
    ...status,
    '- **Type:** feature  ',
    '',
    '## Problem',
    '',
    ...body,
    '',
    '## Slices',
    '',
    ...slices,
    '',
  ].join('\n');

describe('blindPlanText', () => {
  it('removes a Shape Status line and keeps every other line byte-identical', () => {
    const shaped = plan({ status: ['- **Shape:** A — data model; a technology expert'] });
    expect(blindPlanText(shaped)).toBe(plan());
  });

  it('removes `* Shape: v` and `**Shape**: v` in Status', () => {
    expect(blindPlanText(plan({ status: ['* Shape: v'] }))).toBe(plan());
    expect(blindPlanText(plan({ status: ['**Shape**: v'] }))).toBe(plan());
  });

  it('removes a front-matter shape key and keeps a body line starting `shape:`', () => {
    const outage = lineOf('docs/plans/2026-08-17-an-outage-is-not-an-answer.md', 'shape: **a failure');
    const watches = lineOf('docs/plans/2026-08-17-board-watches-for-stuck-branches.md', '*shape*');
    const shaped = plan({ front: ['title: x', 'shape: o'], body: [outage, watches] });
    expect(blindPlanText(shaped)).toBe(plan({ front: ['title: x'], body: [outage, watches] }));
  });

  it('removes every front-matter shape key', () => {
    expect(blindPlanText(plan({ front: ['shape: o', 'Shape: a'] }))).toBe(plan({ front: [] }));
  });

  it('keeps the named body lines of plans on main byte-identical', () => {
    for (const path of [
      'docs/plans/2026-08-17-an-outage-is-not-an-answer.md',
      'docs/plans/2026-08-17-board-watches-for-stuck-branches.md',
    ]) {
      expect(blindPlanText(repo(path))).toBe(repo(path));
    }
  });

  it('removes both of two Shape lines in Status', () => {
    expect(blindPlanText(plan({ status: ['- **Shape:** I', '- **Shape:** O'] }))).toBe(plan());
  });

  it('removes a Shape line that reads NONE', () => {
    expect(blindPlanText(plan({ status: ['- **Shape:** <!-- A | V | H | I | O -->'] }))).toBe(plan());
  });

  it('removes the shape annotation of a branch line and keeps its builds and tests annotations', () => {
    const line = (shape: string): string =>
      `- \`feature/x-one\` — the \`first\` slice <!-- builds: b -->${shape} <!-- tests: \`t\` -->`;
    const blind = blindPlanText(plan({ slices: [line(' <!-- shape: A -->')] }));
    expect(blind).toBe(plan({ slices: [line('')] }));
    expect(blind).toContain('<!-- builds: b --> <!-- tests: `t` -->');
    expect(blind).not.toContain('shape');
  });

  it('removes an annotation at the end of a branch line with its one space', () => {
    const blind = blindPlanText(plan({ slices: ['- `feature/x-one` `code` text <!-- shape: o -->'] }));
    expect(blind).toBe(plan({ slices: ['- `feature/x-one` `code` text'] }));
  });

  it('removes an annotation that holds a code span, and every annotation of a line', () => {
    const blind = blindPlanText(plan({ slices: ['- `feature/x-one`<!-- shape: `x` a --> b <!-- shape: v -->'] }));
    expect(blind).toBe(plan({ slices: ['- `feature/x-one` b'] }));
  });

  it('keeps an annotation on a line outside the slice sections, or on a line that is no branch line', () => {
    const text = plan({ body: ['- `feature/z` <!-- shape: a -->'], slices: ['- not a branch <!-- shape: a -->'] });
    expect(blindPlanText(text)).toBe(text);
  });

  it("keeps this plan's backticked annotations byte-identical", () => {
    const text = repo(THIS_PLAN);
    const blind = blindPlanText(text);
    const field = lineOf(THIS_PLAN, '- `feature/a-plan-names-its-shape-field`');
    const prose = lineOf(THIS_PLAN, 'A plan can carry an optional');
    for (const line of [field, prose]) {
      expect(line).toMatch(/`<!-- shape: [aA] -->`/);
      expect(blind.split('\n')).toContain(line);
    }
    expect(blind).toBe(text);
    const quoted = plan({ body: [prose], slices: [field, lineOf(THIS_PLAN, '- `feature/a-plan-names-its-shape-blind`')] });
    expect(blindPlanText(quoted)).toBe(quoted);
  });

  it('returns a plan without a shape byte-identical', () => {
    const text = plan({ body: ['a `<!-- shape: A -->` quote'] });
    expect(blindPlanText(text)).toBe(text);
    expect(blindPlanText(text.replace(/\n/g, '\r\n'))).toBe(text.replace(/\n/g, '\r\n'));
    expect(blindPlanText('# A plan')).toBe('# A plan');
    expect(blindPlanText('')).toBe('');
  });

  it('keeps `\\r\\n` on every line it keeps', () => {
    const crlf = (s: string): string => s.replace(/\n/g, '\r\n');
    const shaped = crlf(plan({ status: ['- **Shape:** v'], slices: ['- `feature/x` a <!-- shape: v --> b'] }));
    expect(blindPlanText(shaped)).toBe(crlf(plan({ slices: ['- `feature/x` a b'] })));
  });

  it('leaves a copy that planShape reads as NONE with no slice shape', () => {
    const shaped = plan({
      front: ['shape: o'],
      status: ['- **Shape:** A — data', '* Shape: v'],
      slices: ['- `feature/x` <!-- shape: h -->'],
    });
    expect(planShape(blindPlanText(shaped))).toEqual({ shape: 'NONE', shape_raw: '', slices: [{ branch: 'feature/x' }] });
  });
});

describe('maskCodeInPlace', () => {
  it('blanks each closed code span with as many spaces and keeps an unpaired tail', () => {
    expect(maskCodeInPlace('a `b` c')).toBe('a     c');
    expect(maskCodeInPlace('a ``b ` c`` d')).toBe(`a ${' '.repeat(9)} d`);
    expect(maskCodeInPlace('a `b c')).toBe('a `b c');
  });

  it('keeps the length of the line and the text maskCode keeps', () => {
    for (const line of ['a `b` c', '- `x/y` — `<!-- shape: A -->` <!-- tests: `t` -->', 'a ``b ` c`` d `e']) {
      expect(maskCodeInPlace(line)).toHaveLength(line.length);
      expect(maskCodeInPlace(line).replace(/ /g, '')).toBe(maskCode(line).replace(/ /g, ''));
    }
  });
});
