import { describe, expect, it } from 'vitest';
import { refsFixture } from '@plot-pm/domain/adapters/refs/refs-fixture';
import type { PortResult, Refs } from '@plot-pm/domain';
import { recordCommitMemo } from '../../src/server/record-commit-memo.js';

const PLANS = ['docs/plans/a.md', 'docs/plans/b.md'];

/** A fixture Refs whose `origin/main` the test moves, counting each `recordCommit` call per file. */
const counting = (answer: (file: string) => PortResult<string | null> = () => ({ ok: true, value: 'd'.repeat(40) })) => {
  const shas: Record<string, string> = { 'origin/main^{commit}': 'a'.repeat(40), 'refs/remotes/origin/plot/state^{commit}': 'c'.repeat(40) };
  const asked = new Map<string, number>();
  const resolved = new Map<string, number>();
  const base = refsFixture({ branches: ['main'] });
  const refs: Refs = {
    ...base,
    resolve: async (name) => (resolved.set(name, (resolved.get(name) ?? 0) + 1), shas[name] === undefined ? { ok: false, why: 'failed' } : { ok: true, value: shas[name]! }),
    recordCommit: async (file) => {
      asked.set(file, (asked.get(file) ?? 0) + 1);
      return answer(file);
    },
  };
  return { refs, asked, resolved, move: (sha: string) => void (shas['origin/main^{commit}'] = sha) };
};

const buildOnce = async (memo: ReturnType<typeof recordCommitMemo>, refs: Refs) => {
  await memo.build(refs, 'main');
  for (const file of PLANS) await memo.recordCommit(refs, file, 'Delivered', 'origin/main');
};

describe('the record-commit memo', () => {
  it('asks Refs.recordCommit once per plan across three builds at one SHA', async () => {
    const { refs, asked } = counting();
    const memo = recordCommitMemo();
    for (let i = 0; i < 3; i += 1) await buildOnce(memo, refs);
    expect(Object.fromEntries(asked)).toEqual({ 'docs/plans/a.md': 1, 'docs/plans/b.md': 1 });
  });

  it('asks again after origin/main moves', async () => {
    const { refs, asked, move } = counting();
    const memo = recordCommitMemo();
    await buildOnce(memo, refs);
    move('b'.repeat(40));
    await buildOnce(memo, refs);
    expect(Object.fromEntries(asked)).toEqual({ 'docs/plans/a.md': 2, 'docs/plans/b.md': 2 });
  });

  it('stores no failed answer', async () => {
    const { refs, asked } = counting((file) => (file === 'docs/plans/a.md' ? { ok: false, why: 'failed' } : { ok: true, value: null }));
    const memo = recordCommitMemo();
    await buildOnce(memo, refs);
    await buildOnce(memo, refs);
    expect(Object.fromEntries(asked)).toEqual({ 'docs/plans/a.md': 2, 'docs/plans/b.md': 1 });
    expect(await memo.recordCommit(refs, 'docs/plans/b.md', 'Delivered', 'origin/main')).toEqual({ ok: true, value: null });
  });

  it('resolves each ref once per build, and origin/main not at all where the build is given its commit', async () => {
    const { refs, resolved } = counting();
    const memo = recordCommitMemo();
    await memo.build(refs, 'main', 'a'.repeat(40));
    for (const file of PLANS) {
      await memo.recordCommit(refs, file, 'Delivered', 'origin/main');
      await memo.recordCommit(refs, file, 'Delivered', 'refs/remotes/origin/plot/state');
    }
    expect(Object.fromEntries(resolved)).toEqual({ 'refs/remotes/origin/plot/state^{commit}': 1 });
  });

  it('holds nothing while origin/main cannot be read', async () => {
    const { refs, asked, move } = counting();
    move('');
    const memo = recordCommitMemo();
    await buildOnce(memo, refs);
    await buildOnce(memo, refs);
    expect(asked.get('docs/plans/a.md')).toBe(2);
  });
});
