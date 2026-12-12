import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import {
  openCatalogue, board as buildBoard, card as buildCard, column, fleet as buildFleet,
  row as buildRow, type Catalogue,
} from '../catalogue/index.js';
import { controlsFor } from '../fixtures/card-controls.js';
import { DRAFT_PLAN_NOTE, type AgentRow } from '../../src/contract/schema.js';

/**
 * A PROVEN TRACER CARD SAYS `proven`, OFFERS DELIVER AND SITS IN DESIGN; A SLICE
 * HOLDING A `<!-- spike -->` BRANCH SHOWS THE SPIKE BADGE UNDER ANY NAME.
 *
 * Plan file: docs/plans/2026-12-11-a-tracer-plans-phase-and-deliverable-live-in-the-domain.md
 *
 * The rules are unit-tested in the domain: `planStatusWord`, `cardControls`'
 * `deliver` and `isSliceSpike`. This test proves the page shows their answers.
 */
const PROVEN = { slug: 'a-proven-tracer', path: 'docs/plans/2026-12-11-a-proven-tracer.md' };
const SPIKED = { slug: 'a-spiked-plan', path: 'docs/plans/2026-12-11-a-spiked-plan.md' };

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
const spiked = buildCard({
  slug: SPIKED.slug, title: 'A spiked plan', type: 'feature', phase: 'Discovery',
  path: SPIKED.path, prs: [], phaseDate: '', spikeBranches: ['feature/setup-one'],
});

const row = (over: Partial<AgentRow>): AgentRow => buildRow({
  repo: 'garden', branch: 'feature/x', plan: SPIKED.slug, planFile: SPIKED.path,
  wave: 'Setup', kind: 'wave', state: 'deferred', phase: 'Discovery', planState: 'draft', group: 'waiting-on-you',
  ageMinutes: 400, waitingOn: 'you', note: DRAFT_PLAN_NOTE, pr: null, branchUrl: '', waitingDays: 2,
  localDirty: false, localLocked: false, stuck: null, verdict: 'eligible', ...over,
});

const SLICES: Record<string, string[]> = {
  Setup: ['feature/setup-one', 'feature/setup-two'],
  Rest: ['feature/rest-one', 'feature/rest-two'],
};

const fleetRows: AgentRow[] = [
  ...Object.entries(SLICES).flatMap(([wave, branches]) => branches.map((branch) => row({ branch, wave }))),
  row({ branch: `idea/${SPIKED.slug}`, wave: '', kind: 'plan' }),
];

const fleetSlices = Object.entries(SLICES).map(([name, branches]) => ({
  plan: SPIKED.slug, name, branches, verdict: 'eligible' as const, section: 'waiting-on-you' as const,
  complete: false, planSliceCount: 2,
}));

describe('a proven tracer card and an annotated spike slice', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  const open = async (tab: 'board' | 'agents'): Promise<Page> => cat.open('an-empty-estate', {
    over: {
      board: buildBoard({
        columns: [
          column({ phase: 'Discovery', cards: [spiked] }),
          column({ phase: 'Design', cards: [proven, plain] }),
          column({ phase: 'Development', cards: [] }),
          column({ phase: 'Testing', cards: [] }),
          column({ phase: 'Released', cards: [] }),
        ],
        deliver: { available: true, reason: '' },
      }),
      fleet: buildFleet({ rows: fleetRows, slices: fleetSlices }),
    },
    tab,
    viewport: { width: 1600, height: 1200 },
  });

  it('shows the word proven on a proven tracer card in Design, and offers Deliver there', async () => {
    const page = await open('board');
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

  it('shows the spike badge on a slice named Setup that holds an annotated branch', async () => {
    const page = await open('agents');
    try {
      const section = page.locator('ul[role="grid"][aria-label^="Input to the fleet"]');
      const plan = section.locator(`li[data-plan-row="${SPIKED.slug}"]`);
      await plan.waitFor({ timeout: 10_000 });
      await plan.locator('[aria-expanded]').first().click();
      const setup = section.locator('[data-slice-row="Setup"]');
      await setup.waitFor({ timeout: 10_000 });
      expect(await setup.getAttribute('data-slice-spike')).toBe('');
      expect(await setup.locator('[data-slice-kind="spike"]').textContent()).toBe('spike');
      const rest = section.locator('[data-slice-row="Rest"]');
      expect(await rest.getAttribute('data-slice-spike')).toBeNull();
      expect(await rest.locator('[data-slice-kind="spike"]').count()).toBe(0);
    } finally { await page.close(); }
  });
});
