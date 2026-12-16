import { describe, expect, it } from 'vitest';
import { PR_INDEX_VERSION, decodePrIndex, type PrIndex, type PrIndexRow } from '../src/entities/pr-index.ts';
import {
  MERGED_DELTA_OVERLAP_MS,
  VIEWS_PER_PASS,
  blockingBranches,
  indexMergedHeads,
  indexMergedPr,
  indexOpenHeads,
  indexPrNumbers,
  indexSettledMergedHeads,
  indexSettledMergedTips,
  indexSettlesBranch,
  knownPrFor,
  landedSource,
  mergedSetWindowFor,
  MERGED_SET_WHOLE_MAX_MS,
  mergedSliceWord,
  reusedBranchNames,
  reusedSliceBranches,
  viewLanded,
} from '../src/rules/known-pr.ts';
import type { PlanRecord } from '../src/ports/plan-store.ts';

const row = (number: number, head: string, state: string, draft = false): PrIndexRow => ({
  number,
  head,
  state,
  draft,
  checks: 'none',
  review: '',
  url: '',
});

const store = (over: Partial<PrIndex> = {}): PrIndex =>
  ({
    v: PR_INDEX_VERSION,
    connector: 'github',
    watermark: '2026-10-20T12:34:56Z',
    complete: true,
    at: '2026-10-20T12:35:00Z',
    wholeAt: '2026-10-20T11:00:00Z',
    rows: [],
    ...over,
  }) as PrIndex;

describe('knownPrFor', () => {
  it('knows nothing about a branch the index does not hold', () => {
    expect(knownPrFor([row(1, 'feature/other', 'MERGED')], 'feature/a')).toEqual({
      indexMerged: false,
      number: null,
    });
  });

  it('reads a merged row as merged, in either case', () => {
    expect(knownPrFor([row(4, 'feature/a', 'merged')], 'feature/a')).toEqual({
      indexMerged: true,
      number: 4,
    });
  });

  it('does not read a draft row as merged', () => {
    expect(knownPrFor([row(4, 'feature/a', 'MERGED', true)], 'feature/a').indexMerged).toBe(false);
  });

  it('names the newest number among several PRs for one head', () => {
    const rows = [row(7, 'feature/a', 'CLOSED'), row(12, 'feature/a', 'OPEN'), row(9, 'feature/a', 'CLOSED')];
    expect(knownPrFor(rows, 'feature/a')).toEqual({ indexMerged: false, number: 12 });
  });
});

describe('indexOpenHeads', () => {
  it('names every head with an open row, in either case, and no other', () => {
    const rows = [row(1, 'feature/a', 'OPEN'), row(2, 'feature/b', 'open'), row(3, 'feature/c', 'MERGED'), row(4, 'feature/d', 'CLOSED')];
    expect([...indexOpenHeads(rows)]).toEqual(['feature/a', 'feature/b']);
  });
});

describe('indexMergedHeads', () => {
  it('names every head with a merged row, in either case', () => {
    const rows = [row(661, 'bug/a', 'MERGED'), row(695, 'feature/b', 'merged')];
    expect([...indexMergedHeads(rows)]).toEqual(['bug/a', 'feature/b']);
  });

  it('names no head whose rows are open, closed or a merged draft', () => {
    const rows = [row(1, 'feature/a', 'OPEN'), row(2, 'feature/b', 'CLOSED'), row(3, 'feature/c', 'MERGED', true)];
    expect([...indexMergedHeads(rows)]).toEqual([]);
  });

  it('names a head once a merged row exists beside its other rows', () => {
    const rows = [row(7, 'feature/a', 'CLOSED'), row(9, 'feature/a', 'MERGED')];
    expect([...indexMergedHeads(rows)]).toEqual(['feature/a']);
  });
});

describe('mergedSetWindowFor', () => {
  const NOW = Date.parse('2026-12-05T12:00:00Z');
  const MINUTE = 60_000;

  it('answers full aged where no whole listing is recorded', () => {
    expect(mergedSetWindowFor(store(), null, NOW)).toEqual({ kind: 'full', aged: true });
  });

  it('answers full aged where the last whole listing is 61 minutes old', () => {
    expect(mergedSetWindowFor(store(), NOW - 61 * MINUTE, NOW)).toEqual({ kind: 'full', aged: true });
    expect(MERGED_SET_WHOLE_MAX_MS).toBe(3_600_000);
  });

  it('answers delta where the last whole listing is 59 minutes old', () => {
    expect(mergedSetWindowFor(store(), NOW - 59 * MINUTE, NOW)).toEqual({ kind: 'delta', since: '2026-10-20T12:33:56Z' });
  });

  it('answers delta with since = watermark - 60s for a current, complete, version-5 store', () => {
    expect(mergedSetWindowFor(store(), NOW - MINUTE, NOW)).toEqual({ kind: 'delta', since: '2026-10-20T12:33:56Z' });
    expect(MERGED_DELTA_OVERLAP_MS).toBe(60_000);
  });

  it('answers full for a null store', () => {
    expect(mergedSetWindowFor(null, null, NOW)).toEqual({ kind: 'full' });
  });

  it('answers full for a store marked incomplete', () => {
    expect(mergedSetWindowFor(store({ complete: false }), null, NOW)).toEqual({ kind: 'full' });
  });

  it('answers full for a null watermark', () => {
    expect(mergedSetWindowFor(store({ watermark: null }), null, NOW)).toEqual({ kind: 'full' });
  });

  it('answers full for an empty watermark', () => {
    expect(mergedSetWindowFor(store({ watermark: '' }), null, NOW)).toEqual({ kind: 'full' });
  });

  it('answers full for an unparseable watermark', () => {
    expect(mergedSetWindowFor(store({ watermark: 'not-a-stamp' }), null, NOW)).toEqual({ kind: 'full' });
  });

  it('treats an old-version store as nothing to start from, via the caller\'s own decode', () => {
    // Mirrors the actual v4 shape fleetd's live store held on this estate —
    // not a hand-rolled null. `decodePrIndex`'s `.strict()` literal on `v`
    // fails this file's parse before the rule ever sees it, so the caller
    // always hands the rule a null here, same as a missing file.
    const v4Text = JSON.stringify({ ...store(), v: 4 });
    expect(mergedSetWindowFor(decodePrIndex(v4Text), null, NOW)).toEqual({ kind: 'full' });
  });

  it('treats an unparseable store file as nothing to start from, via the caller\'s own decode', () => {
    expect(mergedSetWindowFor(decodePrIndex('{not json'), null, NOW)).toEqual({ kind: 'full' });
  });

  describe('the store answer', () => {
    const SECOND = 1_000;
    const BOUND = 60 * SECOND;
    /** A complete store with a watermark, written `ageMs` before NOW. */
    const aged = (ageMs: number, over: Partial<PrIndex> = {}): PrIndex =>
      store({ at: new Date(NOW - ageMs).toISOString(), ...over });
    const recentWhole = NOW - 10 * MINUTE;

    for (const connector of ['github', 'bitbucket']) {
      it(`answers store for a ${connector} store written 30 s before now`, () => {
        expect(mergedSetWindowFor(aged(30 * SECOND, { connector }), recentWhole, NOW, BOUND)).toEqual({ kind: 'store' });
      });
    }

    it('answers delta for a store written 61 s before now with a 60 s bound', () => {
      expect(mergedSetWindowFor(aged(61 * SECOND), recentWhole, NOW, BOUND)).toEqual({ kind: 'delta', since: '2026-10-20T12:33:56Z' });
    });

    it('answers delta for a store written exactly the bound before now: the bound is exclusive', () => {
      expect(mergedSetWindowFor(aged(BOUND), recentWhole, NOW, BOUND)).toEqual({ kind: 'delta', since: '2026-10-20T12:33:56Z' });
    });

    it('answers store for a store older than 60 s and younger than a stretched bound', () => {
      expect(mergedSetWindowFor(aged(150 * SECOND), recentWhole, NOW, 180 * SECOND)).toEqual({ kind: 'store' });
    });

    it('answers full aged for a store 30 s old where the last whole listing is 3600 s old', () => {
      expect(mergedSetWindowFor(aged(30 * SECOND), NOW - 3600 * SECOND, NOW, BOUND)).toEqual({ kind: 'full', aged: true });
    });

    it('answers full for a store 30 s old marked incomplete', () => {
      expect(mergedSetWindowFor(aged(30 * SECOND, { complete: false }), recentWhole, NOW, BOUND)).toEqual({ kind: 'full' });
    });

    it('answers full for a missing store under a bound', () => {
      expect(mergedSetWindowFor(null, recentWhole, NOW, BOUND)).toEqual({ kind: 'full' });
    });

    it('does not answer store for an unparseable at', () => {
      expect(mergedSetWindowFor(store({ at: 'not-a-stamp' }), recentWhole, NOW, BOUND)).toEqual({ kind: 'delta', since: '2026-10-20T12:33:56Z' });
    });

    it('does not answer store for an at later than now', () => {
      expect(mergedSetWindowFor(aged(-5 * SECOND), recentWhole, NOW, BOUND)).toEqual({ kind: 'delta', since: '2026-10-20T12:33:56Z' });
    });

    it('does not answer store with no bound given', () => {
      expect(mergedSetWindowFor(aged(SECOND), recentWhole, NOW)).toEqual({ kind: 'delta', since: '2026-10-20T12:33:56Z' });
    });
  });

  describe('a truncated store', () => {
    const SECOND = 1_000;
    const BOUND = 60 * SECOND;
    const recentWhole = NOW - 10 * MINUTE;
    /** `merged` MERGED rows plus one OPEN row, so the count is of MERGED rows only. */
    const rowsOf = (merged: number): PrIndexRow[] => [
      ...Array.from({ length: merged }, (_, i) => row(i + 1, `feature/m${i + 1}`, 'MERGED')),
      row(merged + 1, 'feature/open', 'OPEN'),
    ];
    const truncated = (merged: number, over: Partial<PrIndex> = {}): PrIndex =>
      store({ connector: 'bitbucket', complete: false, truncated: true, rows: rowsOf(merged), ...over });

    it('answers delta where it holds 50 MERGED rows and the plain listing asks 50', () => {
      expect(mergedSetWindowFor(truncated(50), recentWhole, NOW, 0, 50)).toEqual({ kind: 'delta', since: '2026-10-20T12:33:56Z' });
    });

    it('answers full where it holds 49 MERGED rows and the plain listing asks 50', () => {
      expect(mergedSetWindowFor(truncated(49), recentWhole, NOW, 0, 50)).toEqual({ kind: 'full' });
    });

    it('does not count a draft MERGED row', () => {
      const rows = [...rowsOf(49), row(99, 'feature/draft', 'MERGED', true)];
      expect(mergedSetWindowFor(truncated(0, { rows }), recentWhole, NOW, 0, 50)).toEqual({ kind: 'full' });
    });

    it('answers full for complete: false with no truncated field, whatever its MERGED rows', () => {
      const { truncated: _absent, ...partial } = truncated(60);
      expect(mergedSetWindowFor(partial as PrIndex, recentWhole, NOW, 0, 50)).toEqual({ kind: 'full' });
    });

    it('answers full where it carries no watermark', () => {
      expect(mergedSetWindowFor(truncated(60, { watermark: null }), recentWhole, NOW, 0, 50)).toEqual({ kind: 'full' });
    });

    it('answers full with no minimum given', () => {
      expect(mergedSetWindowFor(truncated(60), recentWhole, NOW)).toEqual({ kind: 'full' });
    });

    it('answers full aged where the last whole listing is an hour old, before the store answer', () => {
      const fresh = truncated(50, { at: new Date(NOW - 30 * SECOND).toISOString() });
      expect(mergedSetWindowFor(fresh, NOW - 61 * MINUTE, NOW, BOUND, 50)).toEqual({ kind: 'full', aged: true });
    });

    it('answers store where it is fresh and the last whole listing is recent', () => {
      const fresh = truncated(50, { at: new Date(NOW - 30 * SECOND).toISOString() });
      expect(mergedSetWindowFor(fresh, recentWhole, NOW, BOUND, 50)).toEqual({ kind: 'store' });
    });
  });
});

describe('landedSource', () => {
  it('reads a merged index row even where the listing answered whole', () => {
    // #1454: the whole listing is one page of 500 merged PRs, so a branch
    // merged further back is missing from it. The merged row is terminal.
    expect(landedSource(true, { indexMerged: true, number: 3 })).toBe('index');
  });

  it('reads the listing where it answered and the index holds no merged row', () => {
    expect(landedSource(true, { indexMerged: false, number: 3 })).toBe('listing');
    expect(landedSource(true, { indexMerged: false, number: null })).toBe('listing');
  });

  it('reads a merged index row before asking by number', () => {
    expect(landedSource(false, { indexMerged: true, number: 3 })).toBe('index');
  });

  it('asks by number where the listing failed and a number is known', () => {
    expect(landedSource(false, { indexMerged: false, number: 3 })).toBe('number');
  });

  it('has no source where the listing failed and no number is known', () => {
    expect(landedSource(false, { indexMerged: false, number: null })).toBe('none');
  });
});

describe('viewLanded', () => {
  it('says landed where the host reports the PR merged', () => {
    expect(viewLanded({ state: 'MERGED', mergedAt: null })).toBe('landed');
    expect(viewLanded({ state: 'CLOSED', mergedAt: '2026-10-01T12:00:00Z' })).toBe('landed');
  });

  it('says not-landed where the PR is open or closed unmerged', () => {
    expect(viewLanded({ state: 'OPEN', mergedAt: null })).toBe('not-landed');
    expect(viewLanded({ state: 'CLOSED', mergedAt: null })).toBe('not-landed');
  });

  it('says not-landed where the host holds no PR by that number', () => {
    expect(viewLanded(null)).toBe('not-landed');
  });

  it('says unknown, never landed, where the lookup did not answer', () => {
    expect(viewLanded('unanswered')).toBe('unknown');
  });
});

describe('blockingBranches', () => {
  const line = (branch: string, deferred = false) => ({ branch, deferred, waitsOn: [] });
  const none = () => false;
  const plan = (phase: string, slices: ReturnType<typeof line>[][]): PlanRecord =>
    ({
      phase,
      spikeApprovedRaw: '',
      slices: slices.map((branches) => ({ branches })),
    }) as unknown as PlanRecord;

  it('names the unsettled branches of the first slice that is not complete', () => {
    const slices = [[line('feature/a')], [line('feature/b'), line('feature/c')], [line('feature/d')]];
    expect(blockingBranches(plan('approved', slices), (b) => b === 'feature/a' || b === 'feature/c')).toEqual([
      'feature/b',
    ]);
  });

  it('skips deferred branches', () => {
    expect(blockingBranches(plan('approved', [[line('feature/a', true), line('feature/b')]]), none)).toEqual([
      'feature/b',
    ]);
  });

  it('names nothing for a plan whose slices are all complete', () => {
    expect(blockingBranches(plan('approved', [[line('feature/a')]]), () => true)).toEqual([]);
  });

  it('names nothing for an unapproved plan', () => {
    expect(blockingBranches(plan('draft', [[line('feature/a')], [line('feature/b')]]), none)).toEqual([]);
  });

  it('names nothing where the first incomplete slice names no branch', () => {
    expect(blockingBranches(plan('approved', [[], [line('feature/b')]]), none)).toEqual([]);
  });

  it('names nothing for a finished plan', () => {
    expect(blockingBranches(plan('delivered', [[line('feature/a')]]), none)).toEqual([]);
  });
});

describe('VIEWS_PER_PASS', () => {
  it('bounds a pass to five lookups by number', () => {
    expect(VIEWS_PER_PASS).toBe(5);
  });
});

describe('indexSettledMergedHeads', () => {
  it('names a merged, non-draft head with no open row', () => {
    const rows = [row(1, 'feature/a', 'MERGED'), row(2, 'feature/b', 'MERGED', true), row(3, 'feature/c', 'OPEN')];
    expect([...indexSettledMergedHeads(rows)]).toEqual(['feature/a']);
  });

  it('leaves out a merged head that also has an open row', () => {
    const rows = [row(1, 'feature/a', 'MERGED'), row(2, 'feature/a', 'OPEN')];
    expect([...indexSettledMergedHeads(rows)]).toEqual([]);
  });

  it('answers the empty set for no rows', () => {
    expect([...indexSettledMergedHeads([])]).toEqual([]);
  });
});


describe('indexSettledMergedTips and indexSettlesBranch', () => {
  const sha = 'abcdef1234567890abcdef1234567890abcdef12';
  const merged = (number: number, head: string, headSha?: string): PrIndexRow =>
    ({ ...row(number, head, 'MERGED'), ...(headSha === undefined ? {} : { headSha }) });

  it('maps a settled head to its merged rows\' head commits, and leaves out a head beside an OPEN row', () => {
    const tips = indexSettledMergedTips([merged(1, 'feature/a', sha), merged(2, 'feature/b'), merged(3, 'feature/c', sha), row(4, 'feature/c', 'OPEN')]);
    expect([...tips.entries()]).toEqual([['feature/a', [sha]], ['feature/b', []]]);
  });

  it('settles a refless branch on any settled row, and a branch with a ref only where a head commit is its tip', () => {
    expect(indexSettlesBranch(undefined, null)).toBe(false);
    expect(indexSettlesBranch([], null)).toBe(true);
    expect(indexSettlesBranch([], sha)).toBe(false);
    expect(indexSettlesBranch([sha], sha)).toBe(true);
    expect(indexSettlesBranch([sha.slice(0, 12)], sha)).toBe(true);
    expect(indexSettlesBranch([sha], sha.slice(0, 12).toUpperCase())).toBe(true);
    expect(indexSettlesBranch(['1234567890ab'], sha)).toBe(false);
    expect(indexSettlesBranch(['abc'], sha)).toBe(false);
  });
});

describe('indexMergedPr', () => {
  it('answers the highest merged, non-draft number of a settled branch', () => {
    const rows = [row(70, 'feature/a', 'MERGED'), row(77, 'feature/a', 'MERGED'), row(80, 'feature/a', 'MERGED', true)];
    expect(indexMergedPr(rows, 'feature/a')).toBe(77);
    expect(mergedSliceWord(77)).toBe('merged (PR #77)');
  });

  it('answers null for a branch with no row, an OPEN row only, or no rows at all', () => {
    expect(indexMergedPr([row(1, 'feature/b', 'MERGED')], 'feature/a')).toBeNull();
    expect(indexMergedPr([row(1, 'feature/a', 'OPEN')], 'feature/a')).toBeNull();
    expect(indexMergedPr([], 'feature/a')).toBeNull();
  });

  it('answers null for an OPEN row beside an older MERGED row on the same head', () => {
    expect(indexMergedPr([row(70, 'feature/a', 'MERGED'), row(90, 'feature/a', 'OPEN')], 'feature/a')).toBeNull();
  });

  it('answers null for a draft MERGED row', () => {
    expect(indexMergedPr([row(70, 'feature/a', 'MERGED', true)], 'feature/a')).toBeNull();
  });

  it('answers null for an empty branch name, matching no row whose head the host omitted', () => {
    expect(indexMergedPr([row(70, '', 'MERGED')], '')).toBeNull();
  });
});

describe('indexPrNumbers', () => {
  it('answers the highest OPEN number, draft included', () => {
    const rows = [row(12, 'feature/a', 'OPEN'), row(15, 'feature/a', 'OPEN', true), row(20, 'feature/b', 'OPEN')];
    expect(indexPrNumbers(rows, 'feature/a')).toEqual({ open: 15, merged: null });
  });

  it('answers the highest merged, non-draft number, beside an OPEN row too', () => {
    const rows = [
      row(5, 'feature/a', 'MERGED'),
      row(9, 'feature/a', 'merged'),
      row(30, 'feature/a', 'MERGED', true),
      row(40, 'feature/a', 'CLOSED'),
      row(11, 'feature/a', 'OPEN'),
    ];
    expect(indexPrNumbers(rows, 'feature/a')).toEqual({ open: 11, merged: 9 });
  });

  it('answers null for a missing branch, a CLOSED row only and no rows', () => {
    expect(indexPrNumbers([row(1, 'feature/b', 'OPEN')], 'feature/a')).toEqual({ open: null, merged: null });
    expect(indexPrNumbers([row(1, 'feature/a', 'CLOSED')], 'feature/a')).toEqual({ open: null, merged: null });
    expect(indexPrNumbers([], 'feature/a')).toEqual({ open: null, merged: null });
    expect(indexPrNumbers([row(1, '', 'OPEN')], '')).toEqual({ open: null, merged: null });
  });
});

describe('reusedSliceBranches — a branch name two plans\' slices share', () => {
  const plan = (file: string, phase: string, ...branches: string[]) => ({
    file,
    phase,
    slices: [{ branches: branches.map((branch) => ({ branch })) }],
  });

  const OLD = 'docs/plans/2026-01-01-old.md';
  const NEW = 'docs/plans/2026-12-01-new.md';

  it('answers the live plan\'s slice and not the finished plan\'s', () => {
    const plans = [plan(OLD, 'released', 'bug/x'), plan(NEW, 'approved', 'bug/x', 'bug/y')];
    expect(reusedSliceBranches(plans)).toEqual([{ plan: NEW, branch: 'bug/x', others: [OLD] }]);
    expect([...reusedBranchNames(plans)]).toEqual(['bug/x']);
  });

  it('answers a live plan once where two of its slices name a reused branch', () => {
    const live = { file: NEW, phase: 'approved', slices: [{ branches: [{ branch: 'bug/x' }] }, { branches: [{ branch: 'bug/x' }] }] };
    expect(reusedSliceBranches([plan(OLD, 'released', 'bug/x'), live])).toEqual([{ plan: NEW, branch: 'bug/x', others: [OLD] }]);
  });

  it('answers nothing where one plan names the branch, twice included', () => {
    expect(reusedSliceBranches([plan(NEW, 'approved', 'bug/x'), plan(OLD, 'draft', 'bug/y')])).toEqual([]);
    expect(reusedSliceBranches([{ file: NEW, phase: 'design', slices: [{ branches: [{ branch: 'bug/x' }] }, { branches: [{ branch: 'bug/x' }] }] }])).toEqual([]);
  });

  it('holds only the later of two live plans, so the earlier keeps its own merged PR', () => {
    const plans = [plan(NEW, 'approved', 'bug/x'), plan(OLD, 'approved', 'bug/x')];
    expect(reusedSliceBranches(plans)).toEqual([{ plan: NEW, branch: 'bug/x', others: [OLD] }]);
  });

  it('holds both plans where the dates do not order them', () => {
    const twin = 'docs/plans/2026-12-01-twin.md';
    expect(reusedSliceBranches([plan(NEW, 'approved', 'bug/x'), plan(twin, 'draft', 'bug/x')]).map((r) => r.plan)).toEqual([NEW, twin]);
    expect(reusedSliceBranches([plan('a.md', 'approved', 'bug/x'), plan(OLD, 'design', 'bug/x')]).map((r) => r.plan)).toEqual(['a.md', OLD]);
    expect(reusedSliceBranches([plan(NEW, 'approved', 'bug/x'), plan(OLD, 'released', 'bug/x'), plan('a.md', 'delivered', 'bug/x')])[0].others).toEqual(['a.md', OLD]);
  });

  it('counts no Superseded or Rejected plan as another plan naming the branch', () => {
    const plans = [plan(OLD, 'superseded', 'bug/x'), plan('docs/plans/2026-02-01-no.md', 'Rejected', 'bug/x'), plan(NEW, 'approved', 'bug/x')];
    expect(reusedSliceBranches(plans)).toEqual([]);
  });

  it('holds each Draft, Design or Approved side and no Delivered one, lists the others oldest first, and skips an empty name', () => {
    const plans = [
      plan('docs/plans/2026-12-03-a.md', 'Draft', 'bug/x', ''),
      plan('docs/plans/2026-12-02-b.md', 'design', 'bug/x', ''),
      plan('docs/plans/2026-12-04-c.md', 'delivered', 'bug/x'),
      plan(OLD, 'released', 'bug/x'),
    ];
    expect(reusedSliceBranches(plans)).toEqual([
      { plan: 'docs/plans/2026-12-03-a.md', branch: 'bug/x', others: [OLD, 'docs/plans/2026-12-02-b.md', 'docs/plans/2026-12-04-c.md'] },
      { plan: 'docs/plans/2026-12-02-b.md', branch: 'bug/x', others: [OLD, 'docs/plans/2026-12-03-a.md', 'docs/plans/2026-12-04-c.md'] },
    ]);
  });
});
