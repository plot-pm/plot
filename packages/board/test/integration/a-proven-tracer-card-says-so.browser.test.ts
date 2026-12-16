import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import {
  openCatalogue, board as buildBoard, card as buildCard, column, type Catalogue,
} from '../catalogue/index.ts';
import { controlsFor } from '../fixtures/card-controls.ts';

/**
 * A PROVEN TRACER CARD SAYS `proven`, OFFERS DELIVER AND SITS IN DESIGN.
 *
 * Plan file: docs/plans/2026-12-11-a-tracer-plans-phase-and-deliverable-live-in-the-domain.md
 *
 * The rules are unit-tested in the domain: `planStatusWord` and `cardControls`'
 * `deliver`. This test proves the page shows their answers.
 */
const PROVEN = { slug: 'a-proven-tracer', path: 'docs/plans/2026-12-11-a-proven-tracer.md' };

const provenOver = { state: 'approved', status: 'proven' as const, phase: 'Design' };
const proven = buildCard({
  slug: PROVEN.slug, title: 'A proven tracer', type: 'feature', path: PROVEN.path, prs: [], phaseDate: '',
  ...provenOver,
  deliverable: controlsFor(provenOver).deliver || undefined,
});
const plain = buildCard({
  slug: 'a-design-plan', title: 'A design plan', type: 'feature', phase: 'Design',
  path: 'docs/plans/2026-12-11-a-design-plan.md', prs: [], phaseDate: '',
});

describe('a proven tracer card', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  const open = async (): Promise<Page> => cat.open('an-empty-estate', {
    over: {
      board: buildBoard({
        columns: [
          column({ phase: 'Discovery', cards: [] }),
          column({ phase: 'Design', cards: [proven, plain] }),
          column({ phase: 'Development', cards: [] }),
          column({ phase: 'Testing', cards: [] }),
          column({ phase: 'Released', cards: [] }),
        ],
        deliver: { available: true, reason: '' },
      }),
    },
    tab: 'board',
    viewport: { width: 1600, height: 1200 },
  });

  it('shows the word proven on a proven tracer card in Design, and offers Deliver there', async () => {
    const page = await open();
    try {
      const card = page.locator(`#plan-${PROVEN.slug}`);
      await card.waitFor({ timeout: 10_000 });
      await expect.poll(() => card.locator('[data-status-word="proven"]').count(), { timeout: 10_000 }).toBe(1);
      expect(await card.locator('[data-status-word="proven"]').textContent()).toContain('proven');
      const design = page.locator('section', { has: page.locator('h2', { hasText: 'Design' }) });
      expect(await design.locator(`#plan-${PROVEN.slug}`).count()).toBe(1);
      expect(await card.locator(`[data-deliver="${PROVEN.slug}"]`).count()).toBe(1);
      expect(await page.locator('#plan-a-design-plan [data-status-word]').count()).toBe(0);
    } finally { await page.close(); }
  });
});
