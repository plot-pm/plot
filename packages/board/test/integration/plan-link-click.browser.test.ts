import { describe, it, beforeAll, afterAll } from 'vitest';
import {
  openCatalogue, scenario, sprint, type Catalogue,
} from '../catalogue/index.ts';

/**
 * A CLICK ON A PLAN NAME — `a-click-on-a-plan-story`, and the fetch-bound
 * slice that followed it (#2088, #2113).
 *
 * `onOpenPlanFile` remembers a click as `pendingPlan` while the board has not
 * loaded. Once the board arrives, a deferred effect resolves it: the modal
 * opens if a matching card exists, or the click falls back to
 * `/plan/<file>` navigation — `planLinkClick` (`@plot-pm/domain`) decides
 * which. Two more paths close the loop: a hard deadline
 * (`PENDING_PLAN_TIMEOUT_MS`) falls back on its own if the board never
 * answers at all, and a click already waiting when the board's OWN
 * unreachable signal turns true (not the fleet's — the two are counted on
 * different cadences) resolves to navigation immediately rather than sitting
 * out the rest of that deadline.
 */
/**
 * THE OTHER LINKS that open a board modal. The plan card's Open control
 * (`tiny-garden.browser.test.ts`), the story badge and the swimlane story header
 * (`story-overlay.browser.test.ts`) each have their click test already; this
 * is the one with none: the sprint control.
 */
describe('every other link that opens a board modal', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);
  afterAll(async () => {
    await cat?.close();
  });

  it('the sprint control in a story opens the sprint modal', async () => {
    const base = scenario('a-story-with-and-without-a-file').board;
    const page = await cat.open('a-story-with-and-without-a-file', {
      viewport: { width: 1280, height: 900 },
      over: {
        board: {
          ...base,
          stories: base.stories.map((s) =>
            s.slug === 'berry-patch' ? { ...s, sprints: [{ slug: 'spring-planting', planCount: 1 }] } : s),
          sprints: [sprint({
            slug: 'spring-planting', title: 'Spring planting', phase: 'Active',
            members: [{ slug: 'strawberry-netting', tier: 'must', checked: false }],
          })],
        },
      },
    });
    try {
      const badge = page
        .locator('article', { hasText: 'Net the strawberry bed' })
        .getByRole('link', { name: 'berry-patch' });
      await badge.waitFor({ timeout: 10_000 });
      await badge.click();
      const story = page.getByRole('dialog');
      await story.getByRole('heading', { name: 'Story' }).waitFor({ timeout: 5_000 });
      await story.getByRole('button', { name: 'spring-planting' }).click();
      await page.getByRole('dialog', { name: 'Sprint: Spring planting' })
        .waitFor({ state: 'visible', timeout: 5_000 });
    } finally {
      await page.close();
    }
  });
});
