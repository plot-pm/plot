import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Page } from 'playwright';
import { agentLoop, type AgentLoopReadings } from '@plot-pm/domain/workflows/agent-loop';
import { killedWorkerEnding } from '@plot-pm/domain/rules/ending-action';
import { readEnding } from '@plot-pm/domain/entities/ending';
import { deskFs } from '@plot-pm/domain/adapters/desk/desk-fs';
import type { Trees } from '@plot-pm/domain/ports/trees';
import { expandAgentFolds } from '../helpers.ts';
import { openCatalogue, scenario, row as buildRow, fleet as buildFleet, type Catalogue } from '../catalogue/index.ts';
import { withEndedDesks } from '../../src/server/ended-desks.ts';
import { type AgentEntry, type Fleet } from '../../src/contract/schema.ts';

/**
 * TWO PLACEMENTS, SEEN. The deciding is in the domain (`quietPlacement`,
 * `endedDeskPlacement`) and unit-tested there; these tests state the input the
 * rule produced and read the screen:
 *
 * - a `quiet` row appears under Work items › Queued and not under You (#1758);
 * - a stopped agent whose desk owes nothing is absent from You and from
 *   Fleet, and lands under Not placed with its ending note (#1743, ruled
 *   again on 2026-12-02: a stopped desk is not a free agent).
 */
const BRANCH = 'bug/done-slice';
const deskRoots: string[] = [];

/** `agentLoop` ROW 2: a free loop whose wait reached `Worker bound`. */
const FREE_WAIT_RAN_OUT = {
  assignedBranch: '', waitedSeconds: 28851, boundSeconds: 28800, registration: 'unset', claim: null,
  takeUpRefused: null, takeUpCause: '', base: 'origin/main', cut: { verdict: 'ok', plotBase: 'main', declared: '', recorded: '' }, mergedName: { kind: 'free' }, continuation: null, running: null, exit: null, startRetries: 0,
  maxStartRetries: 2, markerWritten: false, markerText: '', handBack: null, checksResumeId: '',
  handBackSummary: '', localChecks: null, sliceRuns: 0, sliceMaxRuns: 12, backgroundDropResumed: false,
  sliceCostUsd: null, sliceMaxSpendUsd: null, resetRefusals: [], deskBranch: '', pushed: false, prOpen: false,
  commitBeyondClaim: 'unanswerable', checks: null, checksPassed: null, tip: 'pushed', correctionAttempts: 0,
  correctionBudget: 2, pr: null, correctionText: '', resumeId: '', passAt: '2026-10-15T08:40:00.000Z',
  worktree: '', session: 'free-04e1f562',
} satisfies AgentLoopReadings;

/**
 * A desk directory holding what a free desk whose wait ran out holds: the
 * loop's own `free-wait-expired` ending as the desk adapter writes it, and the
 * loop's exit code as the wrapper records it — the same shape
 * `ended-desks.test.ts`'s `freeWaitDesk()` builds, reused here so this file's
 * `ended` fixture comes from `withEndedDesks` rather than a hand-built object.
 * The supervisor composes no ending for a desk that holds one.
 */
const freeWaitDesk = async (): Promise<string> => {
  const desk = mkdtempSync(join(tmpdir(), 'plot-row-placement-'));
  deskRoots.push(desk);
  const decision = agentLoop({ ...FREE_WAIT_RAN_OUT, worktree: desk });
  const ending = decision.writes.find((w) => w.kind === 'loop-end');
  expect(ending).toMatchObject({ reason: 'free-wait-expired', actor: 'agent', branch: '', exitCode: 124 });
  const exit = String(decision.detail.exitCode);
  writeFileSync(join(desk, '.plot-worker.exit'), exit);
  const noMainCheckout = { list: async () => ({ ok: false, why: 'failed' }) } as unknown as Trees;
  expect((await deskFs(noMainCheckout).writeEnding(desk, ending as never)).ok).toBe(true);
  expect(killedWorkerEnding({ ending: readEnding(readFileSync(join(desk, '.plot-worker.ending.json'), 'utf8')), exit, loopAlive: false, branch: BRANCH })).toBeNull();
  return desk;
};

describe('row placement (real browser renders the shipped artifact)', () => {
  let cat: Catalogue;

  beforeAll(async () => {
    cat = await openCatalogue();
  }, 60_000);
  afterAll(async () => {
    await cat?.close();
    for (const root of deskRoots) rmSync(root, { recursive: true, force: true });
  });

  const envelope = () => {
    const { agents: _a, summary: _s, rows: _r, ...rest } = scenario('ten-rows-one-kind-each').fleet;
    return rest;
  };

  /** A Delivery tab section by its `DELIVERY_LAYOUT` key. */
  const inSection = (page: Page, key: string) => page.locator(`section[data-section="${key}"]`);
  /** A group inside a section by its `DELIVERY_LAYOUT` key. */
  const inGroup = (page: Page, key: string) => page.locator(`[data-group="${key}"]`);
  const open = async (over: Partial<Fleet>): Promise<Page> => {
    const page = await cat.open('ten-rows-one-kind-each', {
      tab: 'agents',
      over: { fleet: buildFleet({ ...envelope(), ...over }) as Fleet },
    });
    await inSection(page, 'you').waitFor({ timeout: 10_000 });
    await expandAgentFolds(page);
    return page;
  };

  /** The Not placed lines with the reason `stopped`, with the section unfolded first. */
  const stoppedLines = async (page: Page) => {
    await page.locator('[data-unplaced]').waitFor({ timeout: 10_000 });
    const toggle = page.locator('[data-section-toggle="not-placed"]');
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    return page.locator('[data-unplaced-row][data-unplaced-reason="stopped"]');
  };

  it('shows a quiet-kind row under Queued, including an abandoned one', async () => {
    const page = await open({
      rows: [
        buildRow({
          branch: 'feature/nobody-here', plan: 'garden', wave: 'nobody-slice', state: 'wip', group: 'quiet',
          ageMinutes: 60 * 24 * 40, note: 'nobody is on it — last commit 40 days ago', quietKind: 'quiet',
        }),
        buildRow({
          branch: 'feature/left-behind', plan: 'garden', wave: 'left-behind-slice', state: 'wip', group: 'quiet',
          ageMinutes: 60 * 24 * 126, note: 'commits, no PR ever opened — last commit 126 days ago',
          quietKind: 'abandoned',
        }),
      ],
    });
    try {
      // No agent acts on either slice, so the placement rule queues both.
      await expect.poll(() => inGroup(page, 'queued').locator('[data-branch="feature/nobody-here"]').count()).toBe(1);
      expect(await inSection(page, 'you').locator('[data-branch="feature/nobody-here"]').count()).toBe(0);
      // An abandoned row is placed by the same rule.
      expect(await inGroup(page, 'queued').locator('[data-branch="feature/left-behind"]').count()).toBe(1);
      expect(await inSection(page, 'you').locator('[data-branch="feature/left-behind"]').count()).toBe(0);
    } finally {
      await page.close();
    }
  });

  const stopped = (over: Partial<AgentEntry> = {}): AgentEntry => ({
    session: 'sess0001', identity: 'manifest', branch: '', checkout: 'bug/done-slice',
    worktree: '/wt/free-ended', command: '', startedAt: '', pid: '', previousPid: '',
    relaunches: 0, state: 'stalled', ...over,
  });

  it('lists a stopped agent that holds no item under Not placed, never in Fleet or You', async () => {
    const page = await open({ rows: [], agents: [stopped()] });
    try {
      const lines = await stoppedLines(page);
      await expect.poll(() => lines.count()).toBe(1);
      expect(await lines.textContent()).toContain('the process of this agent has stopped, and it holds no item');
      expect(await inSection(page, 'fleet').locator('[data-agent-row]').count()).toBe(0);
      expect(await inSection(page, 'you').locator('[data-agent-row]').count()).toBe(0);
    } finally {
      await page.close();
    }
  });

  it('removes a stopped agent whose desk owes nothing from You', async () => {
    const page = await open({
      rows: [],
      agents: [
        stopped({
          ended: {
            section: 'quiet',
            owesPerson: false,
            note: 'ended after 8 h with no slice offered — reaped on the next pass',
          },
        }),
      ],
    });
    try {
      await inSection(page, 'you').waitFor({ timeout: 10_000 });
      expect(await inSection(page, 'you').locator('[data-agent-row]').count()).toBe(0);
    } finally {
      await page.close();
    }
  });

  it('lists a released free desk under Not placed with its ending note, built via withEndedDesks over a real desk fixture', async () => {
    const mergedRow = buildRow({ branch: BRANCH, state: 'merged', group: 'done', worker: 'failed' });
    const [withEnding] = withEndedDesks(
      [stopped({ checkout: BRANCH, worktree: await freeWaitDesk() })],
      [mergedRow],
    );
    const page = await open({ rows: [], agents: [withEnding!] });
    try {
      const lines = await stoppedLines(page);
      await expect.poll(() => lines.count()).toBe(1);
      expect(await inGroup(page, 'free').locator('[data-agent-row]').count()).toBe(0);
      expect(await inSection(page, 'you').locator('[data-agent-row]').count()).toBe(0);
      expect(await lines.textContent()).toContain(
        'ended at the wait bound with no slice offered — reaped on the next pass',
      );
    } finally {
      await page.close();
    }
  });
});
