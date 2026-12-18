import { describe, it, expect } from 'vitest';

import { CardSchema, type Card } from '../../src/contract/schema.ts';
import { presentCard, presentDetails } from '../../src/app/lib/card-presentation.ts';
import { planFactsOf, type CardFields } from '../../src/server/plan-facts.ts';

/**
 * WHAT A PLAN'S CARD SAYS ABOUT WHAT ITS SLICES COST.
 *
 * THE CARD LEADS WITH COVERAGE. The four counters span five orders of
 * magnitude, so a glance reads the largest as the cost even though nothing
 * summed it. The badge says how much was measured; the counters are on the
 * tooltip, deferred rather than withheld.
 */

describe('the cost field\'s schema', () => {
  it('refuses a fifth summed field — asserted on the KEY SET', () => {
    // Prose cannot catch a helpful `total` beside the four, and neither can a
    // DOM test: a summed field sitting unrendered in the payload passes every
    // assertion about what the screen shows. `.strict()` on the schema is what
    // makes this a gate, and this proves the gate is wired.
    const tokens = { inputTokens: 1, outputTokens: 10, cacheCreationTokens: 100, cacheReadTokens: 1000 };
    const cost = { tokens, measured: 1, absent: 0, unreadable: 0, fromRuns: 0, slices: 1 };
    const costSchema = CardSchema.shape.cost;
    expect(costSchema.safeParse(cost).success).toBe(true);
    expect(costSchema.safeParse({ ...cost, tokens: { ...tokens, totalTokens: 1111 } }).success).toBe(false);
  });
});

describe('the cost a reader sees, worded by the card presentation', () => {
  const card = (over: Partial<Card> = {}): CardFields => ({
    slug: 'x', title: 'X', type: 'feature', phase: 'Development',
    path: 'docs/plans/2026-09-16-x.md', prs: [], phaseDate: '', issues: [],
    controls: { approve: false, needsDesign: false, interrogate: false, roundsBadge: false, dispatch: true, readyToStart: false, approveSpike: false, confirmSlices: false, spikeState: null },
    ...over,
  });
  const cost = (over: Partial<NonNullable<Card['cost']>> = {}): Card['cost'] => ({
    tokens: {
      inputTokens: 502,
      outputTokens: 107_182,
      cacheCreationTokens: 528_331,
      cacheReadTokens: 40_690_450,
    },
    measured: 3, absent: 2, unreadable: 0, slices: 5, ...over,
  });
  /**
   * The cost piece a reader sees: on the card's status where it was measured,
   * else in the detail view; undefined where neither shows one.
   */
  const costPiece = (over: Partial<Card> = {}, extras = {}) => {
    const facts = planFactsOf(card(over), extras);
    const onCard = presentCard(facts, 'plans').status.signals
      .flatMap((part) => (part.kind === 'piece' ? [part.piece] : []))
      .find((piece) => 'cost' in piece.data);
    return onCard ?? presentDetails(facts).cost ?? undefined;
  };
  const costText = (over: Partial<Card> = {}) => costPiece(over)?.text ?? '';
  const costDetail = (over: Partial<Card> = {}) => costPiece(over)?.detail ?? '';

  it('leads with COVERAGE and shows no counter value', () => {
    // The card that "technically shows the cost" by printing 40,690,450 is the
    // failure this catches. The counters span five orders of magnitude, so the
    // eye takes the largest as the total even though nothing summed it.
    const text = costText({ cost: cost() });

    expect(text).toBe('measured on 3 of 5 slices');
    for (const counter of ['502', '107182', '107,182', '528331', '40690450', '40,690,450']) {
      expect(text).not.toContain(counter);
    }
  });

  it('keeps the four counters REACHABLE, on the detail', () => {
    // Deferred, not withheld: refusing them at a glance is not refusing them.
    const detail = costDetail({ cost: cost() });

    expect(detail).toContain('502');
    expect(detail).toContain('107,182');
    expect(detail).toContain('528,331');
    expect(detail).toContain('40,690,450');
    expect(detail).toContain('3 of 5 slices measured');
    expect(detail).toContain('2 not measured here');
  });

  it('says beside the figure that SDK run lines count subagents and compaction', () => {
    expect(costDetail({ cost: cost({ fromRuns: 2 }) })).toContain(
      '2 of the measured slices are read from SDK run lines, which include subagents and compaction',
    );
    expect(costDetail({ cost: cost() })).not.toContain('SDK run lines');
  });

  it('says the cost was NOT MEASURED HERE, in the detail view, rather than a zero', () => {
    expect(costText({ cost: cost({ tokens: null, measured: 0, absent: 5 }) })).toBe('cost not measured here');
    expect(costText({ cost: cost({ tokens: null, measured: 0, absent: 0, unreadable: 5 }) }))
      .toBe('cost not measured here (5 unreadable)');
    expect(costPiece({ cost: cost({ tokens: null, measured: 0, absent: 5 }) })?.tone).toBe('unknown');
  });

  it('names an unreadable record beside a partial sum', () => {
    expect(costText({ cost: cost({ unreadable: 1 }) })).toBe('measured on 3 of 5 slices · 1 unreadable');
  });

  it('says the cost is unknown where the spend record could not be read', () => {
    expect(costPiece({ cost: cost() }, { spendRead: false })?.text).toBe('cost unknown — spend record unreadable');
  });

  it('says nothing for a payload carrying no cost', () => {
    expect(costText()).toBe('');
  });

  it('says nothing for a plan naming no slices', () => {
    expect(costText({ cost: cost({ slices: 0, measured: 0, absent: 0, tokens: null }) })).toBe('');
  });
});
