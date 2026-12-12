import { describe, expect, it } from 'vitest';

import { planStoreRef } from '../src/adapters/plan-store/plan-store-ref.ts';
import { refsFixture } from '../src/adapters/refs/refs-fixture.ts';
import { shellContext } from '../src/adapters/scripts.ts';
import { failed, isAnswered } from '../src/port-result.ts';
import type { TreeBlob } from '../src/ports/refs.ts';
import { readPlanningClonePlans, type PlanningCloneSource } from '../src/workflows/planning-clone-plans.ts';

const REPO_ROOT = new URL('../../..', import.meta.url).pathname;

const planText = (state: string, branch: string): string =>
  ['# A plan', '', '## Status', '', `- **State:** ${state}`, '', '## Slices', '', '### Only slice', '', `- \`${branch}\` — the work`, ''].join('\n');

const blob = (path: string, sha: string): TreeBlob => ({ mode: '100644', sha, path });

const sourceOf = (over: Partial<Parameters<typeof refsFixture>[0]> = {}): PlanningCloneSource => {
  const refs = refsFixture({
    shas: { 'origin/main': 'm1' },
    trees: { m1: [blob('docs/plans/a.md', 'sha-a')], t1: [blob('docs/plans/a.md', 'sha-a'), blob('docs/plans/b.md', 'sha-b')] },
    tips: { 'feature/x': 't1' },
    blobs: { 'sha-a': planText('Approved', 'feature/a'), 'sha-b': planText('Draft', 'feature/b') },
    ...over,
  });
  return {
    repo: 'acme/plans', mainBranch: 'main', planDir: 'docs/plans/', activeDir: 'docs/plans/active/',
    deliveredDir: 'docs/plans/delivered/', prefixes: ['feature'], stateBranch: '', refs,
    plans: (ref) => planStoreRef(refs, shellContext(REPO_ROOT), ref, 'docs/plans'),
  };
};

describe('readPlanningClonePlans — a planning clone read from its refs', () => {
  it('lists the default branch\'s plans and a prefix branch\'s, each once, under the clone\'s repository', async () => {
    const read = await readPlanningClonePlans(sourceOf());
    if (!isAnswered(read)) throw new Error('the clone should read');
    expect(read.value.repo).toBe('acme/plans');
    expect(read.value.plans.map((p) => p.file)).toEqual(['docs/plans/a.md', 'docs/plans/b.md']);
  });

  it('fails where the clone\'s default branch does not resolve', async () => {
    expect((await readPlanningClonePlans(sourceOf({ shas: {} }))).ok).toBe(false);
  });

  it('lists a plan reached by a link under the plan directory once', async () => {
    const read = await readPlanningClonePlans(sourceOf({
      trees: { m1: [blob('docs/plans/a.md', 'sha-a'), { mode: '120000', sha: 'sha-l', path: 'docs/plans/link.md' }] },
      blobs: { 'sha-a': planText('Approved', 'feature/a'), 'sha-l': 'a.md' },
      tips: {},
    }));
    if (!isAnswered(read)) throw new Error('the clone should read');
    expect(read.value.plans.map((p) => p.file)).toEqual(['docs/plans/a.md']);
  });

  it('answers an empty author map where the authors do not read', async () => {
    const read = await readPlanningClonePlans(sourceOf({ failing: ['planAuthors'] }));
    if (!isAnswered(read)) throw new Error('the clone should read');
    expect(read.value.authors).toEqual({});
  });

  it('fails where a Delivered plan\'s text does not read', async () => {
    const source = sourceOf({
      trees: { m1: [blob('docs/plans/a.md', 'sha-a'), blob('docs/plans/d.md', 'sha-d')] },
      blobs: { 'sha-a': planText('Approved', 'feature/a'), 'sha-d': planText('Delivered', 'feature/d') },
      tips: {},
    });
    const refs = source.refs;
    const failingDelivered = { ...refs, readBlobs: (shas: readonly string[]) => (shas.length === 1 && shas[0] === 'sha-d' ? Promise.resolve(failed<ReadonlyMap<string, string>>()) : refs.readBlobs(shas)) };
    expect((await readPlanningClonePlans({ ...source, refs: failingDelivered })).ok).toBe(false);
  });
});

