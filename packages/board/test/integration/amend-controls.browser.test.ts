// Amend and Hold for edit at 375 px: the instruction field, its reasons and Lift stay inside the panel's and the menu's edge.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { type Locator, type Page } from 'playwright';
import { openCatalogue, board as buildBoard, type Catalogue } from '../catalogue/index.ts';
import type { Fleet, AgentRow } from '../../src/contract/schema.ts';
import type { AgentPanel } from '../../src/server/agent-panel.ts';
import { expandAgentFolds } from '../helpers.mjs';

const BRANCH = 'bug/the-board-amends-a-slice-in-review-with-a-long-branch-name';
const REASON = 'a person edits the review answer by hand before the agent goes on with the slice';

const row = (over: Partial<AgentRow> = {}): AgentRow => ({
  repo: 'plot', branch: BRANCH, plan: 'a-plan', planFile: '2026-12-07-a-plan.md', wave: 'Amend', state: 'wip', phase: null,
  group: 'working', ageMinutes: 3, note: 'claimed', pr: { number: 3971, url: '', draft: false, state: 'green', headSha: 'a'.repeat(40) },
  branchUrl: '', waitingDays: null, localDirty: false, localLocked: false, localAhead: 0, waitingOn: null, blockedBy: null, stuck: null,
  worker: 'finished', ...over,
} as AgentRow);

const fleet = (rows: AgentRow[]): Fleet => ({
  generatedAt: new Date().toISOString(), ageSeconds: 1, readRef: 'abc', readRefAge: 1, localHead: 'abc',
  ready: true, error: null, shrink: null, rows,
  agents: rows.map((r) => ({
    session: `s-${r.branch}`, branch: r.branch, worktree: '/tmp/wt', command: '', startedAt: '', pid: '', previousPid: '', relaunches: 0, state: 'running' as const,
  })),
  summary: { plans: 1, waves: 1, branches: rows.length, claimed: rows.length, eligible: 0, blocked: 0, deferred: 0 },
  stuck: null, prAgeSeconds: null, prNextInSeconds: 0, scanNextInSeconds: 5, prError: null,
} as unknown as Fleet);

const panel = (worker: string): AgentPanel => ({
  ok: true, branch: BRANCH, worktree: '/tmp/wt', plan: '2026-12-07-a-plan.md', wave: 'Amend', worker, pid: '', uptimeSeconds: null, command: '',
} as unknown as AgentPanel);

/** Whether `inner`'s box lies inside `outer`'s box, to the pixel. */
const inside = async (inner: Locator, outer: Locator): Promise<boolean> => {
  const a = await inner.boundingBox();
  const b = await outer.boundingBox();
  if (a === null || b === null) return false;
  return a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;
};

describe('Amend and Hold for edit at 375 px', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);

  afterAll(async () => {
    await cat?.close();
  });

  const held = buildBoard({
    editHolds: [{ holds: true, word: 'person-hold', branch: BRANCH, since: '2026-12-07T15:30:00.000Z', by: 'jwloka', reason: REASON }],
  });

  const open = async (worker: string): Promise<Page> => {
    const page = await cat.open('an-empty-estate', {
      over: { board: held, fleet: fleet([row({ worker })]) },
      tab: 'agents',
      viewport: { width: 375, height: 900 },
    });
    await page.route('**/api/agent-panel*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(panel(worker)) }));
    await page.getByText('Working').first().waitFor({ timeout: 10_000 });
    await expandAgentFolds(page);
    return page;
  };

  const openMenu = async (page: Page): Promise<Locator> => {
    await page.locator('[data-section="fleet"] [data-row-actions]').first().click();
    const menu = page.locator('[role="menu"]').first();
    await menu.waitFor({ timeout: 5_000 });
    return menu;
  };

  // The menu itself anchors to the right of its trigger, and at 375 px the trigger sits 41 px from the left, so the
  // menu starts left of the viewport whatever its items are. The items are asserted against the menu's own edge.
  it('lists Amend and Lift edit hold in the agent menu, inside its edge', async () => {
    const page = await open('running');
    try {
      const menu = await openMenu(page);
      const amend = menu.locator('[data-menu-item="amend"]');
      const hold = menu.locator('[data-menu-item="edit-hold"]');
      expect(await amend.getAttribute('data-menu-reason')).toBe('worker running');
      expect(await hold.innerText()).toContain('Lift edit hold');
      expect(await inside(amend, menu)).toBe(true);
      expect(await inside(hold, menu)).toBe(true);
    } finally {
      await page.close();
    }
  });

  it('keeps the disabled reason, the hold line and Lift inside the panel', async () => {
    const page = await open('running');
    try {
      await (await openMenu(page)).locator('[data-worker-log-open]').dispatchEvent('click');
      const dialog = page.locator('[data-worker-log]');
      const controls = dialog.locator('[data-amend-controls]');
      await controls.waitFor({ timeout: 5_000 });
      expect(await controls.locator('[data-amend-disabled]').innerText()).toBe('worker running');
      expect(await controls.locator('[data-edit-hold-line]').innerText()).toContain(REASON);
      for (const part of ['[data-amend-disabled]', '[data-edit-hold-line]', '[data-edit-hold-button="lift"]', '[data-amend-button]']) {
        expect(await inside(controls.locator(part), dialog), part).toBe(true);
      }
      expect(await inside(controls, dialog)).toBe(true);
    } finally {
      await page.close();
    }
  });

  it('keeps the armed instruction field inside the panel', async () => {
    const page = await open('finished');
    try {
      await (await openMenu(page)).locator('[data-worker-log-open]').dispatchEvent('click');
      const dialog = page.locator('[data-worker-log]');
      const controls = dialog.locator('[data-amend-controls]');
      await controls.locator('[data-amend-button]').click();
      const field = controls.locator('[data-amend-instruction]');
      await field.waitFor({ timeout: 5_000 });
      await field.fill('answer the review finding on the parser');
      expect(await inside(field, dialog)).toBe(true);
      expect(await inside(controls.locator('[data-edit-hold-button="lift"]'), dialog)).toBe(true);
      expect(await controls.locator('[data-amend-button]').innerText()).toBe('Send amendment');
    } finally {
      await page.close();
    }
  });
});
