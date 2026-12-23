import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { card } from '../catalogue/index.ts';
import { PlanCard } from '../../src/app/components/PlanCard.tsx';
import { presentCard } from '../../src/app/lib/card-presentation.ts';
import type { Card } from '../../src/contract/schema.ts';

const render = (c: Card) => renderToStaticMarkup(createElement(PlanCard, {
  card: c, accent: 'neutral', showSprint: true, showStory: true, onOpen: () => {},
}));

const fromSource = (c: Card, repo: string): Card => ({
  ...c, facts: { ...c.facts, ownership: { ...c.facts.ownership, planningRepo: repo } },
});

describe('a card names its planning repository', () => {
  it('a plan read from the Plan source clone shows the clone\'s owner/repo', () => {
    const c = fromSource(card({ slug: 'remote', title: 'Remote plan' }), 'acme/plans');
    const meta = presentCard(c.facts, 'plans').header.meta;
    expect(meta).toContainEqual(expect.objectContaining({
      kind: 'piece', piece: expect.objectContaining({ text: 'in acme/plans', data: { 'planning-repo': 'acme/plans' } }),
    }));
    expect(render(c)).toContain('in acme/plans');
  });

  it('a plan of this repository beside it shows no repository', () => {
    const own = card({ slug: 'own', title: 'Own plan', phase: 'Testing' });
    expect(own.facts.ownership.planningRepo).toBeUndefined();
    expect(render(own)).not.toContain('planning-repo');
  });

  it('an older server\'s facts without the field render without throwing', () => {
    const older = card({ slug: 'older', title: 'Older' });
    const ownership = { ...older.facts.ownership } as Record<string, unknown>;
    delete ownership.planningRepo;
    const html = render({ ...older, facts: { ...older.facts, ownership } } as Card);
    expect(html).toContain('Older');
    expect(html).not.toContain('planning-repo');
  });
});
