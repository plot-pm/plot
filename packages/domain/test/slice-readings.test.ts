import { describe, expect, it } from 'vitest';
import type { PlanRecord } from '../src/ports/plan-store.ts';
import { sliceReadingsOf } from '../src/rules/slice-readings.ts';
import type { SliceReadings } from '../src/rules/eligible.ts';

/**
 * Both the registry's queue and the fleet scan build `SliceReadings` from a
 * `PlanRecord`. Before `sliceReadingsOf` they disagreed on exactly one case:
 * an approved spike of a Design plan read `eligible` to the scan and
 * `not-claimable` to the queue, because only the scan passed `spike` and
 * `spikeApproved`. This file holds the agreement.
 */

type Branch = { branch: string; deferred?: boolean; spike?: boolean };

const planOf = (phase: string, slices: Branch[][], spikeApprovedRaw = ''): PlanRecord =>
  ({
    file: 'docs/plans/2026-11-03-a-plan.md',
    phase,
    spikeApprovedRaw,
    slices: slices.map((branches) => ({
      branches: branches.map((b) => ({
        branch: b.branch,
        deferred: b.deferred ?? false,
        waitsOn: [],
        ...(b.spike === undefined ? {} : { spike: b.spike }),
      })),
    })),
  }) as unknown as PlanRecord;

describe('sliceReadingsOf — the builder, every branch for the 100% gate', () => {
  it('reads outstanding and branches through, deferred included', () => {
    const plan = planOf('approved', [[{ branch: 'feature/a' }, { branch: 'feature/b', deferred: true }]]);
    expect(sliceReadingsOf(plan, [1])).toEqual<SliceReadings[]>([
      { outstanding: 1, phase: 'approved', branches: 2, spike: false, spikeApproved: false },
    ]);
  });

  it('names no spike for zero markers', () => {
    const plan = planOf('design', [[{ branch: 'feature/a' }]]);
    expect(sliceReadingsOf(plan, [0])[0]!.spike).toBe(false);
  });

  it('names the marked slice for one marker in slice 0', () => {
    const plan = planOf('design', [[{ branch: 'feature/a', spike: true }], [{ branch: 'feature/b' }]]);
    const readings = sliceReadingsOf(plan, [0, 0]);
    expect(readings[0]!.spike).toBe(true);
    expect(readings[1]!.spike).toBe(false);
  });

  it('names the marked slice for one marker in slice 1', () => {
    const plan = planOf('design', [[{ branch: 'feature/a' }], [{ branch: 'feature/b', spike: true }]]);
    const readings = sliceReadingsOf(plan, [0, 0]);
    expect(readings[0]!.spike).toBe(false);
    expect(readings[1]!.spike).toBe(true);
  });

  it('names no slice for two markers', () => {
    const plan = planOf(
      'design',
      [[{ branch: 'feature/a', spike: true }], [{ branch: 'feature/b', spike: true }]],
    );
    const readings = sliceReadingsOf(plan, [0, 0]);
    expect(readings.every((r) => r.spike === false)).toBe(true);
  });

  it('reads spikeApproved false for an undefined spikeApprovedRaw', () => {
    const plan = { file: 'p.md', phase: 'design', slices: [{ branches: [] }] } as unknown as PlanRecord;
    expect(sliceReadingsOf(plan, [0])[0]!.spikeApproved).toBe(false);
  });

  it('reads spikeApproved false for an empty spikeApprovedRaw', () => {
    const plan = planOf('design', [[{ branch: 'feature/a' }]], '');
    expect(sliceReadingsOf(plan, [0])[0]!.spikeApproved).toBe(false);
  });

  it('reads spikeApproved true for a record', () => {
    const plan = planOf('design', [[{ branch: 'feature/a', spike: true }]], '2026-11-03, jwloka, in-session, feature/a');
    expect(sliceReadingsOf(plan, [0])[0]!.spikeApproved).toBe(true);
  });

  it('reads spikeApproved false for a record that licenses no branch', () => {
    const marked = [[{ branch: 'feature/a' }], [{ branch: 'feature/b', spike: true }]];
    for (const record of ['2026-11-03', '2026-11-03, jwloka, in-session, feature/a', '2026-11-03, jwloka, in-session, feature/c']) {
      expect(sliceReadingsOf(planOf('design', marked, record), [0, 0]).map((r) => r.spikeApproved)).toEqual([false, false]);
    }
    const renamed = planOf('design', [[{ branch: 'feature/c', spike: true }]], '2026-11-03, jwloka, in-session, feature/a');
    expect(sliceReadingsOf(renamed, [0])[0]!.spikeApproved).toBe(false);
  });
});
