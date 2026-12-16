import { describe, expect, it } from 'vitest';
import { planRecord, planStoreFixture } from '@plot-pm/domain/adapters';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Host } from '@plot-pm/domain/ports/host';

import { branchReuseAnswerOf } from '../../src/server/entry/main.ts';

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
