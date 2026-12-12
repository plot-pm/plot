import { describe, expect, it } from 'vitest';

import type { FixerAttemptsRecord } from '../src/entities/fixer-attempts.ts';
import { routeDecideAction, routeDecideRowFacts, type RouteDecideFacts } from '../src/rules/route-decide-action.ts';

const facts = (over: Partial<RouteDecideFacts> = {}): RouteDecideFacts => ({
  unattended: false, busy: false, held: true, ticketCovers: true, budgetSpent: false, ...over,
});
const on = { enabled: true, reason: null };
const off = (reason: string) => ({ enabled: false, reason });

describe('routeDecideAction', () => {
  it('enables both controls on a held head with a covering ticket and budget left', () => {
    expect(routeDecideAction(facts())).toEqual({ accept: on, fixer: on });
  });

  it.each([
    ['unattended', { unattended: true, busy: true, held: false }],
    ['sending', { busy: true, held: false }],
    ['not-held', { held: false }],
  ] as const)('disables both controls as %s, in that order', (reason, over) => {
    expect(routeDecideAction(facts(over))).toEqual({ accept: off(reason), fixer: off(reason) });
  });

  it('disables Accept alone where no ticket covers the head', () => {
    expect(routeDecideAction(facts({ ticketCovers: false }))).toEqual({ accept: off('ticket-not-covering'), fixer: on });
  });

  it('disables Send to fixer alone where the HIGH budget is spent', () => {
    expect(routeDecideAction(facts({ budgetSpent: true }))).toEqual({ accept: on, fixer: off('budget-spent') });
  });

  it('reads an absent fact as unread, never as enabled', () => {
    const { ticketCovers: _t, budgetSpent: _b, ...bare } = facts();
    expect(routeDecideAction(bare)).toEqual({ accept: off('unread'), fixer: off('unread') });
  });
});

describe('routeDecideRowFacts', () => {
  const HEAD = 'a'.repeat(40);
  const high = { headSha: HEAD, finding: { kind: 'high', hash: 'h' } };
  const attempts = (n: number) => ({ v: 1, pr: 7, attempts: Array.from({ length: n }, () => high) }) as unknown as FixerAttemptsRecord;

  it('reads a covering ticket and budget left', () => {
    expect(routeDecideRowFacts({ v: 1, pr: 7, ticket: 'opened', id: '#1', heads: [HEAD] }, attempts(1), HEAD)).toEqual({ ticketCovers: true, budgetSpent: false });
  });

  it('reads no ticket and a spent budget', () => {
    expect(routeDecideRowFacts('none', attempts(2), HEAD)).toEqual({ ticketCovers: false, budgetSpent: true });
  });

  it('leaves out a fact whose record failed or does not read', () => {
    expect(routeDecideRowFacts(null, 'unreadable', HEAD)).toEqual({});
    expect(routeDecideRowFacts('unreadable', null, HEAD)).toEqual({});
  });
});
