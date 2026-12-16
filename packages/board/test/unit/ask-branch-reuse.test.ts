import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planRecord, planStoreFixture } from '@plot-pm/domain/adapters';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Host } from '@plot-pm/domain/ports/host';

import { branchReuseAnswerOf, branchReuseReportOf, planFilesIn, refRefusalLineOf } from '../../src/server/entry/main.ts';

/**
 * `plot-ask.mjs branch-reuse`: one line per slice that holds as
 * `branch-name-reused`, read from the plan store, the PR index and the host.
 */

const named = (file: string, phase: string, branches: readonly string[]) =>
  planRecord({
    file,
    phase,
    slices: [
      {
        name: 'one',
        branches: branches.map((branch) => ({ branch, deferred: false, deferredReason: '', claimed: '', waitsOn: [] })),
      },
    ],
  });

const OLD = 'docs/plans/2026-01-01-old.md';
const NEW = 'docs/plans/2026-12-01-new.md';

const merged = (number: number, head: string): PrIndexRow => ({
  number, head, state: 'MERGED', draft: false, checks: 'none', review: '', url: '',
});

const noHost: Host['prMerged'] = async () => {
  throw new Error('the host must not be asked');
};

describe('branchReuseAnswerOf', () => {
  it('names the live plan, the other plan and the merged PR from the index, with no host call', async () => {
    const plans = planStoreFixture({ plans: [named(OLD, 'released', ['bug/x']), named(NEW, 'approved', ['bug/x', 'bug/y'])] });

    const answer = await branchReuseAnswerOf(plans, async () => [merged(7, 'bug/x')], noHost);

    expect(answer).toEqual({ code: 0, lines: [`branch-name-reused\tbug/x\t${NEW}\t${OLD}\t#7`] });
  });

  it('asks the host where the index holds no row, and prints no line for a name that did not merge', async () => {
    const plans = planStoreFixture({ plans: [named(OLD, 'released', ['bug/x', 'bug/z']), named(NEW, 'approved', ['bug/x', 'bug/z'])] });
    const asked: string[] = [];

    const answer = await branchReuseAnswerOf(plans, async () => [], async (branch) => {
      asked.push(branch);
      return { ok: true, value: branch === 'bug/x' ? 'merged' : 'not-merged' };
    });

    expect(answer.lines).toEqual([`branch-name-reused\tbug/x\t${NEW}\t${OLD}\t-`]);
    expect(asked).toEqual(['bug/x', 'bug/z']);
  });

  it('prints unaskable where the host cannot answer', async () => {
    const plans = planStoreFixture({ plans: [named(OLD, 'released', ['bug/x']), named(NEW, 'draft', ['bug/x'])] });

    const answer = await branchReuseAnswerOf(plans, async () => [], async () => ({ ok: false, why: 'failed' }));

    expect(answer.lines).toEqual([`branch-name-reused\tbug/x\t${NEW}\t${OLD}\tunaskable`]);
  });

  it('prints nothing where one plan names each branch', async () => {
    const plans = planStoreFixture({ plans: [named(NEW, 'approved', ['bug/x'])] });

    expect(await branchReuseAnswerOf(plans, async () => [merged(7, 'bug/x')], noHost)).toEqual({ lines: [], code: 0 });
  });
});

describe('planFilesIn', () => {
  it('lists the markdown files of the configured directory in name order', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'plot-planfiles-'));
    try {
      mkdirSync(path.join(root, 'plans', 'active'), { recursive: true });
      for (const name of ['b.md', 'a.md', 'notes.txt']) writeFileSync(path.join(root, 'plans', name), '');
      expect(planFilesIn(root, 'plans')).toEqual({ ok: true, value: ['plans/a.md', 'plans/b.md'] });
      expect(planFilesIn(root, 'missing').ok).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('branchReuseReportOf', () => {
  it('names the plan to rename for each held slice', () => {
    const line = ['branch-name-reused', 'bug/x', NEW, OLD, '#7'].join('\t');
    expect(branchReuseReportOf({ lines: [line], code: 0 })).toEqual([
      `  bug/x — ${NEW} holds as branch-name-reused; ${OLD} also names it, merged PR #7`,
      `    fix: rename the branch in the slice of ${NEW}; ${OLD} keeps the name`,
    ]);
  });

  it('never names one plan to rename where the dates do not order the two plans', () => {
    const twin = 'docs/plans/2026-12-01-twin.md';
    const line = ['branch-name-reused', 'bug/x', NEW, twin, '#7'].join('\t');
    expect(branchReuseReportOf({ lines: [line], code: 0 })[1]).toBe(
      `    fix: rename the branch in the slice of whichever of ${NEW} and ${twin} did not merge PR #7`,
    );
  });

  it('says none for an empty answer and not evaluated for a failed one', () => {
    expect(branchReuseReportOf({ lines: [], code: 0 })[0]).toMatch(/^  \(none/);
    expect(branchReuseReportOf({ lines: ['unaskable plans-unread'], code: 2 })[0]).toMatch(/^  \(not evaluated/);
  });
});

describe('refRefusalLineOf', () => {
  const env = (extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
    PLOT_BRANCH: 'bug/x', PLOT_DEFAULT: 'main', PLOT_MERGE: 'found', PLOT_GIVEN_UP: '',
    PLOT_OPEN_PR: 'none', PLOT_CHECKED_OUT: '', ...extra,
  });

  it('deletes a merged branch no live slice reuses', () => {
    expect(refRefusalLineOf(env({ PLOT_REUSED: '' }))).toBe('delete\t');
  });

  it('keeps a branch the branch-reuse answer names, with the holding plan', () => {
    const reused = ['branch-name-reused', 'bug/x', NEW, OLD, '#7'].join('\t');
    expect(refRefusalLineOf(env({ PLOT_REUSED: reused }))).toBe(`branch-name-reused\t${NEW}`);
  });

  it('keeps every branch where the branch-reuse answer was not read', () => {
    expect(refRefusalLineOf(env({ PLOT_REUSED: 'unread' }))).toBe('reuse-unread\t');
    expect(refRefusalLineOf(env({}))).toBe('reuse-unread\t');
  });

  it('lets the reap rule refuse first', () => {
    expect(refRefusalLineOf(env({ PLOT_OPEN_PR: 'found', PLOT_REUSED: '' })).split('\t')[0]).not.toBe('delete');
  });
});
