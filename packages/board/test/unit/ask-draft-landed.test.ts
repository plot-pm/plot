import { describe, expect, it } from 'vitest';
import { planRecord, planStoreFixture } from '@plot-pm/domain/adapters';
import type { Refs } from '@plot-pm/domain/ports/refs';
import { failed } from '@plot-pm/domain';

import { draftLandedAnswerOf, draftLandedReportOf, mergedHeadsFrom } from '../../src/server/entry/draft-landed.ts';

/**
 * `plot-ask.mjs draft-landed --report <default>`: one finding per Draft plan
 * the default branch holds whose slice PR merged, read from the plan store,
 * the default branch's tree and the scan's merged-PR heads.
 */

const sliced = (file: string, phase: string, branches: readonly string[], deferred: readonly string[] = []) =>
  planRecord({
    file,
    phase,
    slices: [
      {
        name: 'one',
        branches: [...branches, ...deferred].map((branch) => ({
          branch, deferred: deferred.includes(branch), deferredReason: '', claimed: '', waitsOn: [],
        })),
      },
    ],
  });

const LANDED = 'docs/plans/2026-12-01-landed.md';
const IDEA = 'docs/plans/2026-12-02-idea-only.md';

const onMain = (held: readonly string[]): Refs['entriesAt'] => async (_ref, paths) => ({
  ok: true,
  value: Object.fromEntries(paths.map((p) => [p, held.includes(p) ? { mode: '100644', sha: 'abc' } : null])),
});

describe('mergedHeadsFrom', () => {
  it('reads the head of each "<number> <head>" line and skips blank lines', () => {
    expect([...mergedHeadsFrom('40 feature/a\n\n41 feature/b\n')]).toEqual(['feature/a', 'feature/b']);
  });
});

describe('draftLandedAnswerOf', () => {
  it('names a Draft plan on the default branch whose slice merged and asks the tree at origin/<default>', async () => {
    const plans = planStoreFixture({ plans: [sliced(LANDED, 'draft', ['feature/a', 'feature/b'])] });
    const asked: string[] = [];
    const entriesAt: Refs['entriesAt'] = async (ref, paths) => { asked.push(ref); return onMain([LANDED])(ref, paths); };

    const answers = await draftLandedAnswerOf(plans, entriesAt, 'main', new Set(['feature/a']), false);

    expect(asked).toEqual(['origin/main']);
    expect(answers).toEqual([{
      kind: 'draft-landed', file: LANDED, slug: 'landed', merged: ['feature/a'], pending: ['feature/b'], fix: '/plot-approve landed',
    }]);
  });

  it('leaves out a deferred slice branch', async () => {
    const plans = planStoreFixture({ plans: [sliced(LANDED, 'draft', ['feature/a'], ['feature/gone'])] });
    const answers = await draftLandedAnswerOf(plans, onMain([LANDED]), 'main', new Set(['feature/a']), false);
    expect(answers).toMatchObject([{ merged: ['feature/a'], pending: [], fix: '/plot-approve landed, then /plot-deliver landed' }]);
  });

  it('answers nothing for a Draft plan the default branch does not hold, an unmerged Draft and an Approved plan', async () => {
    const plans = planStoreFixture({ plans: [
      sliced(IDEA, 'draft', ['feature/i']),
      sliced('docs/plans/2026-12-03-open.md', 'draft', ['feature/o']),
      sliced('docs/plans/2026-12-04-approved.md', 'approved', ['feature/p']),
    ] });
    const all = [IDEA, 'docs/plans/2026-12-03-open.md', 'docs/plans/2026-12-04-approved.md'];
    const answers = await draftLandedAnswerOf(plans, onMain(all.slice(1)), 'main', new Set(['feature/i', 'feature/p']), false);
    expect(answers).toEqual([]);
  });

  it('reads a head absent from a truncated list as unknown, not as not merged', async () => {
    const plans = planStoreFixture({ plans: [sliced(LANDED, 'draft', ['feature/a'])] });
    const answers = await draftLandedAnswerOf(plans, onMain([LANDED]), 'main', new Set(), true);
    expect(answers).toEqual([{ kind: 'unknown', file: LANDED, reason: 'merge-unread' }]);
  });

  it('answers unknown for every Draft plan where the default branch tree cannot be read', async () => {
    const plans = planStoreFixture({ plans: [sliced(LANDED, 'draft', ['feature/a']), sliced(IDEA, 'approved', ['feature/i'])] });
    const answers = await draftLandedAnswerOf(plans, async () => failed(), 'main', new Set(['feature/a']), false);
    expect(answers).toEqual([{ kind: 'unknown', file: LANDED, reason: 'default-branch-unread' }]);
  });

  it('answers null where the plans cannot be read', async () => {
    const plans = { listPlans: async () => failed<readonly string[]>(), readPlans: async () => failed<never>() };
    expect(await draftLandedAnswerOf(plans, onMain([]), 'main', new Set(), false)).toBeNull();
  });
});

describe('draftLandedReportOf', () => {
  it('prints the finding and its fix line', () => {
    const lines = draftLandedReportOf('main', [{
      kind: 'draft-landed', file: LANDED, slug: 'landed', merged: ['feature/a'], pending: ['feature/b'], fix: '/plot-approve landed',
    }]);
    expect(lines).toEqual([
      `  ${LANDED} — Draft on main, slice PR merged: feature/a; not merged: feature/b`,
      '    fix: /plot-approve landed',
    ]);
  });

  it('prints one none line where nothing is found, and a not-evaluated line for an unread plan', () => {
    expect(draftLandedReportOf('main', [])).toEqual(['  (none — no Draft plan on main has a merged slice)']);
    expect(draftLandedReportOf('main', [{ kind: 'unknown', file: LANDED, reason: 'merge-unread' }]))
      .toEqual([`  (not evaluated — ${LANDED}: merge-unread)`]);
    expect(draftLandedReportOf('main', null)).toEqual(['  (not evaluated — plans-unread)']);
  });
});
