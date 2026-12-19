import { describe, expect, it } from 'vitest';

import { answered, failed } from '../src/port-result.ts';
import { PlanSchema } from '../src/entities/fleet.ts';
import type { PlanRecord } from '../src/ports/plan-store.ts';
import type { BranchReadings, PrReading, WaitsReading } from '../src/rules/branch-state.ts';
import {
  assemblePlanWalk,
  assembledPulse,
  offerAnswer,
  sliceNamesOf,
  sliceNamesText,
  whyNothingText,
} from '../src/workflows/plan-walk-assembly.ts';
import type { BranchStageReadings } from '../src/workflows/plan-walk-branches.ts';
import type { DeskReading, DeskStageReadings } from '../src/workflows/plan-walk-desks.ts';
import type { Estate } from '../src/workflows/plan-walk-estate.ts';

type Line = { branch: string; waitsOn?: string[]; deferred?: boolean; spike?: boolean };

const planOf = (file: string, phase: string, slices: Line[][], type = 'feature'): PlanRecord =>
  ({
    file,
    phase,
    type,
    slices: slices.map((lines, i) => ({
      name: `slice-${i + 1}`,
      branches: lines.map((l) => ({
        branch: l.branch,
        deferred: l.deferred ?? false,
        deferredReason: '',
        claimed: '',
        waitsOn: l.waitsOn ?? [],
        ...(l.spike === undefined ? {} : { spike: l.spike }),
      })),
    })),
  }) as unknown as PlanRecord;

const estateOf = (...plans: PlanRecord[]): Estate =>
  ({ mainSha: 'm1', plans: plans.map((record) => ({ blob: 'b', record })), indexes: [], dangling: [] }) as unknown as Estate;

const open = (over: Partial<BranchReadings> = {}): BranchReadings => ({
  deferredByPlan: false,
  refTip: 't1',
  mainTip: 'm1',
  mergeSubjectFound: false,
  hostReach: 'ok',
  pr: 'none',
  prListComplete: true,
  commitsAhead: 0,
  realCommitsAhead: 0,
  waits: [],
  ...over,
});

const wait = (branch: string, pr: PrReading, namedSlice = true): WaitsReading => ({ branch, pr, namedSlice });

const merged = (): BranchReadings => open({ refTip: null, pr: 'MERGED' });

const branchesOf = (...rows: Array<[string, string, BranchReadings]>): BranchStageReadings =>
  ({
    mainSha: 'm1',
    backend: 'github',
    origin: '',
    merges: [],
    added: new Map(),
    branches: rows.map(([plan, branch, readings]) => ({ plan, branch, readings, landed: [], changedPaths: [] })),
  }) as unknown as BranchStageReadings;

const noDesks: DeskStageReadings = { mainSha: 'm1', desks: [] };

const walk = (estate: Estate, branches: BranchStageReadings, input = { slug: '', offer: true }) =>
  assemblePlanWalk({ estate: answered(estate), branches: answered(branches), desks: answered(noDesks) }, input);

describe('assemblePlanWalk', () => {
  it('offers the open branch of an approved plan and nothing behind an unfinished slice', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }], [{ branch: 'feature/b' }]]));
    const result = walk(estate, branchesOf(['p.md', 'feature/a', open()], ['p.md', 'feature/b', open()]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.claimable).toEqual(['feature/a']);
    expect(result.value.plans[0]!.slices.map((s) => s.verdict)).toEqual(['eligible', 'blocked']);
    expect(offerAnswer(result.value, false)).toEqual({ out: 'feature/a\n', err: '', exit: 0 });
  });

  it('opens the second slice once the first has merged', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }], [{ branch: 'feature/b' }]]));
    const result = walk(estate, branchesOf(['p.md', 'feature/a', merged()], ['p.md', 'feature/b', open()]));
    if (!result.ok) throw new Error('failed');
    expect(result.value.claimable).toEqual(['feature/b']);
  });

  it('holds a branch on a prerequisite in another plan, and releases it when that merges', () => {
    const estate = estateOf(
      planOf('a.md', 'approved', [[{ branch: 'feature/a' }]]),
      planOf('b.md', 'approved', [[{ branch: 'feature/b', waitsOn: ['feature/a'] }]]),
    );
    const held = walk(
      estate,
      branchesOf(['a.md', 'feature/a', open({ pr: 'OPEN', commitsAhead: 1, realCommitsAhead: 1 })], [
        'b.md', 'feature/b', open({ waits: [wait('feature/a', 'OPEN')] }),
      ]),
    );
    if (!held.ok) throw new Error('failed');
    expect(held.value.plans[1]!.slices[0]!.branches[0]!.state).toBe('waiting');
    expect(held.value.claimable).toEqual([]);
    expect(offerAnswer(held.value, true).err).toContain('nothing claimable');

    const freed = walk(
      estate,
      branchesOf(['a.md', 'feature/a', merged()], ['b.md', 'feature/b', open({ waits: [wait('feature/a', 'MERGED')] })]),
    );
    if (!freed.ok) throw new Error('failed');
    expect(freed.value.claimable).toEqual(['feature/b']);
  });

  it('reads a prerequisite in the same plan from that branch landing', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }, { branch: 'feature/b', waitsOn: ['feature/a'] }]]));
    const result = walk(
      estate,
      branchesOf(['p.md', 'feature/a', merged()], ['p.md', 'feature/b', open({ waits: [wait('feature/a', 'none')] })]),
    );
    if (!result.ok) throw new Error('failed');
    expect(result.value.plans[0]!.slices[0]!.branches[1]!.state).toBe('open');
  });

  it('fails the walk when the desk stage failed', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }]]));
    const result = assemblePlanWalk(
      { estate: answered(estate), branches: answered(branchesOf(['p.md', 'feature/a', open()])), desks: failed<DeskStageReadings>() },
      { slug: '', offer: true },
    );
    expect(result.ok).toBe(false);
  });

  it('fails the walk when the branch or estate stage failed', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }]]));
    const branches = branchesOf(['p.md', 'feature/a', open()]);
    expect(assemblePlanWalk({ estate: answered(estate), branches: failed(), desks: answered(noDesks) }, { slug: '', offer: true }).ok).toBe(false);
    expect(assemblePlanWalk({ estate: failed(), branches: answered(branches), desks: answered(noDesks) }, { slug: '', offer: true }).ok).toBe(false);
  });

  it('leaves terminal plans out of an offer and names a delivered plan when its slug asks', () => {
    const estate = estateOf(planOf('2026-01-01-done.md', 'delivered', [[{ branch: 'feature/d' }]]));
    const branches = branchesOf(['2026-01-01-done.md', 'feature/d', merged()]);
    const offer = walk(estate, branches);
    if (!offer.ok) throw new Error('failed');
    expect(offer.value.plans).toEqual([]);
    const named = walk(estate, branches, { slug: 'done', offer: true });
    if (!named.ok) throw new Error('failed');
    expect(named.value.plans.map((p) => p.file)).toEqual(['2026-01-01-done.md']);
  });

  it('names no work when every branch merged', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }]]));
    const result = walk(estate, branchesOf(['p.md', 'feature/a', merged()]));
    if (!result.ok) throw new Error('failed');
    expect(whyNothingText(result.value)).toBe('none\n');
    expect(offerAnswer(result.value, true)).toEqual({
      out: '',
      err: 'nothing claimable: no eligible wave holds a startable branch.\n',
      exit: 1,
    });
  });

  it('counts a foreign branch its host could not answer as taken, so a blocked slice of it waits for nothing (#3762)', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }], [{ branch: 'feature/skill' }]]));
    const claimed = open({ commitsAhead: 1, realCommitsAhead: 0 });
    const foreign = walk(estate, branchesOf(
      ['p.md', 'feature/a', claimed],
      ['p.md', 'feature/skill', open({ foreignRepo: 'other/repo', foreignPr: 'unreadable' })],
    ));
    const local = walk(estate, branchesOf(['p.md', 'feature/a', claimed], ['p.md', 'feature/skill', open()]));
    if (!foreign.ok || !local.ok) throw new Error('failed');
    expect(foreign.value.plans[0]!.slices.map((s) => s.verdict)).toEqual(['eligible', 'blocked']);
    expect(foreign.value.plans[0]!.slices[1]!.branches[0]!.state).toBe('unknown');
    expect(whyNothingText(foreign.value)).toBe('none\n');
    expect(whyNothingText(local.value)).toBe('not-yet\tfeature/a\n');
  });
});

describe('sliceNamesOf', () => {
  it('lists non-deferred branches of live plans once each', () => {
    const estate = estateOf(
      planOf('a.md', 'approved', [[{ branch: 'x' }, { branch: 'y', deferred: true }], [{ branch: 'x' }]]),
      planOf('b.md', 'delivered', [[{ branch: 'z' }]]),
    );
    expect(sliceNamesOf(estate)).toEqual(['x']);
    expect(sliceNamesText(['x', 'w'])).toBe('x\nw\n');
    expect(sliceNamesText([])).toBe('');
  });

  it('reads a file with no parsed phase as a note, not a plan', () => {
    const estate = estateOf(planOf('note.md', '', [[{ branch: 'n' }]]), planOf('a.md', 'approved', [[{ branch: 'x' }]]));
    expect(sliceNamesOf(estate)).toEqual(['x']);
    const out = assemblePlanWalk(
      { estate: answered(estate), branches: answered(branchesOf(['a.md', 'x', open()])), desks: answered({ mainSha: 'm1', desks: [] }) } as never,
      { slug: '', offer: false },
    );
    expect(out.ok && out.value.plans.map((p) => p.file)).toEqual(['a.md']);
  });
});

const deskOn = (branch: string, over: Partial<DeskReading> = {}): DeskReading =>
  ({
    branch,
    worktree: `/w/${branch}`,
    desk: {},
    locked: true,
    unpushed: ['c1', 'c2'],
    quietSeconds: 30,
    dirty: [],
    ...over,
  }) as unknown as DeskReading;

const assembled = (estate: Estate, branches: BranchStageReadings, desks: DeskStageReadings = noDesks) => {
  const result = assemblePlanWalk(
    { estate: answered(estate), branches: answered(branches), desks: answered(desks) },
    { slug: '', offer: false },
  );
  if (!result.ok) throw new Error('failed');
  return result.value;
};

const header = {
  main: 'main', readRef: 'abc', localHead: 'def', fetchFailed: false, fetchError: '',
  planDir: 'docs/plans/', host: 'github', mergeDetect: 'host', nowSeconds: 1000,
};

describe('assemblePlanWalk coverage of plan shapes', () => {
  it('counts each branch state in the summary and does not read a spike plan as a tracer', () => {
    const plan = { ...planOf('p.md', 'approved', [[
      { branch: 'feature/claimed', spike: true }, { branch: 'feature/def', deferred: true },
      { branch: 'feature/blocked', waitsOn: ['feature/x'] }, { branch: 'feature/waiting', waitsOn: ['feature/y'] },
    ]]), spikeApprovedRaw: 'jwloka' } as PlanRecord;
    const value = assembled(
      estateOf(plan),
      branchesOf(
        ['p.md', 'feature/claimed', open({ commitsAhead: 1, realCommitsAhead: 0 })],
        ['p.md', 'feature/def', open({ deferredByPlan: true })],
        ['p.md', 'feature/blocked', open({ waits: [wait('feature/x', 'none', false)] })],
        ['p.md', 'feature/waiting', open({ waits: [wait('feature/y', 'OPEN')] })],
      ),
    );
    expect(value.plans[0]!.tracer).toBe(false);
    expect(value.summary).toMatchObject({ claimed: 1, deferred: 1, prereqMissing: 1, waiting: 1, branches: 4 });
  });

  it('reads the plan\'s Tracer line, not a spike marker, as the tracer flag', () => {
    const spikePlan = planOf('m.md', 'approved', [[{ branch: 'feature/m', spike: true }]]);
    const tracerPlan = { ...planOf('t.md', 'approved', [[{ branch: 'feature/t' }]]), tracer: true } as PlanRecord;
    const value = assembled(
      estateOf(spikePlan, tracerPlan),
      branchesOf(['m.md', 'feature/m', open()], ['t.md', 'feature/t', open()]),
    );
    expect(value.plans.map((p) => [p.file, p.tracer])).toEqual([['m.md', false], ['t.md', true]]);
  });

  it('lists no plan a slug does not name, and none that left or were delivered as docs', () => {
    const estate = estateOf(
      planOf('a.md', 'released', [[{ branch: 'a' }]]),
      planOf('b.md', 'delivered', [[{ branch: 'b' }]], 'docs'),
      planOf('c.md', 'delivered', [[{ branch: 'c' }]], 'infra'),
    );
    const branches = branchesOf(['a.md', 'a', merged()], ['b.md', 'b', merged()], ['c.md', 'c', merged()]);
    expect(assembled(estate, branches).plans).toEqual([]);
    const out = assemblePlanWalk(
      { estate: answered(estate), branches: answered(branches), desks: answered(noDesks) },
      { slug: 'nothing', offer: false },
    );
    expect(out.ok && out.value.plans).toEqual([]);
  });

  it('fails the walk when a plan branch has no reading', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }]]));
    const out = assemblePlanWalk(
      { estate: answered(estate), branches: answered(branchesOf()), desks: answered(noDesks) },
      { slug: '', offer: false },
    );
    expect(out.ok).toBe(false);
  });
});

describe('offerAnswer', () => {
  const base = (over: object) => ({ claimable: [], takenInEligible: 0, ...over }) as never;

  it('is silent on an empty --next and names the taken branches on an empty --list-eligible', () => {
    expect(offerAnswer(base({}), false)).toEqual({ out: '', err: '', exit: 1 });
    expect(offerAnswer(base({ takenInEligible: 2 }), true).err).toBe('nothing claimable: 2 branch(es) in eligible waves are taken.\n');
  });

  it('prints the first claimable branch for --next and all of them for --list-eligible', () => {
    expect(offerAnswer(base({ claimable: ['a', 'b'] }), false).out).toBe('a\n');
    expect(offerAnswer(base({ claimable: ['a', 'b'] }), true).out).toBe('a\nb\n');
  });

  it('counts a started branch of an eligible slice as taken', () => {
    const value = assembled(
      estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }]])),
      branchesOf(['p.md', 'feature/a', open({ pr: 'OPEN', commitsAhead: 1, realCommitsAhead: 1 })]),
    );
    expect(value.takenInEligible).toBe(1);
    expect(offerAnswer(value, true).err).toContain('1 branch(es)');
  });
});

describe('the pulse plan names why its spike record licenses no branch', () => {
  const spikePlan = (spikeApprovedRaw: string, phase = 'design'): PlanRecord =>
    ({ ...planOf('docs/plans/p.md', phase, [[{ branch: 'feature/s', spike: true }], [{ branch: 'feature/b' }]]), spikeApprovedRaw }) as PlanRecord;
  const pulsePlan = (record: PlanRecord) => {
    const value = assembled(estateOf(record), branchesOf(['docs/plans/p.md', 'feature/s', open()], ['docs/plans/p.md', 'feature/b', open()]));
    const row = (assembledPulse(value, header) as any).plans[0];
    return { assembled: value.plans[0]!.spikeUnlicensed, parsed: PlanSchema.parse(row).spikeUnlicensed };
  };

  it('carries spike-marker-moved for a record that names the unmarked branch', () => {
    expect(pulsePlan(spikePlan('2026-11-03, jwloka, in-session, feature/b'))).toEqual({
      assembled: 'spike-marker-moved', parsed: 'spike-marker-moved',
    });
  });

  it('carries null for a record that licenses the spike', () => {
    expect(pulsePlan(spikePlan('2026-11-03, jwloka, in-session, feature/s'))).toEqual({ assembled: null, parsed: null });
  });

  it('carries null for a plan that is not in Design', () => {
    expect(pulsePlan(spikePlan('', 'approved'))).toEqual({ assembled: null, parsed: null });
  });
});

describe('assembledPulse', () => {
  it('prints a branch with a desk and a held worktree', () => {
    const estate = estateOf({ ...planOf('docs/plans/p.md', 'approved', [[{ branch: 'feature/a' }]]), tracer: true } as PlanRecord);
    const doc = assembledPulse(
      assembled(estate, branchesOf(['docs/plans/p.md', 'feature/a', open()]), { mainSha: 'm1', desks: [deskOn('feature/a')] }),
      header,
    ) as any;
    expect(doc.plans[0]).toMatchObject({ file: 'p.md', tracer: true });
    expect(doc.plans[0].slices[0].branches[0]).toMatchObject({
      held: true, local_locked: true, local_worktree: '/w/feature/a', local_ahead: 2,
      changed_ago_seconds: 30, changed_at: 970,
    });
    expect(doc.read_ref).toBe('abc');
  });

  it('prints a branch with no desk as not held, and reads unknown unpushed and no quiet time as zero and null', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }, { branch: 'feature/b' }]]));
    const branches = branchesOf(['p.md', 'feature/a', open()], ['p.md', 'feature/b', open()]);
    const idle = deskOn('feature/b', {
      unpushed: 'unknown', quietSeconds: null,
    });
    const doc = assembledPulse(assembled(estate, branches, { mainSha: 'm1', desks: [idle] }), header) as any;
    const [none, desk] = doc.plans[0].slices[0].branches;
    expect(doc.plans[0].file).toBe('p.md');
    expect(doc.plans[0].tracer).toBe(false);
    expect(none).toMatchObject({ held: false, local_worktree: '', local_ahead: 0, changed_at: null });
    expect(desk).toMatchObject({ held: true, local_ahead: 0, changed_at: null });
  });

  it('marks a branch merged on its subject alone, and not one the host confirmed', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/s' }, { branch: 'feature/h' }]]));
    const branches = branchesOf(
      ['p.md', 'feature/s', open({ refTip: null, mergeSubjectFound: true })],
      ['p.md', 'feature/h', open({ refTip: null, mergeSubjectFound: true, pr: 'MERGED' })],
    );
    const doc = assembledPulse(assembled(estate, branches), header) as any;
    const [bySubject, byHost] = doc.plans[0].slices[0].branches;
    expect(bySubject.evidence).toBe('subject');
    expect(byHost.evidence).toBeUndefined();
  });

  it('keeps the subject evidence of a plan that is no delivery candidate, whatever the host says', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/h' }], [{ branch: 'feature/next' }]]));
    const branches = branchesOf(
      ['p.md', 'feature/h', open({ refTip: null, mergeSubjectFound: true, pr: 'MERGED' })],
      ['p.md', 'feature/next', open()],
    );
    const doc = assembledPulse(assembled(estate, branches), header) as any;
    expect(doc.plans[0].slices[0].branches[0].evidence).toBe('subject');
  });

  it('names a subject refused for age, counts it, and reads a branch with no desk ahead from refs', () => {
    const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/old' }, { branch: 'feature/local' }]]));
    const stage = branchesOf(['p.md', 'feature/old', open({ refTip: null })], ['p.md', 'feature/local', open()]);
    const branches = {
      ...stage,
      branches: [{ ...stage.branches[0]!, subjectPredatesPlan: true }, { ...stage.branches[1]!, localAhead: 3 }],
    } as BranchStageReadings;
    const assembly = assembled(estate, branches);
    expect(assembly.summary.subjectPredatesPlan).toBe(1);
    const [old, local] = (assembledPulse(assembly, header) as any).plans[0].slices[0].branches;
    expect(old.subjectIgnored).toBe('predates-plan');
    expect(local.subjectIgnored).toBeUndefined();
    expect(local.local_ahead).toBe(3);
  });
});

describe('assembledPulse — dirty worktrees, conflicts and changed paths', () => {
  const estate = estateOf(planOf('p.md', 'approved', [[{ branch: 'feature/a' }, { branch: 'feature/b' }, { branch: 'feature/c' }]]));
  const withPaths = (stage: BranchStageReadings, paths: Record<string, string[]>): BranchStageReadings =>
    ({ ...stage, branches: stage.branches.map((b) => ({ ...b, changedPaths: paths[b.branch] ?? [] })) }) as BranchStageReadings;
  const branches = withPaths(
    branchesOf(
      ['p.md', 'feature/a', open({ commitsAhead: 2, realCommitsAhead: 2 })],
      ['p.md', 'feature/b', open({ commitsAhead: 1, realCommitsAhead: 1 })],
      ['p.md', 'feature/c', open()],
    ),
    { 'feature/a': ['src/a.ts', 'docs/x.md'], 'feature/b': ['src/b.ts'] },
  );

  it('carries the conflicts and changed paths of a branch whose conflicts were read, and nothing for one that was not', () => {
    const doc = assembledPulse(assembled(estate, branches), header, new Map([['feature/a', ['src/a.ts']], ['feature/b', []]])) as any;
    const [a, b, c] = doc.plans[0].slices[0].branches;
    expect(a).toMatchObject({ conflicts_known: true, conflicts: ['src/a.ts'], changed_paths: ['src/a.ts', 'docs/x.md'] });
    expect(b).toMatchObject({ conflicts_known: true, conflicts: [], changed_paths: ['src/b.ts'] });
    expect(c).toMatchObject({ conflicts_known: false, conflicts: [], changed_paths: [] });
  });

  it('reads a desk with dirty paths as local_dirty, and an unread one as clean', () => {
    const doc = assembledPulse(
      assembled(estate, branches, {
        mainSha: 'm1',
        desks: [
          deskOn('feature/a', { dirty: ['src/a.ts'] }),
          deskOn('feature/b', { dirty: ['src/b.ts'] }),
          deskOn('feature/c', { dirty: 'unknown' }),
        ],
      }),
      header,
    ) as any;
    const [a, b, c] = doc.plans[0].slices[0].branches;
    expect(a).toMatchObject({ local_dirty: true });
    expect(b).toMatchObject({ local_dirty: true });
    expect(c).toMatchObject({ local_dirty: false });
  });
});
