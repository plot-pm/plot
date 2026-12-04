import { describe, expect, it } from 'vitest';

import { answered, failed } from '@plot-pm/domain';
import { planRecord } from '@plot-pm/domain/adapters/plan-store/plan-store-fixture';
import type { Host } from '@plot-pm/domain/ports/host';
import type { PlanStore } from '@plot-pm/domain/ports/plan-store';

import { foreignMergedOf, namedForeignPrsOf, prIndexRowsOf, recordedPrNumbersOf, storeReadTimesOf } from '../../src/shared/walk-index.js';

const host = (backend: string | null) => ({ backend: async () => (backend === null ? failed() : answered(backend)) }) as unknown as Host;

describe('the walk index readers', () => {
  it('read the PR index for the host backend, and nothing where the backend or the store is unread', async () => {
    const rows = [{ number: 1, head: 'feature/a', state: 'MERGED', draft: false, checks: 'none', review: 'none', url: '' }];
    const store = { read: async (backend: string) => answered(backend === 'bitbucket' ? { rows } : null) } as never;
    expect(await prIndexRowsOf(host('bitbucket'), store)()).toEqual(rows);
    expect(await prIndexRowsOf(host('github'), store)()).toEqual([]);
    expect(await prIndexRowsOf(host(null), store)()).toEqual([]);
    expect(await prIndexRowsOf(host('bitbucket'), { read: async () => failed() } as never)()).toEqual([]);
  });

  it('read the foreign store for the host backend, and the empty set where it is unread', async () => {
    const store = { read: async () => answered({ v: 1, at: '', rows: [{ backend: 'bitbucket', repo: 'ws/portal', number: 31, at: '' }] }) } as never;
    expect([...(await foreignMergedOf(host('bitbucket'), store)())]).toEqual(['ws/portal#31']);
    expect((await foreignMergedOf(host('github'), store)()).size).toBe(0);
    expect((await foreignMergedOf(host('bitbucket'), { read: async () => failed() } as never)()).size).toBe(0);
  });

  it('read when each store read its answers, and nothing from a store or backend that is unread', async () => {
    const index = { read: async (backend: string) => answered(backend === 'bitbucket' ? { at: '2026-11-28T10:05:00Z', rows: [] } : null) } as never;
    const foreign = { read: async () => answered({ v: 1, at: '', rows: [{ backend: 'bitbucket', repo: 'ws/portal', number: 31, at: '2026-11-27T08:30:00Z' }] }) } as never;
    const both = await storeReadTimesOf(host('bitbucket'), index, foreign)();
    expect(both.index).toBe('2026-11-28T10:05:00Z');
    expect([...both.foreign!]).toEqual([['ws/portal#31', '2026-11-27T08:30:00Z']]);
    const other = await storeReadTimesOf(host('github'), index, foreign)();
    expect(other.index).toBeUndefined();
    expect(other.foreign!.size).toBe(0);
    expect(await storeReadTimesOf(host(null), index, foreign)()).toEqual({});
    expect(await storeReadTimesOf(host('bitbucket'), { read: async () => failed() } as never, { read: async () => failed() } as never)()).toEqual({});
  });

  it('names the live plans\' foreign PRs on origin/<main>, and null where the plans cannot be read', async () => {
    const asked: string[] = [];
    const record = planRecord({ phase: 'approved', slices: [{ name: 's', branches: [{ branch: 'feature/p', deferred: false, deferredReason: '', claimed: '', waitsOn: [], line: '- `feature/p` — x → ws/portal#31' }] }] });
    const plans = (listOk: boolean) => (ref: string, planDir: string): PlanStore => {
      asked.push(`${ref} ${planDir}`);
      return { listPlans: async () => (listOk ? answered(['a.md']) : failed()), readPlans: async () => answered([record]) } as unknown as PlanStore;
    };
    const ports = (listOk: boolean) => ({
      scripts: { config: async (key: string, fallback: string) => answered(key === 'Main branch' ? 'trunk' : fallback) },
      refs: { defaultBranch: async () => answered('main'), resolve: async () => failed(), remoteUrl: async () => answered('git@bitbucket.org:acme/repo.git') },
      plans: plans(listOk),
    }) as never;
    expect(await namedForeignPrsOf(ports(true))()).toEqual([{ repo: 'ws/portal', number: 31 }]);
    expect(asked).toEqual(['origin/trunk docs/plans/']);
    expect(await namedForeignPrsOf(ports(false))()).toBeNull();
  });

  it('answers its held list again while the origin/<main> tip holds, and reads the plans once the tip moves', async () => {
    let reads = 0;
    let tip = 'a'.repeat(40);
    const record = planRecord({ phase: 'approved', slices: [{ name: 's', branches: [{ branch: 'feature/p', deferred: false, deferredReason: '', claimed: '', waitsOn: [], line: '- `feature/p` — x → ws/portal#31' }] }] });
    const read = namedForeignPrsOf({
      scripts: { config: async (_key: string, fallback: string) => answered(fallback) },
      refs: { defaultBranch: async () => answered('main'), resolve: async () => answered(tip), remoteUrl: async () => answered('git@bitbucket.org:acme/repo.git') },
      plans: () => ({ listPlans: async () => { reads += 1; return answered(['a.md']); }, readPlans: async () => answered([record]) }) as unknown as PlanStore,
    } as never);
    expect(await read()).toEqual([{ repo: 'ws/portal', number: 31 }]);
    expect(await read()).toEqual([{ repo: 'ws/portal', number: 31 }]);
    expect(reads).toBe(1);
    tip = 'b'.repeat(40);
    await read();
    expect(reads).toBe(2);
  });

  it('answers the recorded own-repository numbers of a record pushed to origin/<main> on the first read after the tip moves, with no fetch', async () => {
    let tip = 'a'.repeat(40);
    let line = '- `feature/p` — x';
    const asked: string[] = [];
    const read = recordedPrNumbersOf({
      scripts: { config: async (_key: string, fallback: string) => answered(fallback) },
      refs: { defaultBranch: async () => answered('main'), resolve: async (ref: string) => { asked.push(ref); return answered(tip); }, remoteUrl: async () => answered('git@bitbucket.org:acme/repo.git') },
      plans: () => ({
        listPlans: async () => answered(['a.md']),
        readPlans: async () => answered([planRecord({ phase: 'approved', slices: [{ name: 's', branches: [{ branch: 'feature/p', deferred: false, deferredReason: '', claimed: '', waitsOn: [], line }] }] })]),
      }) as unknown as PlanStore,
    } as never);
    expect(await read()).toEqual([]);
    line = '- `feature/p` — x → #77 → ws/portal#31';
    tip = 'b'.repeat(40);
    expect(await read()).toEqual([77]);
    expect(asked).toEqual(['origin/main', 'origin/main']);
  });

  it('answers null for the recorded numbers where the plans cannot be read', async () => {
    const read = recordedPrNumbersOf({
      scripts: { config: async (_key: string, fallback: string) => answered(fallback) },
      refs: { defaultBranch: async () => answered('main'), resolve: async () => answered(''), remoteUrl: async () => failed() },
      plans: () => ({ listPlans: async () => failed(), readPlans: async () => answered([]) }) as unknown as PlanStore,
    } as never);
    expect(await read()).toBeNull();
  });
});
