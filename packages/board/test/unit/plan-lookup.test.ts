import { describe, expect, it } from 'vitest';
import type { PlanStore, PortResult } from '@plot-pm/domain';
import type { Refs } from '@plot-pm/domain/ports/refs';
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
  const STATUS = (base: string) => `# P\n\n## Status\n\n- **State:** Approved\n${base === '' ? '' : `- **Base:** ${base}\n`}`;
  /**
   * Refs where `held` names the refs holding the plan file, `contained` the
   * tips main contains, `texts` the plan text per ref, and `present` the
   * branches whose `origin/` ref exists.
   */
  const refsOver = (
    held: readonly string[],
    tips: readonly string[],
    contained: readonly string[] = [],
    texts: Record<string, string> = {},
    present: readonly string[] = [],
  ): Refs =>
    ({
      defaultBranch: async () => answered('main'),
      fileExistsSync: (ref: string) => answered(held.includes(ref)),
      branchTips: async () => answered(tips.map((branch) => ({ branch, sha: `sha-${branch}` }))),
      contains: async (sha: string) => answered(contained.some((b) => `sha-${b}` === sha) ? ('yes' as const) : ('no' as const)),
      showFile: async (ref: string) =>
        texts[ref] !== undefined ? answered(texts[ref]) : held.includes(ref) ? answered(STATUS('')) : ({ ok: false, why: 'failed' } as const),
      remoteHead: async (branch: string) => answered(present.includes(branch) ? ('present' as const) : ('absent' as const)),
    }) as unknown as Refs;
  const storeWith = (sprint: string) =>
    ({ readPlans: async () => answered([{ file: FILE, sprint }]) }) as unknown as PlanStore;

  it('answers the default branch as home and base for a plan origin/main holds', async () => {
    expect(await planBaseFor(refsOver(['origin/main', 'origin/sprint/s'], ['sprint/s']), storeWith('s'), FILE)).toEqual({ kind: 'based', home: '', base: '', declared: false });
  });

  it('answers the sprint branch that alone holds the plan', async () => {
    expect(await planBaseFor(refsOver(['origin/sprint/s'], ['sprint/a', 'sprint/s']), storeWith('s'), FILE)).toEqual({ kind: 'based', home: 'sprint/s', base: 'sprint/s', declared: false });
  });

  it('skips a sprint branch main already contains', async () => {
    expect(await planBaseFor(refsOver(['origin/main', 'origin/sprint/old'], ['sprint/old'], ['sprint/old']), storeWith('old'), FILE)).toEqual({ kind: 'based', home: '', base: '', declared: false });
  });

  it('answers the declared base and keeps the default branch as home for a main-held plan with Base:', async () => {
    const refs = refsOver(['origin/main'], [], [], { 'origin/main': STATUS('integration/x') }, ['integration/x']);
    expect(await planBaseFor(refs, storeWith(''), FILE)).toEqual({ kind: 'based', home: '', base: 'integration/x', declared: true });
  });

  it('holds as base-unreadable, never the default branch, where the declared base is absent', async () => {
    const refs = refsOver(['origin/main'], [], [], { 'origin/main': STATUS('integration/x') });
    expect(await planBaseFor(refs, storeWith(''), FILE)).toEqual({ kind: 'held', home: '', reason: 'base-unreadable', declared: 'integration/x' });
  });

  it('answers unread, not the default branch, where the default branch does not read', async () => {
    const refs = { ...refsOver(['origin/main'], []), defaultBranch: async () => ({ ok: false, why: 'failed' }) } as unknown as Refs;
    expect(await planBaseFor(refs, storeWith(''), FILE)).toMatchObject({ kind: 'unread' });
  });

  it('answers unread where the default branch resolves to an empty name', async () => {
    const refs = { ...refsOver(['origin/main'], []), defaultBranch: async () => answered('') } as unknown as Refs;
    expect(await planBaseFor(refs, storeWith(''), FILE)).toMatchObject({ kind: 'unread' });
  });

  it('answers unread where whether origin/main holds the plan file does not read', async () => {
    const refs = { ...refsOver(['origin/main'], []), fileExistsSync: () => ({ ok: false, why: 'failed' }) } as unknown as Refs;
    expect(await planBaseFor(refs, storeWith(''), FILE)).toMatchObject({ kind: 'unread' });
  });

  it('answers unread where the plan file does not read on its home', async () => {
    const refs = { ...refsOver(['origin/main'], []), showFile: async () => ({ ok: false, why: 'failed' }) } as unknown as Refs;
    expect(await planBaseFor(refs, storeWith(''), FILE)).toMatchObject({ kind: 'unread' });
  });
});
