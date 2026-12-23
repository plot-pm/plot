import { describe, expect, it } from 'vitest';

import type { RunLogLine } from '../src/entities/run-log-line.ts';
import type { ArmShape } from '../src/rules/approval-arm.ts';
import { shapeReadingAt } from '../src/rules/shape-reading.ts';
import {
  findingRouteSeverity,
  SHAPE_ROUTE_REASONS,
  shapeRoundEnded,
  shapeRouteCause,
  shapeRouteKey,
  shapeRoutesOf,
  type ShapeRouteReadings,
} from '../src/rules/shape-route.ts';

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);

const planText = (author: string): string =>
  `# Fix\n\n## Status\n\n- **State:** Draft\n- **Issue:** #12\n- **Shape:** ${author}\n- **Review:** pr\n`;

const juror = (letter: string) => [{ name: 'shape-r1-domain.md', text: `Position: proceed\nShape: ${letter}\n\nWhy.\n` }];

const shape = (gates: 'on' | 'disagree' | 'all', author: string, jurorLetter: string | null, fleetdWrote: 'yes' | 'no' = 'no'): ArmShape => ({
  gates,
  reading: shapeReadingAt(planText(author), jurorLetter === null ? [] : juror(jurorLetter)),
  head: HEAD,
  fleetdWrote,
});

const readings = (over: Partial<ShapeRouteReadings>): ShapeRouteReadings => ({
  slug: 'fix',
  phase: 'draft',
  review: 'pr',
  branches: [],
  shape: { gates: 'off' },
  roundEnded: false,
  ...over,
});

const line = (over: Partial<RunLogLine>): RunLogLine => ({
  plan: 'p',
  branch: '',
  pr: '41',
  head: HEAD,
  step: 'route',
  outcome: '',
  at: '2026-12-09T12:00:00Z',
  ...over,
});

describe('shapeRouteCause', () => {
  it('author V and juror O under disagree answers shape-disagreement', () => {
    expect(shapeRouteCause(readings({ shape: shape('disagree', 'V', 'O') }))).toBe('shape-disagreement');
  });

  it('the same disagreement under on answers null', () => {
    expect(shapeRouteCause(readings({ shape: shape('on', 'V', 'O') }))).toBeNull();
  });

  it('juror H under on answers shape-h', () => {
    expect(shapeRouteCause(readings({ shape: shape('on', 'V', 'H') }))).toBe('shape-h');
  });

  it('author O under all answers shape-o, and under disagree null', () => {
    expect(shapeRouteCause(readings({ shape: shape('all', 'O', 'O') }))).toBe('shape-o');
    expect(shapeRouteCause(readings({ shape: shape('disagree', 'O', 'O') }))).toBeNull();
  });

  it('a fleetd-written plan with no juror letter answers shape-juror-absent only once the round ended', () => {
    expect(shapeRouteCause(readings({ shape: shape('disagree', 'V', null, 'yes'), roundEnded: false }))).toBeNull();
    expect(shapeRouteCause(readings({ shape: shape('disagree', 'V', null, 'yes'), roundEnded: true }))).toBe('shape-juror-absent');
  });

  it('a shape refusal other than shape-h answers null', () => {
    const twoJurors = [...juror('O'), { name: 'shape-r1-safety.md', text: 'Position: proceed\nShape: V\n' }];
    expect(shapeRouteCause(readings({ shape: { gates: 'disagree', reading: shapeReadingAt(planText('V'), twoJurors), head: HEAD } }))).toBeNull();
  });

  it('an agreed V plan, the gates off and a Design plan answer null', () => {
    expect(shapeRouteCause(readings({ shape: shape('all', 'V', 'V') }))).toBeNull();
    expect(shapeRouteCause(readings({}))).toBeNull();
    expect(shapeRouteCause(readings({ phase: 'design', shape: shape('disagree', 'V', 'V') }))).toBeNull();
  });
});

describe('shapeRoundEnded', () => {
  const base = { v: 1 as const, plan: 'p', head: HEAD, at: '2026-12-09T12:00:00Z' };

  it('reads no-command and ended for the current head as ended', () => {
    expect(shapeRoundEnded({ ...base, start: 'no-command' }, HEAD)).toBe(true);
    expect(shapeRoundEnded({ ...base, pid: 7, ended: '2026-12-09T13:00:00Z' }, HEAD)).toBe(true);
  });

  it('reads a started round, a failed start, an older head, no file and an unreadable file as not ended', () => {
    expect(shapeRoundEnded({ ...base, pid: 7 }, HEAD)).toBe(false);
    expect(shapeRoundEnded({ ...base, start: 'failed' }, HEAD)).toBe(false);
    expect(shapeRoundEnded({ ...base, head: OLD, start: 'no-command' }, HEAD)).toBe(false);
    expect(shapeRoundEnded('none', HEAD)).toBe(false);
    expect(shapeRoundEnded('unreadable', HEAD)).toBe(false);
  });
});

describe('shapeRoutesOf', () => {
  it('keys each next-sprint shape line by PR, head and cause, and skips every other line', () => {
    const keys = shapeRoutesOf([
      line({ outcome: `next-sprint HIGH: ${SHAPE_ROUTE_REASONS['shape-disagreement']}` }),
      line({ outcome: `next-sprint HIGH: ${SHAPE_ROUTE_REASONS['shape-h']}`, head: OLD }),
      line({ outcome: 'same-sprint HIGH: admitted fix to s' }),
      line({ outcome: 'next-sprint HIGH F1: not a shape cause' }),
      line({ outcome: 'same-sprint HIGH: shape-o — not next-sprint' }),
      line({ step: 'admit', outcome: `next-sprint HIGH: ${SHAPE_ROUTE_REASONS['shape-o']}` }),
    ]);
    expect([...keys]).toEqual([shapeRouteKey('41', HEAD, 'shape-disagreement'), shapeRouteKey('41', OLD, 'shape-h')]);
  });
});

describe('findingRouteSeverity', () => {
  it('reads the first same-sprint line of the PR on the head, and null where none exists', () => {
    const lines = [
      line({ pr: '12', outcome: 'next-sprint HIGH F1: later' }),
      line({ pr: '12', outcome: 'same-sprint MEDIUM F2: outside' }),
      line({ pr: '12', outcome: 'same-sprint HIGH F1: outside' }),
    ];
    expect(findingRouteSeverity(lines, 12, HEAD)).toBe('MEDIUM');
    expect(findingRouteSeverity(lines, 12, OLD)).toBeNull();
    expect(findingRouteSeverity(lines, 13, HEAD)).toBeNull();
  });
});
