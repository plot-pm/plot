import { describe, it, expect } from 'vitest';
import { licensedSpike } from '@plot-pm/domain/rules/spike';
import { spikeBranchMerged } from '../../src/server/board.ts';
import type { FleetReading, PlanMeta } from '../../src/contract/schema.ts';

// A DESIGN PLAN'S BRANCHES WAIT ON ITS APPROVAL, EXCEPT THE APPROVED SPIKE.
//
// `docs/plans/2026-10-12-design-work-proves-the-path.md`, *Where a Design
// plan's other branches sit on the board*: `draftPlacement` answers for
// `design`, except the branch `spikeOf` names once the `Spike approved:` record
// exists, which takes the arm of a dispatchable branch.

const SPIKE = 'feature/the-spike';
const REST = 'feature/the-rest';
const FILE = '2026-10-12-greenhouse.md';

const branch = (name: string) => ({
  branch: name, state: 'open', deferred: false, claimed: '', waits_on: [],
  worker: 'none', worker_pid: '', worker_exit: '',
});

const pulse = (): FleetReading => ({
  generated: new Date().toISOString(),
  root: '/repo',
  main: 'main',
  head: 'abc1234',
  plans: [{
    file: FILE,
    phase: 'design',
    slices: [
      { name: 'The spike', verdict: 'eligible', branches: [branch(SPIKE)] },
      { name: 'The rest', verdict: 'unapproved', branches: [branch(REST)] },
    ],
  }],
  summary: { plans: 1, waves: 2, branches: 2, claimed: 0, eligible: 1, blocked: 0, deferred: 0 },
} as never);

const meta = (over: Partial<PlanMeta> = {}) => ({
  file: `/repo/docs/plans/${FILE}`,
  phase: 'design',
  spike_approved_raw: `2026-10-12, jwloka, in-session, ${SPIKE}`,
  slices: [
    { name: 'The spike', branches: [{ branch: SPIKE, spike: true }] },
    { name: 'The rest', branches: [{ branch: REST, spike: false }] },
  ],
  ...over,
}) as unknown as PlanMeta;

describe('licensedSpike over a plan meta', () => {
  const licensed = (m: PlanMeta) => licensedSpike(m.spike_approved_raw, m.slices);

  it('names the spike of a plan whose record names it', () => {
    expect(licensed(meta())).toMatchObject({ licensed: true, branch: SPIKE });
  });

  it('names nothing before the spike is approved', () => {
    expect(licensed(meta({ spike_approved_raw: '' }))).toEqual({ licensed: false, reason: 'spike-record-absent' });
  });
});

describe('spikeBranchMerged', () => {
  const reading = (state: string): FleetReading => ({
    ...pulse(),
    plans: [{ ...pulse().plans[0], slices: [{ name: 'The spike', verdict: 'complete', branches: [{ ...branch(SPIKE), state }] }] }],
  } as never);

  it('reads the spike merged where the pulse says so', () => {
    expect(spikeBranchMerged(meta(), reading('merged'))).toBe(true);
  });

  it('reads an unmerged spike as not merged', () => {
    expect(spikeBranchMerged(meta(), reading('open'))).toBe(false);
  });

  it('reads no pulse as not merged', () => {
    expect(spikeBranchMerged(meta(), null)).toBe(false);
  });

  it('reads a plan the pulse does not hold as not merged', () => {
    expect(spikeBranchMerged(meta({ file: '/repo/docs/plans/another.md' }), reading('merged'))).toBe(false);
  });

  it('reads a plan with no single spike as not merged', () => {
    const plain = meta({ slices: [{ name: 'The spike', branches: [{ branch: SPIKE, spike: false }] }] as never });
    expect(spikeBranchMerged(plain, reading('merged'))).toBe(false);
  });
});
