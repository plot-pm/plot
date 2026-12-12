import { describe, expect, it } from 'vitest';
import type { PlanStore, PortResult } from '@plot-pm/domain';
import { findPlanForBranch, planBaseFor } from '../../src/server/entry/plan-lookup.ts';

const answered = <T>(value: T): PortResult<T> => ({ ok: true, value });

/** An in-memory store that records which files it was asked to parse. */
const storeOver = (files: Record<string, string>, parsed: string[][]): PlanStore =>
  ({
    listDir: async (dir: string) =>
      answered(Object.keys(files).filter((f) => f.startsWith(dir)).map((f) => f.slice(dir.length))),
    readText: async (file: string) => answered(files[file] ?? null),
    readPlans: async (paths: readonly string[]) => {
      parsed.push([...paths]);
      return answered(
        paths.map((file) => ({
          file,
          slices: [{ name: 'Fix', branches: [...files[file].matchAll(/^- `([^`]+)`/gm)].map((m) => ({ branch: m[1] })) }],
        })),
      );
    },
  }) as unknown as PlanStore;

/** {@link storeOver}, with `call` answering `failed` instead. */
const failingStore = (files: Record<string, string>, call: 'listDir' | 'readPlans'): PlanStore =>
  ({ ...storeOver(files, []), [call]: async () => ({ ok: false, why: 'failed', reason: `${call} broke` }) }) as PlanStore;

describe('findPlanForBranch', () => {
  it('parses only the plans that contain the branch name, and answers the one that names it', async () => {
    const parsed: string[][] = [];
    const store = storeOver(
      {
        'docs/plans/a.md': '- `bug/other` — x\n',
        'docs/plans/b.md': '- `bug/foo` — y\n',
        'docs/plans/notes.txt': 'bug/foo\n',
      },
      parsed,
    );

    expect(await findPlanForBranch(store, 'docs/plans/', 'bug/foo')).toEqual({
      kind: 'found',
      plan: { file: 'docs/plans/b.md', sliceName: 'Fix' },
    });
    expect(parsed).toEqual([['docs/plans/b.md']]);
  });

  it('answers none when a plan mentions the branch but no slice names it', async () => {
    const store = storeOver({ 'docs/plans/a.md': 'Mentions bug/foo in prose.\n' }, []);
    expect(await findPlanForBranch(store, 'docs/plans/', 'bug/foo')).toEqual({ kind: 'none' });
  });

  it('answers none, not unread, when the listed plans name other branches only', async () => {
    const store = storeOver({ 'docs/plans/a.md': '- `bug/other` — x\n', 'docs/plans/b.md': '- `bug/foo-two` — y\n' }, []);
    expect(await findPlanForBranch(store, 'docs/plans/', 'bug/foo')).toEqual({ kind: 'none' });
  });

  it('answers unread when the plan directory cannot be listed', async () => {
    const store = failingStore({ 'docs/plans/b.md': '- `bug/foo` — y\n' }, 'listDir');
    expect(await findPlanForBranch(store, 'docs/plans/', 'bug/foo')).toMatchObject({ kind: 'unread' });
  });

  it('answers unread when the candidate plans cannot be parsed', async () => {
    const store = failingStore({ 'docs/plans/b.md': '- `bug/foo` — y\n' }, 'readPlans');
    expect(await findPlanForBranch(store, 'docs/plans/', 'bug/foo')).toMatchObject({ kind: 'unread' });
  });
});

describe('planBaseFor', () => {
  const FILE = 'docs/plans/p.md';
  /** Refs where `held` names the refs holding the plan file and `contained` the tips main contains. */
  const refsOver = (held: readonly string[], tips: readonly string[], contained: readonly string[] = []) => ({
    defaultBranch: async () => answered('main'),
    fileExistsSync: (ref: string) => answered(held.includes(ref)),
    branchTips: async () => answered(tips.map((branch) => ({ branch, sha: `sha-${branch}` }))),
    contains: async (sha: string) => answered(contained.some((b) => `sha-${b}` === sha) ? ('yes' as const) : ('no' as const)),
  });
  const storeWith = (sprint: string) =>
    ({ readPlans: async () => answered([{ file: FILE, sprint }]) }) as unknown as PlanStore;

  it('answers the default branch for a plan origin/main holds', async () => {
    expect(await planBaseFor(refsOver(['origin/main', 'origin/sprint/s'], ['sprint/s']), storeWith('s'), FILE)).toBe('');
  });

  it('answers the sprint branch that alone holds the plan', async () => {
    expect(await planBaseFor(refsOver(['origin/sprint/s'], ['sprint/a', 'sprint/s']), storeWith('s'), FILE)).toBe('sprint/s');
  });

  it('skips a sprint branch main already contains', async () => {
    expect(await planBaseFor(refsOver(['origin/sprint/old'], ['sprint/old'], ['sprint/old']), storeWith('old'), FILE)).toBe('');
  });
});
