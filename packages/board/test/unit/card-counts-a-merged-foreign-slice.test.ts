import { describe, expect, it } from 'vitest';

import { sliceVerdicts } from '@plot-pm/domain/rules/eligible';

import { slicesFromPulse } from '../../src/server/board.ts';
import type { FleetReading, PlanMeta } from '../../src/contract/schema.ts';

// The shape of the AXSY plan integration-0.2 (#3762): a tracer of this
// repository, an implementation slice holding a branch that lives in another
// repository, and a third slice of this repository.
const PLAN = 'docs/plans/2026-11-25-integration-0.2.md';
const FOREIGN = 'feature/invoice-questions-views';
const BRANCHES = [['feature/tenant-gates'], [FOREIGN], ['feature/axsy-structures']];

const meta = { file: `/repo/${PLAN}`, phase: 'approved', slices: BRANCHES.map((branches) => ({ branches })) } as unknown as PlanMeta;

type Branch = FleetReading['plans'][number]['slices'][number]['branches'][number];

const branch = (name: string, state: Branch['state']): Branch =>
  ({ branch: name, state, deferred: false, deferred_reason: '', waits_on: [], claimed: '', local_dirty: false }) as Branch;

/**
 * The pulse a scan answers where the tracer merged here and the foreign branch
 * reads `foreign`: each slice's verdict comes from the domain's `sliceVerdicts`.
 */
const pulse = (foreign: 'merged' | 'wip'): FleetReading => {
  const states: Branch['state'][][] = [['merged'], [foreign], ['open']];
  const verdicts = sliceVerdicts(states.map((s) => ({
    outstanding: s.filter((state) => state !== 'merged').length,
    phase: 'approved',
    branches: s.length,
    spike: false,
    spikeApproved: false,
  })));
  return {
    plans: [{
      file: '2026-11-25-integration-0.2.md',
      slices: BRANCHES.map((names, i) => ({
        name: `Slice ${i + 1}`,
        verdict: verdicts[i],
        branches: names.map((name) => branch(name, states[i]![0]!)),
      })),
    }],
  } as unknown as FleetReading;
};

describe('a plan card counts the slice of a merged foreign branch complete (#3762)', () => {
  it('counts the foreign slice complete and the next slice eligible once the foreign branch merged', () => {
    expect(slicesFromPulse(meta, pulse('merged'), new Map())).toMatchObject({ total: 3, complete: 2, eligible: 1 });
  });

  it('counts the foreign slice outstanding and the next slice blocked while the foreign branch is open', () => {
    expect(slicesFromPulse(meta, pulse('wip'), new Map())).toMatchObject({ total: 3, complete: 1, eligible: 0 });
  });
});
