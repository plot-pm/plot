import { describe, expect, it } from 'vitest';

import { planRecord, planStoreFixture } from '@plot-pm/domain/adapters/plan-store/plan-store-fixture';
import type { PlanningClone, PlanningCloneAnswer, PlanningCloneReader } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import { dispatchCandidates } from '@plot-pm/domain/rules/auto-dispatch';

import { walkOnce, type ScanWorld } from '../../src/shared/fleet-scan.ts';
import { emptyWalk, withWalkRefs } from './walk-fake.ts';

const ok = <T>(value: T) => ({ ok: true as const, value });

const LISTING = '.branches\t0\t-\t-\n.list-complete\t1\t-\t-\n.list-arrived\t1\t-\t-\n';
const claim = (branch: string, line: string) => ({ branch, deferred: false, deferredReason: '', claimed: '', waitsOn: [], line });

/** The planning repository's plan: one line per placement. */
const sourcePlans = () =>
  planStoreFixture({
    plans: [planRecord({
      file: 'docs/plans/2026-12-01-source.md',
      phase: 'approved',
      slices: [{
        name: 'Implementation',
        branches: [
          claim('feature/native', '- `feature/native` — acme/code: ship it'),
          claim('feature/unplaced', '- `feature/unplaced` — ship it'),
          claim('feature/other', '- `feature/other` — acme/other: ship it'),
        ],
      }],
    })],
  });

/** This repository's own plan: approved, and native by every reading of its own. */
const ownPlans = () =>
  planStoreFixture({
    plans: [planRecord({
      file: 'docs/plans/2026-11-30-own.md',
      phase: 'approved',
      slices: [{ name: 'Implementation', branches: [claim('feature/own', '- `feature/own` — ship it')] }],
    })],
  });

const cloneOf = (): PlanningClone => ({
  kind: 'source',
  root: '/plans',
  repo: 'acme/plans',
  mainBranch: 'main',
  planDir: 'docs/plans/',
  activeDir: 'docs/plans/active/',
  deliveredDir: 'docs/plans/delivered/',
  prefixes: ['feature'],
  stateBranch: '',
  refs: withWalkRefs({ listBlobs: async () => ok([{ mode: '100644', sha: 's1', path: 'docs/plans/2026-12-01-source.md' }]) }),
  context: { repoRoot: '/plans', scriptDir: '/scripts' },
  plans: () => sourcePlans(),
});

const readerOf = (answer: PlanningCloneAnswer, fetches: { count: number }): PlanningCloneReader => ({
  refresh: async () => {
    fetches.count += 1;
  },
  read: async () => answer,
});

const worldWith = (planningClone?: PlanningCloneReader): ScanWorld => ({
  repoRoot: '/code',
  scripts: { config: async (key: string, fallback: string) => ok(key === 'Main branch' ? 'main' : fallback) } as unknown as Scripts,
  refs: withWalkRefs({
    listBlobs: async () => ok([{ mode: '100644', sha: 'o1', path: 'docs/plans/2026-11-30-own.md' }]),
    remoteUrl: async () => ok('git@github.com:acme/code.git'),
  } as unknown as Partial<Refs>),
  backend: async () => 'github',
  walk: emptyWalk({ plans: () => ownPlans(), ...(planningClone === undefined ? {} : { planningClone }) }),
});

describe('walkOnce reads a declared Plan source', () => {
  it('offers only the source line that names this repository', async () => {
    const fetches = { count: 0 };
    const reading = await walkOnce(worldWith(readerOf(cloneOf(), fetches)), LISTING);
    expect(dispatchCandidates(reading, new Set())).toEqual(['feature/native']);
    expect(fetches.count).toBe(1);
  });

  it('places an unplaced source line in the planning repository, and another repository’s line there', async () => {
    const reading = await walkOnce(worldWith(readerOf(cloneOf(), { count: 0 })), LISTING);
    const rows = reading.plans.flatMap((p) => p.slices.flatMap((s) => s.branches.map((b) => [b.branch, b.foreign_repo ?? null])));
    expect(rows).toEqual([['feature/native', null], ['feature/unplaced', 'acme/plans'], ['feature/other', 'acme/other']]);
  });

  it('reads none of this repository’s own plans while the source answers', async () => {
    const reading = await walkOnce(worldWith(readerOf(cloneOf(), { count: 0 })), LISTING);
    expect(reading.plans.map((p) => p.file)).toEqual(['2026-12-01-source.md']);
  });

  it('offers what it offered before where the key is absent', async () => {
    const without = await walkOnce(worldWith(), LISTING);
    const own = await walkOnce(worldWith(readerOf({ kind: 'own' }, { count: 0 })), LISTING);
    expect(dispatchCandidates(without, new Set())).toEqual(['feature/own']);
    expect(dispatchCandidates(own, new Set())).toEqual(dispatchCandidates(without, new Set()));
  });

  it('fails the beat on an unknown source, rather than reading this repository’s plans', async () => {
    const unknown: PlanningCloneAnswer = { kind: 'unknown', reason: 'fetch-failed', sentence: 'Plan source /plans could not be fetched' };
    await expect(walkOnce(worldWith(readerOf(unknown, { count: 0 })), LISTING)).rejects.toThrow('could not be fetched');
  });
});
