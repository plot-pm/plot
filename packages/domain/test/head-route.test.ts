import { describe, it, expect } from 'vitest';
import { headRoute } from '../src/rules/head-route.ts';
import type { FindingRoute, FindingSeverity, ReviewRoutes } from '../src/rules/review-verdict.ts';

const routed = (...findings: Array<[FindingSeverity, FindingRoute]>): ReviewRoutes => ({
  read: 'routed',
  findings: findings.map(([severity, route], i) => ({ key: `F${i + 1}`, severity, route, reason: 'r' })),
});

describe('headRoute', () => {
  it('answers next-sprint where any HIGH is routed next-sprint', () => {
    expect(headRoute(routed(['HIGH', 'fixer'], ['HIGH', 'next-sprint']))).toBe('next-sprint');
    expect(headRoute(routed(['HIGH', 'ticket'], ['HIGH', 'next-sprint']))).toBe('next-sprint');
  });

  it('answers ticket where any HIGH is routed ticket and none next-sprint', () => {
    expect(headRoute(routed(['HIGH', 'fixer'], ['HIGH', 'ticket']))).toBe('ticket');
  });

  it('answers fixer where every HIGH is routed fixer, whatever a MEDIUM or LOW says', () => {
    expect(headRoute(routed(['HIGH', 'fixer'], ['MEDIUM', 'next-sprint'], ['LOW', 'ticket']))).toBe('fixer');
  });

  it('answers unrouted for a refused verdict, an unrouted one and an absent one', () => {
    expect(headRoute({ read: 'refused', why: 'key F1 repeats' })).toBe('unrouted');
    expect(headRoute({ read: 'unrouted' })).toBe('unrouted');
    expect(headRoute(null)).toBe('unrouted');
  });
});
