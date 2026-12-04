import { describe, expect, it } from 'vitest';

import { planRecord } from '../src/adapters/plan-store/plan-store-fixture.js';
import type { PlanRecordBranch } from '../src/ports/plan-store.js';
import { recordedPrNumbers, sliceRecordedPrs } from '../src/rules/recorded-slice-prs.js';
import { unrecordedSlicePrs, type SliceHeadRow } from '../src/rules/unrecorded-slice-prs.js';

const branch = (name: string, line?: string): PlanRecordBranch =>
  ({ branch: name, deferred: false, deferredReason: '', claimed: '', waitsOn: [], ...(line === undefined ? {} : { line }) });

const plan = (phase: string, ...branches: PlanRecordBranch[]) =>
  planRecord({ phase, slices: [{ name: 's', branches }] });

describe('recordedPrNumbers', () => {
  it('answers the short and own-repository numbers of live plans, highest first and each once', () => {
    const plans = [
      plan('approved', branch('feature/a', '- `feature/a` — x → #12'), branch('feature/b', '- `feature/b` — y → Acme/Repo#40 → #12')),
      plan('draft', branch('feature/c', '- `feature/c` — z PR: #7')),
      plan('design', branch('feature/d', '- `feature/d` — w → #3')),
      plan('delivered', branch('feature/e', '- `feature/e` — v → #9')),
    ];
    expect(recordedPrNumbers(plans, 'acme/repo')).toEqual([40, 12, 9, 7, 3]);
  });

  it('answers no number of a finished plan', () => {
    const plans = ['released', 'superseded', 'rejected'].map((phase) => plan(phase, branch('feature/a', '- `feature/a` — x → #12')));
    expect(recordedPrNumbers(plans, 'acme/repo')).toEqual([]);
  });

  it('answers no number of another repository', () => {
    const plans = [plan('approved', branch('feature/a', '- `feature/a` — x → ws/portal#31'), branch('feature/b'))];
    expect(recordedPrNumbers(plans, 'acme/repo')).toEqual([]);
    expect(recordedPrNumbers(plans, null)).toEqual([]);
  });

  it('reads a short number in a plan from another planning repository as that repository\'s', () => {
    const plans = [plan('approved', branch('feature/a', '- `feature/a` — x → #12'), branch('feature/b', '- `feature/b` — y → acme/repo#5'))];
    expect(recordedPrNumbers(plans, 'acme/repo', 'acme/plans')).toEqual([5]);
    expect(recordedPrNumbers(plans, 'acme/repo', 'ACME/repo')).toEqual([12, 5]);
  });
});

describe('sliceRecordedPrs', () => {
  const row = (over: Partial<SliceHeadRow>): SliceHeadRow =>
    ({ number: 77, head: 'bug/a', state: 'OPEN', draft: false, url: 'https://host/pr/77', ...over });
  const one = (line?: string) => planRecord({ phase: 'approved', slices: [{ name: 's', branches: [branch('bug/a', line)] }] });

  it('answers each branch with the own-repository numbers its line records, in line order', () => {
    const record = planRecord({ phase: 'approved', slices: [
      { name: 's1', branches: [branch('bug/a', '- `bug/a` — x → #12 → Acme/Repo#40'), branch('bug/b')] },
      { name: 's2', branches: [branch('bug/c', '- `bug/c` — y PR: #7 → #7')] },
    ] });
    expect(sliceRecordedPrs(record, 'acme/repo')).toEqual([
      { branch: 'bug/a', recorded: [12, 40] },
      { branch: 'bug/b', recorded: [] },
      { branch: 'bug/c', recorded: [7] },
    ]);
  });

  it('answers no number of another repository', () => {
    expect(sliceRecordedPrs(one('- `bug/a` — x → other/repo#31'), 'acme/repo')).toEqual([{ branch: 'bug/a', recorded: [] }]);
  });

  it('counts a short number from a planning repository only where that repository is this one', () => {
    expect(sliceRecordedPrs(one('- `bug/a` — x → #5 → acme/code#9'), 'acme/code', 'acme/plans')).toEqual([{ branch: 'bug/a', recorded: [9] }]);
    expect(sliceRecordedPrs(one('- `bug/a` — x → #5'), 'acme/code', 'Acme/Code')).toEqual([{ branch: 'bug/a', recorded: [5] }]);
  });

  it('feeds unrecordedSlicePrs: a recorded number with no index row answers recorded true and an empty url', () => {
    expect(unrecordedSlicePrs(sliceRecordedPrs(one('- `bug/a` — x → #77'), 'acme/repo'), [])).toEqual([
      { branch: 'bug/a', number: 77, url: '', recorded: true },
    ]);
  });

  it('feeds unrecordedSlicePrs: a recorded number with an OPEN row answers the row\'s url', () => {
    expect(unrecordedSlicePrs(sliceRecordedPrs(one('- `bug/a` — x → #77'), 'acme/repo'), [row({})])).toEqual([
      { branch: 'bug/a', number: 77, url: 'https://host/pr/77', recorded: true },
    ]);
  });

  it('feeds unrecordedSlicePrs: a slice with no record and no row answers nothing', () => {
    expect(unrecordedSlicePrs(sliceRecordedPrs(one('- `bug/a` — x'), 'acme/repo'), [])).toEqual([]);
  });

  it('feeds unrecordedSlicePrs: a reference to another repository is not answered as this repository\'s PR', () => {
    expect(unrecordedSlicePrs(sliceRecordedPrs(one('- `bug/a` — x → other/repo#77'), 'acme/repo'), [row({ state: 'MERGED' })])).toEqual([]);
  });

  it('feeds unrecordedSlicePrs: a recorded PR whose row has a head on another branch stays on the slice that records it', () => {
    expect(unrecordedSlicePrs(sliceRecordedPrs(one('- `bug/a` — x → #77'), 'acme/repo'), [row({ head: 'bug/elsewhere' })])).toEqual([
      { branch: 'bug/a', number: 77, url: 'https://host/pr/77', recorded: true },
    ]);
  });
});
