import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { maskCode, normalizeShape, planLineRegions, planShape } from '../src/rules/plan-shape.js';

const repo = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

/** A plan with `status` lines in `## Status`, optional front matter and slice lines. */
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

/** The first line of `path` that contains `needle`. */
const lineOf = (path: string, needle: string): string => {
  const line = repo(path)
    .split('\n')
    .find((l) => l.includes(needle));
  if (line === undefined) throw new Error(`${path} holds no line with ${needle}`);
  return line;
};

describe('planShape', () => {
  it('reads the letter and the whole value from a Status line', () => {
    const reading = planShape(plan({ status: ['- **Shape:** A — data model; a technology expert'] }));
    expect(reading.shape).toBe('A');
    expect(reading.shape_raw).toBe('A — data model; a technology expert');
  });

  it('reads front matter `shape: o` as O', () => {
    expect(planShape(plan({ front: ['shape: o'] })).shape).toBe('O');
  });

  it('prefers a Status line over front matter', () => {
    expect(planShape(plan({ status: ['- **Shape:** H'], front: ['shape: o'] })).shape).toBe('H');
  });

  it('accepts `* Shape: v` and `**Shape**: v`', () => {
    expect(planShape(plan({ status: ['* Shape: v'] })).shape).toBe('V');
    expect(planShape(plan({ status: ['**Shape**: v'] })).shape).toBe('V');
  });

  it('takes the first whitespace-separated word as the letter', () => {
    expect(planShape(plan({ status: ['- **Shape:** A—data model'] })).shape).toBe('UNKNOWN');
    expect(planShape(plan({ status: ['- **Shape:** A — data model'] })).shape).toBe('A');
  });

  it("reads the template's own Shape line as NONE", () => {
    const template = lineOf('.plot/templates/plan.md', '- **Shape:**');
    expect(planShape(plan({ status: [template] })).shape).toBe('NONE');
  });

  it('reads a comment that lists the letters as NONE', () => {
    expect(planShape(plan({ status: ['- **Shape:** <!-- A | V | H | I | O -->'] })).shape).toBe('NONE');
  });

  it('falls through a Status line that reads NONE to front matter', () => {
    const reading = planShape(plan({ status: ['- **Shape:** <!-- A | O -->'], front: ['shape: o'] }));
    expect(reading.shape).toBe('O');
    expect(reading.shape_raw).toBe('o');
  });

  it('reads the first of two Status lines', () => {
    expect(planShape(plan({ status: ['- **Shape:** I', '- **Shape:** O'] })).shape).toBe('I');
  });

  it('reads `X` as UNKNOWN and no line as NONE', () => {
    expect(planShape(plan({ status: ['- **Shape:** X'] })).shape).toBe('UNKNOWN');
    expect(planShape(plan({ status: ['- **Shape:** unknown'] })).shape).toBe('UNKNOWN');
    const none = planShape(plan());
    expect(none.shape).toBe('NONE');
    expect(none.shape_raw).toBe('');
  });

  it('reads an empty value as NONE', () => {
    expect(planShape(plan({ status: ['- **Shape:**'] })).shape).toBe('NONE');
  });

  it('reads a body line outside front matter and Status as no shape', () => {
    for (const text of [
      repo('docs/plans/2026-08-17-an-outage-is-not-an-answer.md'),
      plan({ body: [lineOf('docs/plans/2026-08-17-an-outage-is-not-an-answer.md', 'shape: **a failure')] }),
      plan({ body: [lineOf('docs/plans/2026-08-17-board-watches-for-stuck-branches.md', '*shape*')] }),
    ]) {
      expect(planShape(text).shape).toBe('NONE');
    }
  });

  it('keeps a code span in shape_raw and reads the letter outside it', () => {
    const reading = planShape(plan({ status: ['- **Shape:** O — the `merge` arm; nobody special'] }));
    expect(reading.shape).toBe('O');
    expect(reading.shape_raw).toBe('O — the `merge` arm; nobody special');
    expect(planShape(plan({ status: ['- **Shape:** `A`'] })).shape).toBe('NONE');
  });

  it('ignores a Shape line in backticks', () => {
    expect(planShape(plan({ status: ['- `**Shape:** A`'] })).shape).toBe('NONE');
  });

  it('reads front matter only where the file opens with it', () => {
    expect(planShape(['# A plan', '---', 'shape: a', '---'].join('\n')).shape).toBe('NONE');
  });

  it('reads CRLF line endings', () => {
    expect(planShape(plan({ status: ['- **Shape:** v'] }).replace(/\n/g, '\r\n')).shape).toBe('V');
  });
});

describe('planShape slices', () => {
  it('reads `<!-- shape: a -->` on a branch line as that slice shape A', () => {
    const reading = planShape(
      plan({
        slices: [
          '### One',
          '- `feature/x-one` — the first <!-- shape: a --> <!-- builds: one -->',
          '### Two',
          '- `feature/x-two` — the second',
        ],
      }),
    );
    expect(reading.slices).toEqual([{ branch: 'feature/x-one', shape: 'A' }, { branch: 'feature/x-two' }]);
    expect('shape' in reading.slices[1]!).toBe(false);
  });

  it('gives a backticked annotation no shape key', () => {
    const path = 'docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md';
    const reading = planShape(
      plan({
        slices: [
          lineOf(path, '- `feature/a-plan-names-its-shape-field`'),
          lineOf(path, '- `feature/a-plan-names-its-shape-blind`'),
        ],
      }),
    );
    expect(reading.slices).toEqual([
      { branch: 'feature/a-plan-names-its-shape-field' },
      { branch: 'feature/a-plan-names-its-shape-blind' },
    ]);
  });

  it('reads branch lines under `## Branches` too', () => {
    const text = ['## Branches', '', '- `bug/y` <!-- shape: O -->'].join('\n');
    expect(planShape(text).slices).toEqual([{ branch: 'bug/y', shape: 'O' }]);
  });

  it('reads no branch line outside the slice sections', () => {
    expect(planShape(plan({ body: ['- `feature/z` <!-- shape: a -->'] })).slices).toEqual([]);
  });
});

describe('normalizeShape', () => {
  it('reads a value by the value rule', () => {
    expect(normalizeShape('')).toBe('NONE');
    expect(normalizeShape('<!-- A -->')).toBe('NONE');
    expect(normalizeShape('i')).toBe('I');
    expect(normalizeShape('Ai')).toBe('UNKNOWN');
  });
});

describe('maskCode', () => {
  it('blanks inline code and keeps an unpaired backtick tail', () => {
    expect(maskCode('a `b` c')).toBe('a  c');
    expect(maskCode('a ``b ` c`` d')).toBe('a  d');
    expect(maskCode('a `b c')).toBe('a `b c');
  });
});

describe('planLineRegions', () => {
  it('labels each line by its region', () => {
    const text = ['---', 'shape: a', '---', '## Status', '- x', '## Slices', '- y', '## Notes', 'z'].join('\n');
    expect(planLineRegions(text)).toEqual([
      'front-matter',
      'front-matter',
      'front-matter',
      'body',
      'status',
      'body',
      'slices',
      'body',
      'body',
    ]);
  });
});

describe('the plan templates', () => {
  for (const path of ['.plot/templates/plan.md', 'skills/plot/templates/plan.md']) {
    it(`${path} carries a Shape comment line in ## Status beside Rounds`, () => {
      const text = repo(path);
      const lines = text.split('\n');
      const regions = planLineRegions(text);
      const at = lines.findIndex((l) => l.startsWith('- **Shape:**'));
      expect(at).toBeGreaterThan(-1);
      expect(regions[at]).toBe('status');
      expect(lines[at - 1]!.startsWith('- **Rounds:**')).toBe(true);
      const value = lines[at]!.slice('- **Shape:**'.length).trim();
      expect(value.startsWith('<!--')).toBe(true);
      expect(value.endsWith('-->')).toBe(true);
      for (const letter of ['V', 'A', 'H', 'I', 'O']) expect(value).toMatch(new RegExp(`\\b${letter}\\b`));
      expect(value).toMatch(/letter/i);
      expect(planShape(text).shape).toBe('NONE');
    });
  }
});
