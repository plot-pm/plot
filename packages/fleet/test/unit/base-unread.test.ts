// A Bitbucket slice row carries its base, so the fleet's review and fixer act
// on it; a row with no base is dropped as `base-unread`, and each pass says so
// in one `fleetd.log` line.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fleetScopeRow } from '@plot-pm/domain';
import { prIndexFile } from '@plot-pm/domain/adapters';
import { runLogFixture } from '@plot-pm/domain/adapters/run-log/run-log-fixture';
import { PR_INDEX_VERSION, type PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Host } from '@plot-pm/domain/ports/host';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import { bitbucketRichRow } from '@plot-pm/domain/rules/bitbucket-pr-row';
import type { PrRecord } from '@plot-pm/domain/rules/pr-maps';
import { removeTree } from '../rm-tree.ts';
import { baseUnreadLine, declaredOnce, readFixerPass } from '../../src/shared/auto-fixer.ts';
import { readReviewOwners, readReviewPass } from '../../src/shared/auto-review.ts';
import { storeRow } from '../../src/shared/pr-refresh.ts';

const HEAD = 'a'.repeat(40);
const NOW = 5_000_000_000;

const row = (number: number, over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number,
  head: `feature/x-${String(number)}`,
  base: 'main',
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: 'u',
  headSha: HEAD,
  ...over,
});

const bare = (number: number): PrIndexRow => {
  const { base: _base, ...rest } = row(number);
  return rest;
};

describe('a Bitbucket slice row as the store holds it', () => {
  it('is in scope for the fleet where it targets the default branch', () => {
    const listed = bitbucketRichRow({
      id: 77,
      title: 'Slice',
      state: 'OPEN',
      source: { branch: { name: 'bug/a-slice' }, commit: { hash: HEAD } },
      destination: { branch: { name: 'main' } },
      links: { html: { href: 'https://bitbucket.org/w/r/pull-requests/77' } },
    });
    const stored = storeRow(listed as unknown as PrRecord, undefined, NOW);
    expect(stored.base).toBe('main');
    expect(fleetScopeRow(stored, 'main')).toBeNull();
  });
});

describe('baseUnreadLine', () => {
  it('says nothing where every row carries a base', () => {
    expect(baseUnreadLine('review', [row(1), row(2)], 'main')).toBeNull();
  });

  it('counts the rows with no base in one line', () => {
    expect(baseUnreadLine('fixer', [row(1), bare(2), bare(3)], 'main')).toBe(
      'auto-fixer: 2 of 3 open PRs dropped as base-unread (the row carries no base); asking again next pass',
    );
  });

  it('counts every row where the default branch name is unread', () => {
    expect(baseUnreadLine('review', [row(1), row(2)], undefined)).toBe(
      'auto-review: 2 of 2 open PRs dropped as base-unread (the default branch name is unread); asking again next pass',
    );
  });

  it('counts no row that another scope reason drops first', () => {
    expect(baseUnreadLine('review', [{ ...bare(1), draft: true }], 'main')).toBeNull();
  });
});

describe('the review pass reads the registry once per pass', () => {
  it('asks declared once for five in-scope rows, and git log once per row', async () => {
    const declared = vi.fn(async () => ({ ok: true as const, value: [] }));
    const commitSubjects = vi.fn(async () => ({ ok: true as const, value: [] }));
    const owners = await readReviewOwners(
      [1, 2, 3, 4, 5].map((n) => row(n)),
      { defaultBranchName: 'main' } as unknown as Parameters<typeof readReviewOwners>[1],
      {
        trees: { forBranch: async () => ({ ok: true as const, value: null }) },
        agents: { declared },
        refs: { commitSubjects },
        attempts: { read: async () => ({ ok: true as const, value: 'none' as const }) },
      } as unknown as Parameters<typeof readReviewOwners>[2],
    );
    expect(owners.size).toBe(5);
    expect(declared).toHaveBeenCalledTimes(1);
    expect(commitSubjects).toHaveBeenCalledTimes(5);
  });

  it('shares one declared answer through declaredOnce', async () => {
    const declared = vi.fn(async () => ({ ok: true as const, value: [] }));
    const once = declaredOnce({ declared });
    await once.declared();
    await once.declared();
    expect(declared).toHaveBeenCalledTimes(1);
  });
});

describe('the review and fixer passes log base-unread rows once per pass', () => {
  const ENV = 'PLOT_PR_INDEX_HOME';
  let root: string;
  let saved: string | undefined;
  let logged: string[];
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'base-unread-'));
    saved = process.env[ENV];
    process.env[ENV] = path.join(root, 'index');
    logged = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    if (saved === undefined) delete process.env[ENV];
    else process.env[ENV] = saved;
    removeTree(root);
  });

  const opts = () => ({
    repoRoot: root,
    scriptsDir: root,
    runLog: runLogFixture(),
    stateHome: { home: root as never },
    hostAdapter: { backend: async () => ({ ok: true as const, value: 'bitbucket' }) } as unknown as Host,
    refs: { defaultBranch: async () => ({ ok: true as const, value: 'main' }) } as unknown as Refs,
    scripts: { config: async (_key: string, fallback: string) => ({ ok: true as const, value: fallback }) } as unknown as Scripts,
  });

  const writeIndex = async (rows: PrIndexRow[]): Promise<void> => {
    const at = new Date(NOW).toISOString();
    const written = await prIndexFile({ cwd: root }).write('bitbucket', {
      v: PR_INDEX_VERSION,
      connector: 'bitbucket',
      watermark: null,
      complete: true,
      at,
      rows: rows.map((one) => ({ ...one, updatedAt: at })),
    } as never);
    expect(written.ok).toBe(true);
  };

  const unreadLines = (): string[] => logged.filter((line) => line.includes('base-unread'));

  it('the review pass logs one line for the rows with no base', async () => {
    await writeIndex([row(1), bare(2), bare(3)]);
    expect(await readReviewPass(opts() as never, NOW)).not.toBeNull();
    expect(unreadLines()).toEqual(['auto-review: 2 of 3 open PRs dropped as base-unread (the row carries no base); asking again next pass']);
  });

  it('the fixer pass logs one line for the rows with no base', async () => {
    await writeIndex([row(1), bare(2), bare(3)]);
    expect(await readFixerPass(opts() as never, NOW)).not.toBeNull();
    expect(unreadLines()).toEqual(['auto-fixer: 2 of 3 open PRs dropped as base-unread (the row carries no base); asking again next pass']);
  });

  it('neither pass logs where every row carries a base', async () => {
    await writeIndex([row(1), row(2)]);
    await readReviewPass(opts() as never, NOW);
    await readFixerPass(opts() as never, NOW);
    expect(unreadLines()).toEqual([]);
  });
});
