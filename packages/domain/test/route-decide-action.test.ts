import { describe, expect, it } from 'vitest';

import { routeDecideAction, type RouteDecideFacts } from '../src/rules/route-decide-action.js';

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
