import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { expandAgentFolds } from '../helpers.ts';
import { openCatalogue, type Catalogue } from '../catalogue/index.ts';
import { type AgentRow, type Board, type Fleet, type Slice } from '../../src/contract/schema.ts';
import { withFacts } from '../fixtures/card-facts.ts';

/**
 * A SLICE WHOSE `Base:` DOES NOT READ SHOWS ITS HOLD ON THE DELIVERY ROW.
 *
 * The server carries `baseHold` on each branch row; the slice row's Start work
 * stays in its menu, disabled, with the hold's note as its reason.
 */
const GH = 'https://github.com/tiny/garden';

const row = (branch: string): AgentRow => ({
  repo: 'garden', branch, plan: 'beans', planFile: 'p-beans.md',
  wave: 'First', state: 'open', phase: 'Approved', group: 'not-started', ageMinutes: null,
  waitingOn: 'click', note: 'approved — nobody has taken it', pr: null,
  branchUrl: `${GH}/tree/${branch}`, waitingDays: 1, verdict: 'eligible',
  localDirty: false, localLocked: false, stuck: null, baseHold: 'base-unreadable',
});

const slice = (over: Partial<Slice>): Slice => ({
  plan: 'beans', name: 'First', branches: [], verdict: 'eligible',
  section: 'not-started', complete: false, planSliceCount: 2, ...over,
});

const fleet = (): Fleet => {
  const rows = [row('feature/beans-a'), { ...row('feature/beans-b'), wave: 'Second', baseHold: undefined }];
  return {
    generatedAt: new Date().toISOString(),
    ageSeconds: 1, ready: true, error: null, rows,
    slices: [
      slice({ name: 'First', branches: ['feature/beans-a'] }),
      slice({ name: 'Second', branches: ['feature/beans-b'] }),
    ],
    summary: { plans: 1, waves: 2, branches: 2, claimed: 0, eligible: 2, blocked: 0, deferred: 0 },
    stuck: { stuck: 0, artifact: 0, conflict: 0, unpushed: 0, ci: 0 },
    prAgeSeconds: 1, prNextInSeconds: 59, scanNextInSeconds: 4, prError: null,
    issues: [], issueAnswer: 'unsupported', issueError: null,
  } as Fleet;
};

const board = () => ({
  generatedAt: new Date().toISOString(),
  columns: [{ phase: 'Approved', cards: [withFacts({
    slug: 'beans', title: 'beans', type: 'feature', phase: 'Approved', path: 'p-beans.md', prs: [],
    controls: { approve: false, interrogate: false, roundsBadge: false, dispatch: true, readyToStart: true },
  })] }],
  checklist: [], sprints: [], stories: [],
  dispatch: { available: true, reason: '' },
  approve: { available: true, reason: '' },
  continue: { available: false, reason: '' },
  idea: { available: false, reason: '' },
  server: { restartCommand: '', port: 0 },
});

describe('a slice whose base does not read', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  it('shows Start work disabled with the base hold as its reason, and leaves the other slice startable', async () => {
    const page = await cat.open('an-empty-estate', {
      over: { fleet: fleet(), board: board() as unknown as Board },
      tab: 'agents',
      viewport: { width: 1400, height: 1200 },
    });
    try {
      await page.locator('[data-delivery-section="you"]').waitFor({ timeout: 10_000 });
      await expandAgentFolds(page);
      const held = page.locator('li[data-slice-row="First"]');
      await expect.poll(() => held.locator('[data-slice-actions]').count(), { timeout: 10_000 }).toBe(1);
      await held.locator('[data-slice-actions]').click();
      const start = held.locator('[role="menu"] [data-menu-item="start-work"]');
      await expect.poll(() => start.count()).toBe(1);
      expect(await start.getAttribute('aria-disabled')).toBe('true');
      expect(await start.getAttribute('data-menu-reason')).toBe('base-unreadable — edit or remove Base:');
      expect(await start.innerText()).toContain('base-unreadable — edit or remove Base:');
      await page.keyboard.press('Escape');

      const free = page.locator('li[data-slice-row="Second"]');
      await free.locator('[data-slice-actions]').click();
      await expect.poll(() => free.locator('[role="menu"]').getByRole('button', { name: /Start work/ }).count())
        .toBeGreaterThanOrEqual(1);
    } finally {
      await page.close();
    }
  });
});
