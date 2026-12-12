// The Lift control of a held PR row shows the line `prHoldRowLine` decides.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { prHoldRowLine, type PrPersonHold } from '@plot-pm/domain/rules/pr-hold-person';
import { PrHoldControl } from '../../src/app/components/PrHoldControl.tsx';

const held: PrPersonHold = {
  holds: true, word: 'person-hold', pr: 3940, since: '2026-12-05T21:53:00.000Z', by: 'jwloka', reason: 'waits for the vendor',
};

describe('PrHoldControl', () => {
  it('shows Lift and the domain line on a held PR row', () => {
    const facts = { state: 'open', draft: false } as const;
    const html = renderToStaticMarkup(createElement(PrHoldControl, { pr: 3940, facts, hold: held }));
    expect(html).toContain('data-pr-hold="lift"');
    expect(html).toContain(`>${prHoldRowLine(facts, held)}</span>`);
    expect(html).toContain('held by jwloka since 21:53 UTC · waits for the vendor');
    expect(html).toMatch(/<button[^>]*data-pr-hold-button[^>]*>Lift<\/button>/);
    expect(html).not.toMatch(/<button[^>]* disabled=""/);
  });
});
