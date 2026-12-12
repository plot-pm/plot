import { describe, expect, it } from 'vitest';

import { hostFixture } from '../src/adapters/host/host-fixture.ts';
import { planRecord } from '../src/adapters/plan-store/plan-store-fixture.ts';
import { refsFixture } from '../src/adapters/refs/refs-fixture.ts';
import { FleetReadingSchema } from '../src/entities/fleet.ts';
import { answered, isAnswered } from '../src/port-result.ts';
import type { Host } from '../src/ports/host.ts';
import { readCarriedPrStates } from '../src/rules/scan-listing.ts';
import { assemblePlanWalk, fleetReading } from '../src/workflows/plan-walk-assembly.ts';
import { readBranchReadings } from '../src/workflows/plan-walk-branches.ts';
import type { Estate } from '../src/workflows/plan-walk-estate.ts';

const PLAN = 'docs/plans/2026-12-01-a-plan.md';

const estate: Estate = {
  mainSha: 'm1',
  plans: [
    {
      blob: { source: 'main', path: PLAN, sha: 'p1' } as Estate['plans'][number]['blob'],
      record: planRecord({
        file: PLAN,
        phase: 'approved',
        slices: [
          { name: 'first', branches: [{ branch: 'bug/a', deferred: false, deferredReason: '', claimed: '', waitsOn: [], line: '- `bug/a` — fix it → #7' }] },
          { name: 'second', branches: [{ branch: 'bug/b', deferred: false, deferredReason: '', claimed: '', waitsOn: [], line: '- `bug/b` — then this → TBD' }] },
        ],
      }),
    },
  ],
  indexes: [],
  dangling: [],
};

describe('a Bitbucket slice squash-merged with its ref deleted', () => {
  it('reads the slice merged, its heading complete and the next heading eligible', async () => {
    // The squash left no merge commit, the host deleted `bug/a`, and the per-branch listing claims to be whole.
    const refs = refsFixture({
      shas: { 'origin/main': 'm1' },
      tips: {},
      remotes: { origin: 'git@bitbucket.org:acme/repo.git' },
      additions: { [PLAN]: 'add1' },
      merges: [],
    });
    const squashed = { number: 7, repo: '', head: 'bug/a', base: 'main', state: 'MERGED', mergedAt: '2026-12-01T10:00:00Z', mergeCommit: 'sq1', draft: false, mergeable: 'unknown', review: 'none', checks: 'none', failingChecks: [], url: '', author: '' } as never;
    const host: Host = hostFixture({ backend: 'bitbucket', prs: [squashed] });
    const listing = readCarriedPrStates('.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n')!;
    const stage = await readBranchReadings(refs, host, estate, { mainBranch: 'main', planDir: 'docs/plans/', askAbsent: true, prs: { kind: 'listed', listing } });
    if (!isAnswered(stage)) throw new Error('readBranchReadings should answer');
    const assembled = assemblePlanWalk(
      { estate: answered(estate), branches: stage, desks: answered({ mainSha: 'm1', desks: [] }) },
      { slug: '', offer: false },
    );
    if (!assembled.ok) throw new Error('assemblePlanWalk should answer');
    const header = { main: 'main', readRef: 'm1', localHead: 'm1', fetchFailed: false, fetchError: '', planDir: 'docs/plans/', host: stage.value.hostReach, mergeDetect: 'pr-merge', nowSeconds: 1000 };
    const pulse = FleetReadingSchema.parse(fleetReading(assembled.value, header as never));
    expect(pulse.plans[0]!.slices[0]!.branches[0]!.state).toBe('merged');
    expect(pulse.plans[0]!.slices.map((s) => s.verdict)).toEqual(['complete', 'eligible']);
  });
});
