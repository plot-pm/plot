import { describe, it, expect } from 'vitest';
import { summariseFromPulse } from '../../src/server/board.ts';
import { PlanMetaSchema, type FleetReading } from '../../src/contract/schema.ts';

// The measurement this file exists for, taken on this repo 2026-08-19: the
// board refreshes every 5 s and a full scan takes 18.3 s, of which git alone is
// 12.7 s. A card therefore renders its plan-derived counts before any git fact
// arrives, and every assertion below is about WHEN a count appears.

/** One wave's worth of scan output, in the shape `plot-fleet-scan.sh --json` emits. */
const slice = (
  name: string,
  verdict: 'complete' | 'eligible' | 'blocked',
  branches: Array<[string, 'open' | 'wip' | 'merged' | 'claimed' | 'deferred']>,
) => ({
  name,
  verdict,
  branches: branches.map(([branch, state]) => ({
    branch, state, deferred: state === 'deferred', claimed: '',
    local_dirty: false, local_worktree: '',
  })),
});

const plan = (file: string, slices: ReturnType<typeof slice>[]) =>
  ({ file, phase: 'approved', slices });

const HEAD = { main: 'main', head: 'abc1234', read_ref: 'abc1234', local_head: 'abc1234' };

describe('a row renders from plan facts before any git fact exists', () => {
  // THE assertion the branch is named for. `summariseFromPulse` is what a card
  // is built from, and its plan-derived half must stand alone: a pulse that has
  // not reached this plan yet is the same input as no pulse at all.
  const meta = PlanMetaSchema.parse({
    file: '/repo/docs/plans/2026-08-19-streams.md',
    format: 'canonical',
    phase: 'approved',
    waves: [{ name: 'One', branches: [{ branch: 'feature/a' }, { branch: 'feature/b' }] }],
  });

  it('counts waves and branches with no pulse at all', () => {
    const s = summariseFromPulse(meta, null);
    expect(s.slices).toBe(1);
    expect(s.branches).toBe(2);
    // ABSENT, not zero. A count of 0 rendered before anything was counted is a
    // measurement never taken displayed as one that was.
    expect(s.claimed).toBeUndefined();
    expect(s.eligible).toBeUndefined();
  });

  it('counts them the same from a PARTIAL pulse that has not reached this plan', () => {
    // The streaming case, and the reason the rule above had to generalise: this
    // pulse is real, it simply does not mention this plan yet. Rendering that
    // as "0 claimed" would be a fresh, confident, wrong answer — where the
    // cold-cache case at least looked empty.
    const partial: FleetReading = {
      ...HEAD,
      plans: [plan('2026-08-19-something-else.md', [slice('One', 'eligible', [['feature/z', 'open']])])],
      summary: { plans: 1, waves: 1, branches: 1, claimed: 0, eligible: 1, blocked: 0, deferred: 0 },
    };
    const s = summariseFromPulse(meta, partial);
    expect(s.slices).toBe(1);
    expect(s.branches).toBe(2);
    expect(s.claimed).toBeUndefined();
    expect(s.eligible).toBeUndefined();
  });

  it('gains the git counts once the pulse names this plan', () => {
    // The other half of the same rule: once the source HAS arrived, the badge
    // is present — including at zero, which is now a real measurement.
    const arrived: FleetReading = {
      ...HEAD,
      plans: [plan('2026-08-19-streams.md',
        [slice('One', 'eligible', [['feature/a', 'claimed'], ['feature/b', 'open']])])],
      summary: { plans: 1, waves: 1, branches: 2, claimed: 1, eligible: 1, blocked: 0, deferred: 0 },
    };
    const s = summariseFromPulse(meta, arrived);
    expect(s.claimed).toBe(1);
    expect(s.eligible).toBe(1);
  });
});
