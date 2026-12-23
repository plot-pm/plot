import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  BRANCH_LINE,
  SHAPE_KEY_LINE,
  SLICE_SHAPE_ANNOTATION,
  blindPlanText,
  maskCode,
  planLineRegions,
  planShape,
} from '../src/rules/plan-shape.ts';
import { describingAs, type Disagreement, type Sides } from './compare.ts';

/**
 * The blind copy against the shape read, over this repository's plans and a
 * set of fixtures: `planShape(blindPlanText(text))` must read `NONE` with no
 * slice shape. A spelling that `planShape` accepts and `blindPlanText` misses
 * is a disagreement that names the plan and the line.
 *
 * Measured 2026-12-09: no plan in `docs/plans/` carries a shape value, so the
 * plans half passes with nothing to strip, and only the fixtures can fail this
 * test. A green run is not evidence of coverage until plans carry the field.
 *
 * On a disagreement the branch stops. Adjusting either side to make this pass
 * is the one move this tier forbids.
 */

const ROOT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');

const SIDES: Sides = { left: 'blind-copy', right: 'expected' };
const report = describingAs(SIDES);

/** A plan with `status` lines in `## Status`, optional front matter and slice lines. */
const plan = ({ status = [] as string[], front = undefined as string[] | undefined, slices = [] as string[] } = {}): string =>
  [
    ...(front ? ['---', ...front, '---'] : []),
    '# A fixture plan',
    '',
    '## Status',
    '',
    '- **State:** Draft',
    ...status,
    '',
    '## Slices',
    '',
    ...slices,
    '',
  ].join('\n');

/** One fixture per spelling the reader accepts, each read as a shape before the strip. */
const FIXTURES: Record<string, string> = {
  'fixture:status-bold': plan({ status: ['- **Shape:** A — data model; a technology expert'] }),
  'fixture:status-star': plan({ status: ['* Shape: v'] }),
  'fixture:status-bold-key': plan({ status: ['**Shape**: v'] }),
  'fixture:status-two-lines': plan({ status: ['- **Shape:** I', '- **Shape:** O'] }),
  'fixture:front-matter': plan({ front: ['shape: o'] }),
  'fixture:front-matter-quoted': plan({ front: ['title: x', 'Shape: "i"'] }),
  'fixture:slice-annotation': plan({
    slices: ['- `feature/x-one` — the `first` <!-- builds: b --> <!-- shape: A --> <!-- tests: t -->'],
  }),
  'fixture:branches-annotation': ['## Branches', '', '- `bug/y` <!--shape:o-->'].join('\n'),
  'fixture:crlf': plan({ status: ['- **Shape:** v'], slices: ['- `feature/x` <!-- shape: h -->'] }).replace(/\n/g, '\r\n'),
};

/** The 1-based lines of `text` that `planShape` reads a shape from. */
const shapeLines = (text: string): number[] => {
  const regions = planLineRegions(text);
  return text.split('\n').flatMap((raw, i) => {
    const line = raw.replace(/\r$/, '');
    const key = (regions[i] === 'status' || regions[i] === 'front-matter') && SHAPE_KEY_LINE.test(maskCode(line));
    const note = regions[i] === 'slices' && BRANCH_LINE.test(line) && SLICE_SHAPE_ANNOTATION.test(maskCode(line));
    return key || note ? [i + 1] : [];
  });
};

/** The disagreements of one subject's blind copy. */
const disagreements = (subject: string, text: string): Disagreement[] => {
  const blind = blindPlanText(text);
  const reading = planShape(blind);
  const lines = shapeLines(blind).join(',') || 'none';
  const found: Disagreement[] = [];
  if (reading.shape !== 'NONE') {
    found.push({ subject, field: `shape (lines ${lines})`, adapter: reading.shape, production: 'NONE' });
  }
  for (const slice of reading.slices) {
    if (slice.shape !== undefined) {
      found.push({ subject, field: `slice ${slice.branch} (lines ${lines})`, adapter: slice.shape, production: 'absent' });
    }
  }
  return found;
};

describe('the blind copy of a plan reads no shape', () => {
  const plans = execFileSync('git', ['ls-files', '--', ':(glob)docs/plans/*.md'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((line) => line !== '');

  it('reads a non-empty estate', () => {
    expect(plans.length).toBeGreaterThan(500);
  });

  it('reads a shape from every fixture before the strip', () => {
    const unread = Object.entries(FIXTURES).filter(([, text]) => {
      const reading = planShape(text);
      return reading.shape === 'NONE' && reading.slices.every((slice) => slice.shape === undefined);
    });
    expect(unread.map(([name]) => name)).toEqual([]);
  });

  it('strips every fixture to a copy that reads NONE with no slice shape', () => {
    const found = Object.entries(FIXTURES).flatMap(([name, text]) => disagreements(name, text));
    expect(found.map(report)).toEqual([]);
  });

  it('strips every plan in docs/plans/ to a copy that reads NONE with no slice shape', () => {
    const found = plans.flatMap((file) => disagreements(file, readFileSync(path.join(ROOT, file), 'utf8')));
    expect(found.map(report)).toEqual([]);
  });
});
