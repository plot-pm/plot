import { describe, it, expect } from 'vitest';
import type { PlanRecord } from '../src/ports/plan-store.ts';
import type { Refs } from '../src/ports/refs.ts';
import { failed } from '../src/port-result.ts';
import { refsFixture } from '../src/adapters/refs/refs-fixture.ts';
import { planRecord } from '../src/adapters/plan-store/plan-store-fixture.ts';
import {
  baseHoldReading,
  chooseSprintPlans,
  planBaseOf,
  recordedBaseOf,
  sliceBaseOf,
  sliceBaseRef,
  sprintPlanReads,
  wrongCut,
  type RecordedBase,
} from '../src/rules/slice-base.ts';
import { readSliceBase } from '../src/workflows/slice-base-reader.ts';

const record = (file: string, sprint: string, error?: string): PlanRecord =>
  ({ file, sprint, ...(error === undefined ? {} : { error }) }) as unknown as PlanRecord;

describe('sprintPlanReads', () => {
  it('reads nothing from a sprint branch for a plan the default branch holds', () => {
    const reads = sprintPlanReads(['docs/plans/a.md'], [{ branch: 'sprint/s', files: ['docs/plans/a.md'], inDefault: false }]);
    expect(reads).toEqual([]);
  });

  it('reads a plan only a sprint branch holds, from that branch', () => {
    const reads = sprintPlanReads(
      ['docs/plans/a.md'],
      [{ branch: 'sprint/s', files: ['docs/plans/a.md', 'docs/plans/b.md'], inDefault: false }],
    );
    expect(reads).toEqual([{ branch: 'sprint/s', files: ['docs/plans/b.md'] }]);
  });

  it('skips a sprint branch the default branch already contains', () => {
    const reads = sprintPlanReads([], [{ branch: 'sprint/merged', files: ['docs/plans/old-name.md'], inDefault: true }]);
    expect(reads).toEqual([]);
  });

  it('ignores a listing that is not a sprint branch', () => {
    const reads = sprintPlanReads([], [{ branch: 'feature/x', files: ['docs/plans/b.md'], inDefault: false }]);
    expect(reads).toEqual([]);
  });

  it('keeps every sprint branch that holds a plan off the default branch, in ref order', () => {
    const reads = sprintPlanReads(
      [],
      [
        { branch: 'sprint/a', files: ['docs/plans/b.md'], inDefault: false },
        { branch: 'sprint/b', files: ['docs/plans/b.md'], inDefault: false },
      ],
    );
    expect(reads.map((read) => read.branch)).toEqual(['sprint/a', 'sprint/b']);
  });
});

describe('chooseSprintPlans', () => {
  it('takes the sprint branch the plan names when several hold it', () => {
    const chosen = chooseSprintPlans([
      { record: record('docs/plans/b.md', 'two'), base: 'sprint/one' },
      { record: record('docs/plans/b.md', 'two'), base: 'sprint/two' },
    ]);
    expect(chosen.map((plan) => plan.base)).toEqual(['sprint/two']);
  });

  it('takes the first branch in ref order when the plan names none of them', () => {
    const chosen = chooseSprintPlans([
      { record: record('docs/plans/b.md', ''), base: 'sprint/one' },
      { record: record('docs/plans/b.md', ''), base: 'sprint/two' },
    ]);
    expect(chosen.map((plan) => plan.base)).toEqual(['sprint/one']);
  });

  it('keeps one plan per file and drops a record the parser could not read', () => {
    const chosen = chooseSprintPlans([
      { record: record('docs/plans/b.md', 's'), base: 'sprint/s' },
      { record: record('docs/plans/c.md', 's', 'file not found'), base: 'sprint/s' },
      { record: record('docs/plans/d.md', 's'), base: 'sprint/s' },
    ]);
    expect(chosen.map((plan) => plan.record.file)).toEqual(['docs/plans/b.md', 'docs/plans/d.md']);
  });
});

describe('sliceBaseRef', () => {
  it('answers the default ref for a slice on the default branch', () => {
    expect(sliceBaseRef('', 'origin/main')).toBe('origin/main');
    expect(sliceBaseRef(' ', 'origin/main')).toBe('origin/main');
  });

  it('answers the sprint branch on origin for a sprint slice', () => {
    expect(sliceBaseRef('sprint/triggers-and-connectors', 'origin/main')).toBe('origin/sprint/triggers-and-connectors');
  });
});

describe('planBaseOf', () => {
  it('answers the default branch for a plan the default branch holds, whatever its sprint', () => {
    expect(planBaseOf({ onDefault: true, sprint: 's', carriers: ['sprint/s'] })).toBe('');
  });

  it('answers the sprint branch the plan names where it carries the plan', () => {
    expect(planBaseOf({ onDefault: false, sprint: 's', carriers: ['sprint/a', 'sprint/s'] })).toBe('sprint/s');
  });

  it('answers the first carrier where the plan names no carrier', () => {
    expect(planBaseOf({ onDefault: false, sprint: 'other', carriers: ['sprint/a', 'sprint/s'] })).toBe('sprint/a');
    expect(planBaseOf({ onDefault: false, sprint: '', carriers: ['sprint/a'] })).toBe('sprint/a');
  });

  it('answers the default branch where no sprint branch carries the plan', () => {
    expect(planBaseOf({ onDefault: false, sprint: 's', carriers: [] })).toBe('');
  });

  const work = { onDefault: false, sprint: '', carriers: [] as string[], impl: 'same-branch', branches: ['bug/a'], onWorkBranch: true };

  it('answers the work branch of a one-slice same-branch plan only that branch holds', () => {
    expect(planBaseOf(work)).toBe('bug/a');
  });

  it('answers the default branch for an own-branches plan the work branch holds', () => {
    expect(planBaseOf({ ...work, impl: 'own-branches' })).toBe('');
  });

  it('answers the default branch for a same-branch plan with two slice branches', () => {
    expect(planBaseOf({ ...work, branches: ['bug/a', 'bug/b'] })).toBe('');
  });

  it('prefers the default branch and a sprint carrier over the work branch', () => {
    expect(planBaseOf({ ...work, onDefault: true })).toBe('');
    expect(planBaseOf({ ...work, sprint: 's', carriers: ['sprint/s'] })).toBe('sprint/s');
  });
});

const PLAN = 'docs/plans/2026-12-14-p.md';
const planText = (status: readonly string[]): string =>
  ['# P', '', '## Status', '', '- **State:** Approved', ...status, '', '## Slices', '', '### Work', '', '- `bug/a` — work', ''].join('\n');

describe('sliceBaseOf', () => {
  const main = { onDefault: true, sprint: '', carriers: [] as string[] };

  it('answers home and base equal to planBaseOf where the plan declares no Base', () => {
    expect(sliceBaseOf({ ...main, declared: { kind: 'none' }, baseHead: null })).toEqual({ kind: 'based', home: '', base: '', declared: false });
    const sprint = { onDefault: false, sprint: 's', carriers: ['sprint/s'] };
    expect(sliceBaseOf({ ...sprint, declared: { kind: 'none' }, baseHead: null })).toEqual({
      kind: 'based',
      home: planBaseOf(sprint),
      base: planBaseOf(sprint),
      declared: false,
    });
  });

  it('answers the declared base and the default home where the base head is present', () => {
    expect(sliceBaseOf({ ...main, declared: { kind: 'declared', base: 'integration/x' }, baseHead: 'present' })).toEqual({
      kind: 'based',
      home: '',
      base: 'integration/x',
      declared: true,
    });
  });

  it('holds base-unreadable on an absent, unknown or failed head, and never answers base ""', () => {
    for (const baseHead of ['absent', 'unknown', 'failed'] as const) {
      const answer = sliceBaseOf({ ...main, declared: { kind: 'declared', base: 'integration/x' }, baseHead });
      expect(answer).toEqual({ kind: 'held', home: '', reason: 'base-unreadable', declared: 'integration/x' });
      expect('base' in answer).toBe(false);
    }
  });

  it('keeps a sprint-held plan home on its sprint branch and takes the declared base', () => {
    expect(
      sliceBaseOf({
        onDefault: false,
        sprint: 's',
        carriers: ['sprint/s'],
        declared: { kind: 'declared', base: 'integration/x' },
        baseHead: 'present',
      }),
    ).toEqual({ kind: 'based', home: 'sprint/s', base: 'integration/x', declared: true });
  });

  it('keeps the base on the default branch for a work-branch home with no Base', () => {
    const work = { onDefault: false, sprint: '', carriers: [] as string[], impl: 'same-branch', branches: ['bug/a'], onWorkBranch: true };
    expect(sliceBaseOf({ ...work, declared: { kind: 'none' }, baseHead: null })).toEqual({
      kind: 'based',
      home: 'bug/a',
      base: '',
      declared: false,
    });
    expect(sliceBaseOf({ ...work, declared: { kind: 'declared', base: 'integration/x' }, baseHead: 'present' })).toEqual({
      kind: 'based',
      home: 'bug/a',
      base: 'integration/x',
      declared: true,
    });
  });

  it('holds where the plan on its home could not be read', () => {
    expect(sliceBaseOf({ ...main, declared: { kind: 'unread' }, baseHead: null })).toEqual({
      kind: 'held',
      home: '',
      reason: 'base-unreadable',
      declared: null,
    });
  });
});

describe('readSliceBase', () => {
  const input = (over: { onDefault?: boolean; carriers?: string[]; sprint?: string } = {}) => ({
    record: planRecord({ file: PLAN, sprint: over.sprint ?? '' }),
    onDefault: over.onDefault ?? true,
    carriers: over.carriers ?? [],
    defaultBranch: 'main',
  });

  it('answers the declared base for a main-held plan whose base head is present', async () => {
    const refs = refsFixture({
      remoteBranches: ['main', 'integration/x'],
      files: { [`origin/main:${PLAN}`]: planText(['- **Base:** integration/x']) },
    });
    expect(await readSliceBase(refs, input())).toEqual({ kind: 'based', home: '', base: 'integration/x', declared: true });
  });

  it('answers a present base that origin/main contains, with no containment check', async () => {
    // A freshly cut integration branch with no commits is contained in main.
    const refs = refsFixture({
      remoteBranches: ['main', 'integration/x'],
      merged: ['integration/x'],
      files: { [`origin/main:${PLAN}`]: planText(['- **Base:** integration/x']) },
    });
    const guarded: Refs = {
      ...refs,
      contains: async () => {
        throw new Error('the reader asked about containment');
      },
      isMergedByAncestry: async () => {
        throw new Error('the reader asked about ancestry');
      },
    };
    expect(await readSliceBase(guarded, input())).toEqual({ kind: 'based', home: '', base: 'integration/x', declared: true });
  });

  it('holds base-unreadable where the base head is absent, unknown or the call fails', async () => {
    const files = { [`origin/main:${PLAN}`]: planText(['- **Base:** integration/x']) };
    const absent = refsFixture({ remoteBranches: ['main'], files });
    const unknown = refsFixture({ remoteBranches: ['main', 'integration/x'], unknownRemoteHead: ['integration/x'], files });
    const failing: Refs = { ...absent, remoteHead: async () => failed() };
    const throwing: Refs = {
      ...absent,
      remoteHead: async () => {
        throw new Error('git could not run');
      },
    };
    for (const refs of [absent, unknown, failing, throwing]) {
      expect(await readSliceBase(refs, input())).toEqual({
        kind: 'held',
        home: '',
        reason: 'base-unreadable',
        declared: 'integration/x',
      });
    }
  });

  it('holds base-unreadable with no declared name where reading the plan file throws', async () => {
    const refs: Refs = {
      ...refsFixture({ remoteBranches: ['main', 'integration/x'] }),
      showFile: async () => {
        throw new Error('git could not run');
      },
    };
    expect(await readSliceBase(refs, input())).toEqual({
      kind: 'held',
      home: '',
      reason: 'base-unreadable',
      declared: null,
    });
  });

  it('answers home and base equal to planBaseOf where the plan declares no Base', async () => {
    const refs = refsFixture({
      remoteBranches: ['main', 'sprint/s'],
      files: { [`origin/sprint/s:${PLAN}`]: planText(['- **Sprint:** s']) },
    });
    expect(await readSliceBase(refs, input({ onDefault: false, carriers: ['sprint/s'], sprint: 's' }))).toEqual({
      kind: 'based',
      home: 'sprint/s',
      base: 'sprint/s',
      declared: false,
    });
  });

  it('keeps a sprint-held plan home and takes the declared base', async () => {
    const refs = refsFixture({
      remoteBranches: ['main', 'sprint/s', 'integration/x'],
      files: { [`origin/sprint/s:${PLAN}`]: planText(['- **Sprint:** s', '- **Base:** integration/x']) },
    });
    expect(await readSliceBase(refs, input({ onDefault: false, carriers: ['sprint/s'], sprint: 's' }))).toEqual({
      kind: 'based',
      home: 'sprint/s',
      base: 'integration/x',
      declared: true,
    });
  });

  it('reads Base from the plan on origin/<home>, not from a desk copy lacking the field', async () => {
    const refs = refsFixture({
      remoteBranches: ['main', 'integration/x'],
      files: {
        [`origin/main:${PLAN}`]: planText(['- **Base:** integration/x']),
        [`HEAD:${PLAN}`]: planText([]),
        [`origin/integration/x:${PLAN}`]: planText([]),
      },
    });
    // The record came from a desk and carries no base.
    const answer = await readSliceBase(refs, { ...input(), record: planRecord({ file: PLAN, base: '' }) });
    expect(answer).toEqual({ kind: 'based', home: '', base: 'integration/x', declared: true });
  });

  it('reads a one-slice same-branch plan on its work branch and keeps the base on the default branch', async () => {
    const refs = refsFixture({ remoteBranches: ['main', 'bug/a'], files: { [`origin/bug/a:${PLAN}`]: planText([]) } });
    const record = planRecord({ file: PLAN, impl: 'same-branch', branches: ['bug/a'] });
    expect(await readSliceBase(refs, { ...input({ onDefault: false }), record, onWorkBranch: true })).toEqual({
      kind: 'based',
      home: 'bug/a',
      base: '',
      declared: false,
    });
  });

  it('holds a same-branch plan with two slice branches, which it reads on the default branch', async () => {
    const refs = refsFixture({ remoteBranches: ['main', 'bug/a'], files: { [`origin/bug/a:${PLAN}`]: planText([]) } });
    const record = planRecord({ file: PLAN, impl: 'same-branch', branches: ['bug/a', 'bug/b'] });
    expect(await readSliceBase(refs, { ...input({ onDefault: false }), record, onWorkBranch: true })).toEqual({
      kind: 'held',
      home: '',
      reason: 'base-unreadable',
      declared: null,
    });
  });

  it('holds where the plan file does not read on its home', async () => {
    const refs = refsFixture({ remoteBranches: ['main'], files: {} });
    expect(await readSliceBase(refs, input())).toEqual({ kind: 'held', home: '', reason: 'base-unreadable', declared: null });
  });
});

describe('wrongCut', () => {
  const recorded = (answer: RecordedBase) => () => answer;

  it('answers ok where the recorded base equals the declared base', () => {
    expect(wrongCut({ declaredBase: 'integration/x', branchExists: true, recorded: recorded({ kind: 'recorded', base: 'integration/x' }) })).toBe('ok');
  });

  it('answers ok where the base gained other slices’ commits after the cut, because it compares names', () => {
    // The trailer's sha is the base tip at the cut, older than the base now.
    const answer = recordedBaseOf('integration/x@0123abc');
    expect(wrongCut({ declaredBase: 'integration/x', branchExists: true, recorded: () => answer })).toBe('ok');
  });

  it('answers base-mismatch for a recorded main under Base: sprint/x', () => {
    expect(wrongCut({ declaredBase: 'sprint/x', branchExists: true, recorded: recorded({ kind: 'recorded', base: 'main' }) })).toBe('base-mismatch');
  });

  it('answers ok for a branch claimed before cuts recorded a base', () => {
    expect(wrongCut({ declaredBase: 'integration/x', branchExists: true, recorded: recorded({ kind: 'none' }) })).toBe('ok');
  });

  it('answers base-unreadable where the recorded base could not be read', () => {
    expect(wrongCut({ declaredBase: 'integration/x', branchExists: true, recorded: recorded({ kind: 'unread' }) })).toBe('base-unreadable');
  });

  it('answers ok where no local branch exists, without asking the recorded base', () => {
    const asked = { n: 0 };
    const read = () => {
      asked.n += 1;
      return { kind: 'unread' } as const;
    };
    expect(wrongCut({ declaredBase: 'integration/x', branchExists: false, recorded: read })).toBe('ok');
    expect(asked.n).toBe(0);
  });

  it('answers ok for a plan without Base and asks no reading', () => {
    const asked = { n: 0 };
    const read = () => {
      asked.n += 1;
      return { kind: 'recorded', base: 'main' } as const;
    };
    expect(wrongCut({ declaredBase: null, branchExists: true, recorded: read })).toBe('ok');
    expect(asked.n).toBe(0);
  });
});

describe('recordedBaseOf', () => {
  it('takes the branch before @<sha>', () => {
    expect(recordedBaseOf('integration/x@0123abc')).toEqual({ kind: 'recorded', base: 'integration/x' });
  });

  it('takes the whole value where it holds no @<sha>', () => {
    expect(recordedBaseOf('integration/x')).toEqual({ kind: 'recorded', base: 'integration/x' });
  });

  it('answers none for an empty value', () => {
    expect(recordedBaseOf('')).toEqual({ kind: 'none' });
    expect(recordedBaseOf('  ')).toEqual({ kind: 'none' });
  });
});

describe('baseHoldReading', () => {
  it('answers held, the note and dispatch false where every row carries the hold', () => {
    expect(baseHoldReading([{ baseHold: 'base-unreadable' }, { baseHold: 'base-unreadable' }])).toEqual({
      kind: 'held',
      note: 'base-unreadable — edit or remove Base:',
      dispatch: false,
    });
  });

  it('answers null where no row carries the hold', () => {
    expect(baseHoldReading([{}, {}])).toBeNull();
  });

  it('answers null where only some rows carry the hold, and for no rows', () => {
    expect(baseHoldReading([{ baseHold: 'base-unreadable' }, {}])).toBeNull();
    expect(baseHoldReading([])).toBeNull();
  });
});
