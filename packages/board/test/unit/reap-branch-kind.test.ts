import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answered, failed } from '@plot-pm/domain';
import type { Host, HostRefusal, Trees } from '@plot-pm/domain';
import { runBranchKind, runClaimKind, type Context } from '../../src/server/entry/reap.ts';

/**
 * What the branch kind keeps when the host's merge answer is degraded rather
 * than genuinely "not merged" — an `unknown` answer, or a failed call whose
 * refusal names why. Neither case may read as "unlanded work": that reason is
 * reserved for a host that affirmatively found no merged PR.
 */

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'reap-branch-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const hostAnswering = (prMerged: Host['prMerged'], lastRefusal: () => HostRefusal | null = () => null): Host =>
  ({ prMerged, prMergedHeads: async () => answered([]), lastRefusal }) as unknown as Host;

const ctxFor = (host: Host): Context =>
  ({
    repoRoot: root,
    invokedFrom: root,
    scriptDir: '/nowhere',
    refs: {
      listBranches: async () => answered(['feature/x']),
      contains: async () => answered('no'),
      resolve: async () => failed(),
      commitSubjects: async () => answered([]),
    },
    host,
    scripts: { config: async () => answered('') },
    trees: { list: async () => answered([]), deleteBranch: async () => answered(undefined) } as unknown as Trees,
    processes: {},
    fetch: async () => undefined,
  }) as unknown as Context;

const reapArgs = { dryRun: true, yes: false, max: 0, sweepTemp: false };
const dryRunMode = { kind: 'dry-run' as const };

const reapOutput = async (ctx: Context): Promise<string> => {
  const lines: string[] = [];
  await runBranchKind(ctx, reapArgs, dryRunMode, 'main', (s) => lines.push(s));
  return lines.join('');
};

describe('runBranchKind — a degraded host answer is never "unlanded work"', () => {
  it('keeps a branch the host answered unknown, naming the host as why', async () => {
    const out = await reapOutput(ctxFor(hostAnswering(async () => answered('unknown'))));

    expect(out).toContain('keep');
    expect(out).toContain('the host could not answer');
    expect(out).not.toMatch(/unlanded work/);
  });

  it('keeps a branch whose host call failed with kind "throttled", naming the rate limit', async () => {
    const out = await reapOutput(
      ctxFor(hostAnswering(async () => failed(), () => ({ kind: 'throttled', said: 'rate limit exceeded' }))),
    );

    expect(out).toContain('keep');
    expect(out).toContain('the host could not answer, rate-limited');
    expect(out).not.toMatch(/unlanded work/);
  });

  it('keeps a branch whose host call failed with kind "secondary" as rate-limited too', async () => {
    const out = await reapOutput(
      ctxFor(hostAnswering(async () => failed(), () => ({ kind: 'secondary', said: 'secondary rate limit' }))),
    );

    expect(out).toContain('the host could not answer, rate-limited');
  });

  it('keeps a branch whose host call failed with kind "failed" as an unknown answer', async () => {
    const out = await reapOutput(
      ctxFor(hostAnswering(async () => failed(), () => ({ kind: 'failed', said: 'dial tcp: connection refused' }))),
    );

    expect(out).toContain('the host could not answer');
    expect(out).not.toContain('rate-limited');
    expect(out).not.toMatch(/unlanded work/);
  });

  it('still reports a genuine not-merged answer as unlanded work', async () => {
    const out = await reapOutput(ctxFor(hostAnswering(async () => answered('not-merged'))));

    expect(out).toContain('keep');
    expect(out).toMatch(/unlanded work/);
  });
});

describe('runBranchKind — a tip that could not be read', () => {
  // `ctxFor` answers `refs.resolve` with `failed()`; the host answers merged.
  const merged = () => ctxFor(hostAnswering(async () => answered('merged')));

  it('keeps the row in a dry run as tip-unread and records nothing', async () => {
    const lines: string[] = [];
    const out = await runBranchKind(merged(), reapArgs, dryRunMode, 'main', (s) => lines.push(s));

    expect(lines.join('')).toContain('the tip could not be read — tip-unread; check git rev-parse feature/x');
    expect(out.rows).toEqual([]);
    expect(out.swept).toBe(0);
    expect(out.kept).toBe(1);
  });

  it('keeps a recorded row at --yes as tip-unread and names the check', async () => {
    const lines: string[] = [];
    const index = new Map([
      ['branch:feature/x', { kind: 'branch' as const, identity: 'feature/x', tipSha: 'abc1234', reason: 'pr merged' }],
    ]);
    const out = await runBranchKind(
      merged(),
      { ...reapArgs, dryRun: false, yes: true },
      { kind: 'act-recorded', index },
      'main',
      (s) => lines.push(s),
    );

    expect(lines.join('')).toContain('the tip could not be read — tip-unread; check git rev-parse feature/x');
    expect(out.deleted).toBe(0);
    expect(out.swept).toBe(0);
  });
});

describe('runClaimKind — a tip that could not be read', () => {
  const claimCtx = (): Context => {
    const ctx = ctxFor(hostAnswering(async () => answered('merged'))) as unknown as Record<string, unknown>;
    return {
      ...ctx,
      refs: {
        listBranches: async () => answered(['feature/x']),
        contains: async () => answered('no'),
        resolve: async () => failed(),
        commitSubjects: async () => answered([{ subject: 'plot: claim feature/x', tree: 't1', parentTree: 't1' }]),
      },
      plans: {
        readPlans: async (files: readonly string[]) =>
          answered(files.map((file) => ({ file, slices: [{ branches: [{ branch: 'feature/x', deferred: true }] }] }))),
      },
    } as unknown as Context;
  };

  const claimRun = async (args: typeof reapArgs, mode: Parameters<typeof runClaimKind>[2]) => {
    const planDir = path.join(root, 'plans');
    mkdirSync(planDir, { recursive: true });
    writeFileSync(path.join(planDir, 'p.md'), '- feature/x <!-- deferred: later -->\n');
    const lines: string[] = [];
    const out = await runClaimKind(claimCtx(), args, mode, 'main', planDir, path.join(root, 'active'), (s) =>
      lines.push(s),
    );
    return { out, text: lines.join('') };
  };

  it('keeps the claim in a dry run as tip-unread and records nothing', async () => {
    const { out, text } = await claimRun(reapArgs, dryRunMode);

    expect(text).toContain('the tip could not be read — tip-unread; check git rev-parse feature/x');
    expect(out.rows).toEqual([]);
    expect(out.swept).toBe(0);
    expect(out.kept).toBe(1);
  });

  it('keeps a recorded claim at --yes as tip-unread', async () => {
    const index = new Map([
      ['claim:feature/x', { kind: 'claim' as const, identity: 'feature/x', tipSha: 'abc1234', reason: 'abandoned' }],
    ]);
    const { out, text } = await claimRun({ ...reapArgs, dryRun: false, yes: true }, { kind: 'act-recorded', index });

    expect(text).toContain('the tip could not be read — tip-unread; check git rev-parse feature/x');
    expect(out.deleted).toBe(0);
  });
});
