import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { prIndexFile } from '@plot-pm/domain/adapters';
import { foreignPrIndexFile } from '@plot-pm/domain/adapters/foreign-pr-index/foreign-pr-index-file';
import { answered, failed } from '@plot-pm/domain';
import type { Host } from '@plot-pm/domain/ports/host';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import type { CrossRepoReference } from '@plot-pm/domain/rules/cross-repo-reference';

import { FOREIGN_PR_STORE_REFRESH_MS, foreignPrWorld, refreshForeignPrStore } from '../../src/shared/foreign-pr-refresh.ts';
import { freshPrState, refreshPrs, type PrWorld } from '../../src/shared/pr-refresh.ts';
import { removeTree as rmTree } from '../rm-tree.ts';
import { withSaidListing } from './listing-over-said.ts';

const T0 = Date.parse('2026-11-28T10:00:00Z');
const PORTAL: CrossRepoReference = { repo: 'ws/portal', number: 31 };
const API: CrossRepoReference = { repo: 'ws/api', number: 5 };

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-foreign-refresh-'));
  process.env.PLOT_PR_INDEX_HOME = home;
});
afterEach(() => {
  delete process.env.PLOT_PR_INDEX_HOME;
  rmTree(home);
});

/** A host that answers `merged` numbers MERGED, `failing` with a failure, and any other with an OPEN PR. */
const hostOf = (merged: number[], asked: string[], failing = false): Host => ({
  backend: async () => answered('bitbucket'),
  prState: async (ref: string | number, opts?: { repo?: string }) => {
    asked.push(`${opts?.repo}#${ref}`);
    if (failing) return failed();
    return answered({ number: Number(ref), state: merged.includes(Number(ref)) ? 'MERGED' : 'OPEN' } as never);
  },
}) as unknown as Host;

const direct = <T,>(call: () => Promise<T>): Promise<T> => call();

describe('refreshForeignPrStore', () => {
  it('stores a named PR its host answers MERGED, and asks nothing for it on the next pass', async () => {
    const asked: string[] = [];
    const world = foreignPrWorld(foreignPrIndexFile({ home }), async () => [PORTAL, API]);
    expect(await refreshForeignPrStore(world, hostOf([31], asked), 'bitbucket', direct, T0)).toBe(2);
    const held = await foreignPrIndexFile({ home }).read();
    expect(held.ok && held.value?.rows).toEqual([{ backend: 'bitbucket', repo: 'ws/portal', number: 31, at: new Date(T0).toISOString() }]);
    asked.length = 0;
    expect(await refreshForeignPrStore(world, hostOf([31], asked), 'bitbucket', direct, T0 + FOREIGN_PR_STORE_REFRESH_MS)).toBe(1);
    expect(asked).toEqual(['ws/api#5']);
  });

  it('runs at most once per interval', async () => {
    const asked: string[] = [];
    const world = foreignPrWorld(foreignPrIndexFile({ home }), async () => [PORTAL]);
    await refreshForeignPrStore(world, hostOf([], asked), 'bitbucket', direct, T0);
    expect(await refreshForeignPrStore(world, hostOf([], asked), 'bitbucket', direct, T0 + 1)).toBe(0);
    expect(asked).toEqual(['ws/portal#31']);
  });

  it('writes nothing where the host fails, the plans cannot be read, or the backend is unread', async () => {
    const asked: string[] = [];
    await refreshForeignPrStore(foreignPrWorld(foreignPrIndexFile({ home }), async () => [PORTAL]), hostOf([], asked, true), 'bitbucket', direct, T0);
    await refreshForeignPrStore(foreignPrWorld(foreignPrIndexFile({ home }), async () => null), hostOf([31], asked), 'bitbucket', direct, T0);
    await refreshForeignPrStore(foreignPrWorld(foreignPrIndexFile({ home }), async () => [PORTAL]), hostOf([31], asked), '', direct, T0);
    expect(fs.existsSync(path.join(home, 'foreign-prs.json'))).toBe(false);
  });

  it('drops a held PR that no live plan names any more', async () => {
    const world = foreignPrWorld(foreignPrIndexFile({ home }), async () => [PORTAL]);
    await refreshForeignPrStore(world, hostOf([31], []), 'bitbucket', direct, T0);
    const later = foreignPrWorld(foreignPrIndexFile({ home }), async () => []);
    await refreshForeignPrStore(later, hostOf([], []), 'bitbucket', direct, T0);
    const held = await foreignPrIndexFile({ home }).read();
    expect(held.ok && held.value?.rows).toEqual([]);
  });
});

describe('the PR pass runs the foreign PR store writer', () => {
  const worldOf = (fence: boolean, asked: string[]): PrWorld => {
    const scripts = {
      hostSaid: async (args: readonly string[]) => {
        if (args[0] !== 'pr-list') return { answer: 'unaskable', stdout: '' };
        return { answer: 'answered', stdout: `${JSON.stringify({ number: 1, head: 'feature/a', state: 'OPEN', draft: false, checks: 'none', review: '', url: '', updatedAt: '2026-11-28T09:00:00Z' })}\n` };
      },
    } as unknown as Scripts;
    return {
      scripts,
      host: withSaidListing(hostOf([31], asked), scripts.hostSaid),
      store: prIndexFile({ cwd: home }),
      now: () => T0,
      fenceFold: async () => fence,
      foreign: foreignPrWorld(foreignPrIndexFile({ home }), async () => [PORTAL]),
    };
  };

  it('writes the foreign store after the PR index, and not where the fence refused the fold', async () => {
    const refused: string[] = [];
    const state = freshPrState();
    await refreshPrs(worldOf(false, refused), state);
    expect(refused).toEqual([]);
    expect(fs.existsSync(path.join(home, 'foreign-prs.json'))).toBe(false);
    const asked: string[] = [];
    const next = freshPrState();
    await refreshPrs(worldOf(true, asked), next);
    expect(asked).toEqual(['ws/portal#31']);
    const held = await foreignPrIndexFile({ home }).read();
    expect(held.ok && held.value?.rows.map((r) => `${r.repo}#${r.number}`)).toEqual(['ws/portal#31']);
  });
});
