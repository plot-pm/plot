import { describe, expect, it } from 'vitest';

import { encodeRouteOutcome, routeOutcome, RouteOutcomeSchema } from '../src/rules/route-outcome.ts';

describe('routeOutcome', () => {
  it('decodes a keyed reviewer line', () => {
    expect(routeOutcome('next-sprint MEDIUM F3: two behaviours conflict')).toEqual({
      kind: 'route',
      route: 'next-sprint',
      severity: 'MEDIUM',
      key: 'F3',
      source: 'reviewer',
      reason: 'two behaviours conflict',
    });
  });

  it('decodes a fixer reroute line with source fixer', () => {
    expect(routeOutcome('same-sprint HIGH F2 by fixer: changes the merge arm')).toEqual({
      kind: 'route',
      route: 'same-sprint',
      severity: 'HIGH',
      key: 'F2',
      source: 'fixer',
      reason: 'changes the merge arm',
    });
  });

  it('decodes a key-free unrouted line with no key', () => {
    const decoded = routeOutcome('unrouted LOW: no-routes-line');
    expect(decoded).toEqual({ kind: 'route', route: 'unrouted', severity: 'LOW', source: 'reviewer', reason: 'no-routes-line' });
    expect('key' in decoded).toBe(false);
  });

  it('decodes a key-free plan-level line and keeps a reason that holds spaces and a dash whole', () => {
    expect(routeOutcome('next-sprint HIGH: shape-disagreement — a person approves the plan')).toEqual({
      kind: 'route',
      route: 'next-sprint',
      severity: 'HIGH',
      source: 'reviewer',
      reason: 'shape-disagreement — a person approves the plan',
    });
  });

  it('splits on the first `: ` only, so a reason may hold `: `', () => {
    expect(routeOutcome('fixer LOW F9: see: the merge arm')).toMatchObject({ kind: 'route', key: 'F9', reason: 'see: the merge arm' });
  });

  it('decodes a MEDIUM drop with a reason', () => {
    expect(routeOutcome('drop MEDIUM F4: cosmetic')).toEqual({
      kind: 'route',
      route: 'drop',
      severity: 'MEDIUM',
      key: 'F4',
      source: 'reviewer',
      reason: 'cosmetic',
    });
  });

  it('refuses a HIGH drop', () => {
    expect(routeOutcome('drop HIGH F1: x')).toEqual({ kind: 'refused', why: 'high-drop' });
  });

  it('refuses an unrouted line that carries a key', () => {
    expect(routeOutcome('unrouted HIGH F1: x')).toEqual({ kind: 'refused', why: 'unrouted-key' });
  });

  it('refuses an unknown route, including the reviewer\'s own word `ticket`', () => {
    expect(routeOutcome('later HIGH F1: x')).toEqual({ kind: 'refused', why: 'unknown-route' });
    expect(routeOutcome('ticket HIGH F1: x')).toEqual({ kind: 'refused', why: 'unknown-route' });
  });

  it('refuses an unknown severity, an empty reason and a text with no `: `', () => {
    expect(routeOutcome('fixer CRITICAL F1: x')).toEqual({ kind: 'refused', why: 'unknown-severity' });
    expect(routeOutcome('fixer HIGH F1: ')).toEqual({ kind: 'refused', why: 'no-reason' });
    expect(routeOutcome('moved')).toEqual({ kind: 'refused', why: 'unparseable' });
    expect(routeOutcome('fixer HIGH X1: x')).toEqual({ kind: 'refused', why: 'unparseable' });
    expect(routeOutcome('')).toEqual({ kind: 'refused', why: 'unparseable' });
  });

  it('answers a value its own schema accepts', () => {
    for (const text of ['fixer HIGH F1: a', 'unrouted MEDIUM: routes-refused', 'drop HIGH F1: x']) {
      expect(RouteOutcomeSchema.safeParse(routeOutcome(text)).success).toBe(true);
    }
  });
});

describe('encodeRouteOutcome', () => {
  const shapes = [
    { route: 'fixer', severity: 'HIGH', key: 'F1', source: 'reviewer', reason: 'stays inside builds' },
    { route: 'same-sprint', severity: 'HIGH', key: 'F2', source: 'fixer', reason: 'changes the merge arm' },
    { route: 'next-sprint', severity: 'MEDIUM', key: 'F3', source: 'reviewer', reason: 'two behaviours conflict' },
    { route: 'drop', severity: 'LOW', key: 'F4', source: 'reviewer', reason: 'cosmetic' },
    { route: 'unrouted', severity: 'LOW', source: 'reviewer', reason: 'no-routes-line' },
    { route: 'next-sprint', severity: 'HIGH', source: 'reviewer', reason: 'shape-disagreement — a person approves the plan: see' },
  ] as const;

  it.each(shapes)('round-trips $route $severity $source', (shape) => {
    const encoded = encodeRouteOutcome(shape);
    expect(encoded.kind).toBe('text');
    if (encoded.kind !== 'text') throw new Error('unreachable: asserted above');
    expect(routeOutcome(encoded.text)).toEqual({ kind: 'route', ...shape });
  });

  it('writes the documented line shape', () => {
    expect(encodeRouteOutcome({ route: 'same-sprint', severity: 'HIGH', key: 'F2', source: 'fixer', reason: 'x' })).toEqual({
      kind: 'text',
      text: 'same-sprint HIGH F2 by fixer: x',
    });
  });

  it('refuses what the decoder would refuse', () => {
    expect(encodeRouteOutcome({ route: 'drop', severity: 'HIGH', key: 'F1', source: 'reviewer', reason: 'x' })).toEqual({ kind: 'refused', why: 'high-drop' });
    expect(encodeRouteOutcome({ route: 'unrouted', severity: 'HIGH', key: 'F1', source: 'reviewer', reason: 'x' })).toEqual({ kind: 'refused', why: 'unrouted-key' });
    expect(encodeRouteOutcome({ route: 'fixer', severity: 'HIGH', key: 'F1', source: 'reviewer', reason: '' })).toEqual({ kind: 'refused', why: 'no-reason' });
    expect(encodeRouteOutcome({ route: 'fixer', severity: 'HIGH', key: '1', source: 'reviewer', reason: 'x' })).toEqual({ kind: 'refused', why: 'unparseable' });
    expect(encodeRouteOutcome({ route: 'fixer', severity: 'HIGH', key: 'F1', source: 'reviewer', reason: 'a\nb' })).toEqual({ kind: 'refused', why: 'unparseable' });
  });
});
