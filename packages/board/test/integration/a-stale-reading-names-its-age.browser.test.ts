import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Page } from 'playwright';
import {
  openCatalogue, board as buildBoard, card as buildCard, column, fleet as buildFleet,
  row as buildRow, type Catalogue,
} from '../catalogue/index.js';
import { type AgentRow } from '../../src/contract/schema.js';

/**
 * A branch row whose merged answer came from a store shows the store's read
 * time. `readingAge` is decided in `staleReadingAt` and worded in
 * `readingAgeLabel` (`packages/domain/test/stale-reading.test.ts`); this file
 * proves the page prints the label on the row that carries it, and on no other.
 */
const READ_AT = '2026-11-28T10:05:00.000Z';

const row = (over: Partial<AgentRow> = {}): AgentRow => buildRow({
  repo: 'garden', branch: 'feature/x', plan: 'landed', planFile: 'p-landed.md',
  wave: 'Implementation', state: 'merged', phase: 'Development', planState: 'approved', group: 'done',
  ageMinutes: 120, waitingOn: null, note: 'merged', pr: null,
  branchUrl: '', waitingDays: null, verdict: 'blocked',
  localDirty: false, localLocked: false, stuck: null, ...over,
});

describe('a stored merged answer names its read time (real browser renders the shipped artifact)', () => {
  let cat: Catalogue;
  let page: Page;

  beforeAll(async () => {
    cat = await openCatalogue();
    page = await cat.open('an-empty-estate', {
      tab: 'agents',
      over: {
        fleet: buildFleet({
          rows: [
            row({ branch: 'feature/landed-stored', wave: 'Stored', readingAge: READ_AT }),
            row({ branch: 'feature/landed-fresh', wave: 'Fresh' }),
          ],
        }),
        board: buildBoard({
          columns: [
            column({ phase: 'Discovery', cards: [] }),
            column({ phase: 'Design', cards: [] }),
            column({ phase: 'Development', cards: [] }),
            column({
              phase: 'Testing',
              cards: [buildCard({ slug: 'landed', title: 'A landed plan', type: 'feature', phase: 'Testing', path: 'p-landed.md', prs: [], phaseDate: '' })],
            }),
            column({ phase: 'Released', cards: [] }),
          ],
        }),
      },
    });
    await page.locator('[data-delivery-section="release-delivery"]').waitFor({ timeout: 10_000 });
    const doneToggle = page.locator('[data-section-toggle="release-delivery"]');
    if ((await doneToggle.count()) > 0 && (await doneToggle.getAttribute('aria-expanded')) === 'false') await doneToggle.click();
    // The plan's slices sit in a fold, the click a reader makes to see them.
    await page.locator('[data-plan-toggle="landed"]').click();
  }, 60_000);

  afterAll(async () => {
    await page?.close();
    await cat?.close();
  });

  const lineOf = (branch: string) =>
    page.locator('li[data-plan-line]').filter({ has: page.locator(`[data-plan-line-branch="${branch}"]`) });

  it('shows "as of" with the read time on the stored slice line, and nothing on the fresh one', async () => {
    const stored = lineOf('feature/landed-stored');
    await expect.poll(() => stored.count(), { timeout: 10_000 }).toBe(1);
    await expect.poll(() => stored.locator('[data-reading-age]').textContent()).toBe('as of 2026-11-28 10:05 UTC');
    const fresh = lineOf('feature/landed-fresh');
    await expect.poll(() => fresh.count()).toBe(1);
    expect(await fresh.locator('[data-reading-age]').count()).toBe(0);
  });
});
