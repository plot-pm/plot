import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { answered, type DefaultBranchReading, type DefaultBranchStore } from '@plot-pm/domain';
import type { PrRecord } from '@plot-pm/domain/rules/pr-maps';
import { buildBoard } from '../../src/server/board.ts';
import { NO_DELIVERY_READINGS, registerDeliveryReadings } from '../../src/server/delivery-readings.ts';
import { type Card } from '../../src/contract/schema.ts';
import { rmTree } from '../helpers.ts';

/**
 * `buildBoard` WIRES THE DEFAULT-BRANCH READING AND A CARD PR'S `checksSha`
 * INTO ITS OUTPUT (#1476 M1).
 *
 * Both fields were plumbed and no test read them back, so deleting either line
 * in `board.ts` left every test green. These assertions are on the RETURNED
 * board, not on "does not throw".
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');

const READING: DefaultBranchReading = {
  v: 1,
  branch: 'main',
  headSha: 'c'.repeat(40),
  head: 'red',
  settled: { sha: 'abc1234567890', state: 'red' },
  failingRuns: [],
  headSince: '2026-10-10T14:00:00.000Z',
  askedAt: '2026-10-10T14:02:00.000Z',
  at: '2026-10-10T14:02:00.000Z',
};

const CHECKS_SHA = 'a048b6f1234567890abcdef1234567890abcdef1';
// Different from CHECKS_SHA, so each assertion pins its own field.
const HEAD_SHA = 'b159c7a2345678901bcdef02345678901bcdef02';

const made: string[] = [];
const savedEnv = {
  index: process.env.PLOT_PR_INDEX_HOME,
  budget: process.env.PLOT_BUDGET_HOME,
  root: process.env.PLOT_REPO_ROOT,
};
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  registerDeliveryReadings(null);
  restore('PLOT_PR_INDEX_HOME', savedEnv.index);
  restore('PLOT_BUDGET_HOME', savedEnv.budget);
  restore('PLOT_REPO_ROOT', savedEnv.root);
  for (const dir of made.splice(0)) rmTree(dir);
});

const tmp = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};

/** The open PR the board's PR map answers for #42, carrying `headSha` and `checksSha`. */
const PR_42: PrRecord = {
  number: 42, head: 'feature/one', state: 'OPEN', draft: false,
  checks: 'failing', mergeable: 'mergeable', review: '', url: 'https://example.invalid/42',
  updatedAt: '2026-10-10T12:00:00Z', failing_checks: ['CI'], headSha: HEAD_SHA, checksSha: CHECKS_SHA,
};

/** The real scripts, with a `plot-host.sh` that answers nothing and reaches no host. */
const scriptsWithSilentHost = (): string => {
  const dir = tmp('plot-board-wires-scripts-');
  for (const name of fs.readdirSync(REAL_SCRIPTS)) {
    if (name === 'plot-host.sh') continue;
    fs.symlinkSync(path.join(REAL_SCRIPTS, name), path.join(dir, name));
  }
  fs.writeFileSync(path.join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\nexit 0\n');
  fs.chmodSync(path.join(dir, 'plot-host.sh'), 0o755);
  return dir;
};

const repoWithPlan = (): string => {
  const repoRoot = tmp('plot-board-wires-repo-');
  fs.mkdirSync(path.join(repoRoot, 'docs/plans'), { recursive: true });
  fs.writeFileSync(
    path.join(repoRoot, 'docs/plans/2026-10-10-wired.md'),
    '# Wired\n\n## Status\n\n- **Phase:** Approved\n- **Type:** feature\n- **Review:** in-session\n\n'
    + '## Slices\n\n### One (Branch: feature/one, PR: #42)\n- do the thing\n',
    'utf8',
  );
  return repoRoot;
};

describe('buildBoard wires the fixture default-branch store and the PR record into its output', () => {
  it('returns the store\'s reading as `defaultBranch` and a card PR\'s `headSha` and `checksSha`', async () => {
    const home = tmp('plot-board-wires-home-');
    process.env.PLOT_PR_INDEX_HOME = home;
    process.env.PLOT_BUDGET_HOME = home;
    const repoRoot = repoWithPlan();
    process.env.PLOT_REPO_ROOT = repoRoot;
    // The board reads its PR map from the registered Delivery readings.
    registerDeliveryReadings({ ...NO_DELIVERY_READINGS, prsByNumber: () => new Map([[42, PR_42]]) });
    const board = await buildBoard({
      repoRoot,
      scriptsDir: scriptsWithSilentHost(),
      defaultBranchStore: {
        read: async () => answered(READING),
        write: async () => answered(undefined),
      } satisfies DefaultBranchStore,
    });

    expect(board.defaultBranch).toEqual(READING);
    const card = board.columns.flatMap((c) => c.cards).find((c: Card) => c.slug === 'wired');
    const pr = card?.prs.find((p) => p.number === 42);
    expect(pr?.headSha).toBe(HEAD_SHA);
    expect(pr?.checksSha).toBe(CHECKS_SHA);
  });

  it('returns no `defaultBranch` where the given store reads null (the null-store case)', async () => {
    const home = tmp('plot-board-wires-home-');
    process.env.PLOT_PR_INDEX_HOME = home;
    process.env.PLOT_BUDGET_HOME = home;
    const repoRoot = repoWithPlan();
    process.env.PLOT_REPO_ROOT = repoRoot;
    const board = await buildBoard({
      repoRoot,
      scriptsDir: scriptsWithSilentHost(),
      defaultBranchStore: {
        read: async () => answered(null),
        write: async () => answered(undefined),
      },
    });
    expect(board.defaultBranch).toBeUndefined();
  });
});
