import { describe, expect, it } from 'vitest';
import type { UnsettledReading } from '../src/rules/settled-past.js';
import { STACK_DEPTH, stackLineVerdict, stackVerdict } from '../src/rules/stack-verdict.js';

const SET = ['docs/plans/', '.plot/briefs/', 'skills/plot/scripts/board/board-server.mjs'];
const BUNDLE = ['skills/plot/scripts/board/board-server.mjs'];
const PLAN = ['docs/plans/x.md', '.plot/briefs/x.md'];
const line = (...commits: [string, readonly string[] | 'unknown'][]): UnsettledReading => ({
  headSha: commits[0]?.[0] ?? 'h',
  commits: commits.map(([sha, files]) => ({ sha, files })),
});
const CODE = 'c'.repeat(40);

describe('stackVerdict', () => {
  it('admits a disjoint PR onto one code commit and two bookkeeping commits', () => {
    const past = line(['b2', PLAN], ['b1', BUNDLE], [CODE, ['packages/domain/src/a.ts', 'docs/plans/a.md']]);
    expect(stackVerdict(past, ['packages/board/src/b.ts'], [], SET)).toEqual({ verdict: 'admit', commit: CODE });
  });

  it('answers stack-full for two code commits', () => {
    const past = line(['m2', ['packages/a.ts']], ['m1', ['packages/b.ts']]);
    expect(STACK_DEPTH).toBe(1);
    expect(stackVerdict(past, ['packages/c.ts'], [], SET)).toMatchObject({ verdict: 'stack-full', counted: 2 });
  });

  it('answers stack-full for more than five unsettled commits with one code commit', () => {
    const past = line(['6', PLAN], ['5', PLAN], ['4', PLAN], ['3', PLAN], ['2', PLAN], [CODE, ['packages/a.ts']]);
    expect(stackVerdict(past, ['packages/c.ts'], [], SET)).toMatchObject({ verdict: 'stack-full', commits: 6 });
  });

  it('answers paths-overlap naming the shared path and the commit', () => {
    const past = line(['b1', PLAN], [CODE, ['packages/a.ts', 'packages/b.ts']]);
    expect(stackVerdict(past, ['packages/b.ts', 'packages/z.ts'], [], SET)).toEqual({ verdict: 'paths-overlap', paths: ['packages/b.ts'], commit: CODE });
  });

  it('answers paths-overlap for a merge-tree that is not clean', () => {
    const past = line([CODE, ['packages/a.ts']]);
    expect(stackVerdict(past, ['packages/z.ts'], ['packages/y.ts'], SET)).toEqual({ verdict: 'paths-overlap', paths: ['packages/y.ts'], commit: CODE });
  });

  it('answers merge-in-flight for an unread line, an unread PR diff and an unread merge-tree', () => {
    const past = line([CODE, ['packages/a.ts']]);
    expect(stackVerdict('unread', ['packages/z.ts'], [], SET)).toEqual({ verdict: 'merge-in-flight', unread: 'line' });
    expect(stackVerdict(past, 'unread', [], SET)).toEqual({ verdict: 'merge-in-flight', unread: 'pr-paths' });
    expect(stackVerdict(past, ['packages/z.ts'], 'unread', SET)).toEqual({ verdict: 'merge-in-flight', unread: 'merge-tree' });
  });

  it('answers merge-in-flight for an unread commit diff, an empty set and a line not ending at its head', () => {
    expect(stackVerdict(line(['b1', 'unknown'], [CODE, ['packages/a.ts']]), ['packages/z.ts'], [], SET)).toMatchObject({ verdict: 'merge-in-flight' });
    expect(stackVerdict(line([CODE, ['packages/a.ts']]), ['packages/z.ts'], [], [])).toMatchObject({ verdict: 'merge-in-flight' });
    expect(stackVerdict({ headSha: 'other', commits: [{ sha: CODE, files: ['packages/a.ts'] }] }, ['packages/z.ts'], [], SET)).toMatchObject({ verdict: 'merge-in-flight' });
    expect(stackLineVerdict({ headSha: 'other', commits: [] }, SET)).toEqual({ verdict: 'merge-in-flight', unread: 'line' });
  });

  it('answers settled for bundle and plan commits alone, whatever the PR readings', () => {
    const past = line(['b2', BUNDLE], ['b1', PLAN]);
    expect(stackVerdict(past, 'unread', 'unread', SET)).toEqual({ verdict: 'settled' });
    expect(stackLineVerdict(past, SET)).toEqual({ verdict: 'settled' });
  });

  it('does not count a plan-only PR merge', () => {
    const past = line(['m2', ['docs/plans/2026-12-10-x.md']], [CODE, ['packages/a.ts']]);
    expect(stackVerdict(past, ['packages/z.ts'], [], SET)).toEqual({ verdict: 'admit', commit: CODE });
  });

  it('asks for the PR readings only where one code commit lies below', () => {
    expect(stackLineVerdict(line([CODE, ['packages/a.ts']]), SET)).toEqual({ verdict: 'needs-pr', counted: { sha: CODE, files: ['packages/a.ts'] } });
    expect(stackLineVerdict(line(['m2', ['packages/a.ts']], ['m1', ['packages/b.ts']]), SET)).toMatchObject({ verdict: 'stack-full' });
  });
});
