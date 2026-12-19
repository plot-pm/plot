import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planRecord, planStoreFixture } from '@plot-pm/domain/adapters';
import type { Host } from '@plot-pm/domain/ports/host';

import { branchReuseAnswerOf, branchReuseReportOf, planFilesIn } from '../../src/server/entry/main.ts';

/**
 * `plot-ask.mjs branch-reuse`: one line per slice that holds as
 * `branch-name-reused`, read from the plan store and the host.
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

const noHost: Host['prMerged'] = async () => {
  throw new Error('the host must not be asked');
};

describe('branchReuseAnswerOf', () => {
  it('names the live plan and the other plan where the host answers merged, with no PR number', async () => {
    const plans = planStoreFixture({ plans: [named(OLD, 'released', ['bug/x']), named(NEW, 'approved', ['bug/x', 'bug/y'])] });

    const answer = await branchReuseAnswerOf(plans, async () => ({ ok: true, value: 'merged' }));

    expect(answer).toEqual({ code: 0, lines: [`branch-name-reused\tbug/x\t${NEW}\t${OLD}\t-`] });
  });

  it('prints no line for a name that did not merge', async () => {
    const plans = planStoreFixture({ plans: [named(OLD, 'released', ['bug/x', 'bug/z']), named(NEW, 'approved', ['bug/x', 'bug/z'])] });
    const asked: string[] = [];

    const answer = await branchReuseAnswerOf(plans, async (branch) => {
      asked.push(branch);
      return { ok: true, value: branch === 'bug/x' ? 'merged' : 'not-merged' };
    });

    expect(answer.lines).toEqual([`branch-name-reused\tbug/x\t${NEW}\t${OLD}\t-`]);
    expect(asked).toEqual(['bug/x', 'bug/z']);
  });

  it('prints unaskable where the host cannot answer', async () => {
    const plans = planStoreFixture({ plans: [named(OLD, 'released', ['bug/x']), named(NEW, 'draft', ['bug/x'])] });

    const answer = await branchReuseAnswerOf(plans, async () => ({ ok: false, why: 'failed' }));

    expect(answer.lines).toEqual([`branch-name-reused\tbug/x\t${NEW}\t${OLD}\tunaskable`]);
  });

  it('prints nothing where one plan names each branch', async () => {
    const plans = planStoreFixture({ plans: [named(NEW, 'approved', ['bug/x'])] });

    expect(await branchReuseAnswerOf(plans, noHost)).toEqual({ lines: [], code: 0 });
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
