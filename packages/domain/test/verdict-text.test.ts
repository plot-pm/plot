import { describe, it, expect } from 'vitest';
import { keyedFindingLines, reviewRoutes, reviewVerdict } from '../src/rules/verdict-text.ts';

const refused = (text: string): string => {
  const verdict = reviewVerdict(text);
  if (verdict.read !== 'refused') throw new Error('expected a refusal');
  return verdict.why;
};

describe('reviewVerdict', () => {
  it('reads the counts from the one Findings line', () => {
    expect(reviewVerdict('- a finding\n\nFindings: HIGH 2, MEDIUM 0, LOW 11\n')).toEqual({
      read: 'counted',
      counts: { high: 2, medium: 0, low: 11 },
    });
  });

  it('reads a file with CRLF line endings', () => {
    expect(reviewVerdict('x\r\nFindings: HIGH 0, MEDIUM 1, LOW 0\r\n')).toEqual({
      read: 'counted',
      counts: { high: 0, medium: 1, low: 0 },
    });
  });

  it('refuses a file with no Findings line', () => {
    expect(refused('- a finding\nno counts here\n')).toMatch(/no "Findings:" line/);
    expect(refused('')).toMatch(/no "Findings:" line/);
  });

  it('refuses a file with two Findings lines', () => {
    expect(refused('Findings: HIGH 0, MEDIUM 0, LOW 0\nFindings: HIGH 1, MEDIUM 0, LOW 0\n')).toMatch(/2 "Findings:" lines/);
  });

  it('refuses a non-integer count', () => {
    expect(refused('Findings: HIGH two, MEDIUM 0, LOW 0')).toMatch(/not "Findings: HIGH/);
    expect(refused('Findings: HIGH 1.5, MEDIUM 0, LOW 0')).toMatch(/not "Findings: HIGH/);
    expect(refused('Findings: HIGH -1, MEDIUM 0, LOW 0')).toMatch(/not "Findings: HIGH/);
    expect(refused('Findings: HIGH , MEDIUM 0, LOW 0')).toMatch(/not "Findings: HIGH/);
  });

  it('refuses counts in another order or with a severity missing', () => {
    expect(refused('Findings: MEDIUM 0, HIGH 0, LOW 0')).toMatch(/not "Findings: HIGH/);
    expect(refused('Findings: HIGH 0, MEDIUM 0')).toMatch(/not "Findings: HIGH/);
  });

  it('refuses a count beyond the safe integer range', () => {
    expect(refused('Findings: HIGH 99999999999999999999, MEDIUM 0, LOW 0')).toMatch(/out of range/);
  });
});


const ROUTED = [
  'F1 HIGH leaks a token. Route: fixer — the fix stays in reviewRoutes',
  'F2 HIGH wrong count. Route: ticket — needs the fleet pass',
  'F3 MEDIUM slow loop. Route: drop — measured at 2 ms',
  'Findings: HIGH 2, MEDIUM 1, LOW 0',
  'Routes: HIGH fixer 1 ticket 1 next-sprint 0; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 1; LOW fixer 0 ticket 0 next-sprint 0 drop 0',
].join('\n');

const routesRefused = (text: string): string => {
  const routes = reviewRoutes(text);
  if (routes.read !== 'refused') throw new Error(`expected a refusal, got ${routes.read}`);
  return routes.why;
};

describe('reviewRoutes', () => {
  it('answers each key with its severity, route and reason', () => {
    expect(reviewRoutes(ROUTED)).toEqual({
      read: 'routed',
      findings: [
        { key: 'F1', severity: 'HIGH', route: 'fixer', reason: 'the fix stays in reviewRoutes' },
        { key: 'F2', severity: 'HIGH', route: 'ticket', reason: 'needs the fleet pass' },
        { key: 'F3', severity: 'MEDIUM', route: 'drop', reason: 'measured at 2 ms' },
      ],
    });
  });

  it('reads list markers, CRLF line endings and a hyphen as the dash', () => {
    const text = ROUTED.replace('F1 HIGH', '- F1 HIGH').replace('Route: ticket —', 'Route: ticket -').replace(/\n/g, '\r\n');
    const routes = reviewRoutes(text);
    expect(routes.read).toBe('routed');
  });

  it('answers unrouted for a verdict with no Routes: line, not refused', () => {
    expect(reviewRoutes('F1 HIGH leaks.\nFindings: HIGH 1, MEDIUM 0, LOW 0\n')).toEqual({ read: 'unrouted' });
    expect(reviewRoutes('- [HIGH] leaks\nFindings: HIGH 1, MEDIUM 0, LOW 0\n')).toEqual({ read: 'unrouted' });
  });

  it('refuses a drop with no reason, an empty reason and a whitespace reason', () => {
    for (const tail of ['Route: drop', 'Route: drop —', 'Route: drop —   ']) {
      expect(routesRefused(ROUTED.replace('Route: drop — measured at 2 ms', tail))).toMatch(/F3 is routed drop with no reason/);
    }
  });

  it('refuses a HIGH routed drop, even with a reason', () => {
    const text = ROUTED.replace('Route: ticket — needs the fleet pass', 'Route: drop — not worth it');
    expect(routesRefused(text)).toMatch(/F2 is a HIGH routed drop/);
  });

  it('refuses a repeated key, even where the routes differ', () => {
    expect(routesRefused(ROUTED.replace('F2 HIGH', 'F1 HIGH'))).toMatch(/key F1 repeats/);
  });

  it('refuses a Routes: line that sums right but disagrees with the per-finding routes', () => {
    const text = ROUTED.replace('HIGH fixer 1 ticket 1 next-sprint 0', 'HIGH fixer 0 ticket 1 next-sprint 1');
    expect(routesRefused(text)).toMatch(/1 HIGH findings routed fixer, but the "Routes:" line counts 0/);
  });

  it('refuses finding lines that do not sum to the Findings: counts', () => {
    expect(routesRefused(ROUTED.replace('Findings: HIGH 2', 'Findings: HIGH 3'))).toMatch(/2 HIGH finding lines, but the "Findings:" line counts 3/);
  });

  it('refuses a keyed finding with no route or an unknown route', () => {
    expect(routesRefused(ROUTED.replace(' Route: fixer — the fix stays in reviewRoutes', ''))).toMatch(/F1 names no route/);
    expect(routesRefused(ROUTED.replace('Route: fixer', 'Route: later'))).toMatch(/F1 names an unknown route: later/);
  });

  it('refuses a Routes: line in another shape, a second Routes: line, and a refused Findings: line', () => {
    expect(routesRefused(`${ROUTED.split('\n').slice(0, 4).join('\n')}\nRoutes: fixer 1, ticket 1, next-sprint 0`)).toMatch(/not in the stated shape/);
    expect(routesRefused(`${ROUTED}\n${ROUTED.split('\n')[4]}`)).toMatch(/2 "Routes:" lines/);
    expect(routesRefused(ROUTED.replace('Findings: HIGH 2, MEDIUM 1, LOW 0\n', ''))).toMatch(/no "Findings:" line/);
  });

  it('leaves reviewVerdict counting a verdict that carries a Routes: line', () => {
    expect(reviewVerdict(ROUTED)).toEqual({ read: 'counted', counts: { high: 2, medium: 1, low: 0 } });
    expect(reviewVerdict(ROUTED.replace('F1 HIGH', 'F2 HIGH'))).toEqual({ read: 'counted', counts: { high: 2, medium: 1, low: 0 } });
  });
});

describe('keyedFindingLines', () => {
  it('answers the keyed finding lines, trimmed, and nothing else', () => {
    expect(keyedFindingLines(`intro\n  ${ROUTED}`)).toEqual([
      'F1 HIGH leaks a token. Route: fixer — the fix stays in reviewRoutes',
      'F2 HIGH wrong count. Route: ticket — needs the fleet pass',
      'F3 MEDIUM slow loop. Route: drop — measured at 2 ms',
    ]);
    expect(keyedFindingLines('- [HIGH] leaks\nFindings: HIGH 1, MEDIUM 0, LOW 0\n')).toEqual([]);
  });
});
