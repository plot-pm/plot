import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { answered } from '@plot-pm/domain';
import { prIndexFile, releaseHoldPersonFile, runLogFile } from '@plot-pm/domain/adapters';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';
import { PR_INDEX_VERSION } from '@plot-pm/domain/entities/pr-index';
import type { ReleaseHoldPersonRecord } from '@plot-pm/domain/entities/release-hold-person';

// Registers the fleet subcommands the plot-ask bundle composes into `run`.
import '../../src/server/fleet-ask-commands.ts';
import { run } from '../../src/server/entry/main.ts';
import { removeTree } from '../rm-tree.ts';
import { gitStateHome } from '../state-home-root.ts';

/** `plot-ask.mjs release-hold <sha>` and `release-hold-lift <sha>` over a real state home. */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');
const HEAD = 'e150fd7c1'.padEnd(40, '0');
const HOLD: ReleaseHoldPersonRecord = { v: 1, pr: 3719, act: 'hold', head: HEAD, at: '2026-11-26T20:31:00.000Z', by: 'jwloka' };

const made: string[] = [];
const savedEnv = {
  root: process.env.PLOT_REPO_ROOT,
  scripts: process.env.PLOT_SCRIPTS_DIR,
  unattended: process.env.PLOT_UNATTENDED,
};
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  vi.restoreAllMocks();
  restore('PLOT_REPO_ROOT', savedEnv.root);
  restore('PLOT_SCRIPTS_DIR', savedEnv.scripts);
  restore('PLOT_UNATTENDED', savedEnv.unattended);
  for (const dir of made.splice(0)) removeTree(dir);
});

const repoWithHold = async (record: ReleaseHoldPersonRecord | null) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-release-hold-'));
  made.push(repoRoot);
  const home = gitStateHome(repoRoot);
  if (record !== null) expect((await releaseHoldPersonFile(home).write(record)).ok).toBe(true);
  process.env.PLOT_REPO_ROOT = repoRoot;
  process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;
  delete process.env.PLOT_UNATTENDED;
  return releaseHoldPersonFile(home);
};

describe('plot-ask release-hold argv', () => {
  it.each([
    ['no sha', ['release-hold']],
    ['a non-hex sha', ['release-hold', 'main']],
    ['a stray argument', ['release-hold', HEAD, 'more']],
    ['--who with no name', ['release-hold-lift', HEAD, '--who']],
  ])('exits 2 with the usage line for %s', async (_name, argv) => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const out = vi.fn();
    expect(await run(argv, '/nonexistent', out)).toBe(2);
    expect(err).toHaveBeenCalledWith(`usage: plot-ask.mjs ${argv[0]} <sha> [--who <name>]\n`);
    expect(out).not.toHaveBeenCalled();
  });
});

describe('plot-ask release-hold and release-hold-lift', () => {
  it.each(['release-hold', 'release-hold-lift'])('%s refuses PLOT_UNATTENDED=1, exits 1 and writes nothing', async (act) => {
    const store = await repoWithHold(HOLD);
    process.env.PLOT_UNATTENDED = '1';
    const out = vi.fn();
    expect(await run([act, HEAD], HERE, out)).toBe(1);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({ ok: false, reason: 'unattended' });
    expect(await store.read()).toEqual(answered(HOLD));
  });

  it('lifts the hold on its head in the repository\'s state home and exits 0', async () => {
    const store = await repoWithHold(HOLD);
    // The lift reads the person hold only while it holds, which needs PR 3719's OPEN release row.
    const repoRoot = process.env.PLOT_REPO_ROOT!;
    execFileSync('git', ['-C', repoRoot, 'remote', 'add', 'origin', 'https://github.com/example/repo.git'], { stdio: 'ignore' });
    execFileSync('git', ['-C', repoRoot, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'], { stdio: 'ignore' });
    const row = {
      number: 3719, head: 'changeset-release/main', base: 'main', state: 'OPEN' as const, draft: false,
      checks: 'green', review: '', url: 'u', headSha: HEAD, checksSha: HEAD, ciChecks: 'green' as const,
    };
    await prIndexFile({ cwd: repoRoot }).write('github', { v: PR_INDEX_VERSION, connector: 'github', watermark: null, complete: true, at: '2026-11-26T20:00:00Z', rows: [row] });
    const out = vi.fn();
    expect(await run(['release-hold-lift', HEAD.slice(0, 9), '--who', 'eins78'], HERE, out)).toBe(0);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({ ok: true, act: 'lift', pr: 3719, head: HEAD });
    expect(await store.read()).toMatchObject(answered({ act: 'lift', head: HEAD, by: 'eins78' }));
  });

  it('holds the release head, exits 0 and appends one release-hold person line', async () => {
    await repoWithHold(null);
    const repoRoot = process.env.PLOT_REPO_ROOT!;
    execFileSync('git', ['-C', repoRoot, 'remote', 'add', 'origin', 'https://github.com/example/repo.git'], { stdio: 'ignore' });
    execFileSync('git', ['-C', repoRoot, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'], { stdio: 'ignore' });
    const row = {
      number: 3719, head: 'changeset-release/main', base: 'main', state: 'OPEN' as const, draft: false,
      checks: 'green', review: '', url: 'u', headSha: HEAD, checksSha: HEAD, ciChecks: 'green' as const,
    };
    await prIndexFile({ cwd: repoRoot }).write('github', { v: PR_INDEX_VERSION, connector: 'github', watermark: null, complete: true, at: '2026-11-26T20:00:00Z', rows: [row] });
    const out = vi.fn();
    expect(await run(['release-hold', HEAD.slice(0, 9), '--who', 'jwloka'], HERE, out)).toBe(0);
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({ ok: true, act: 'hold', pr: 3719, head: HEAD });
    const log = await runLogFile({ cwd: repoRoot }).read();
    expect(log.ok && log.value.map((l) => [l.step, l.pr, l.head, personOutcome(l.outcome)])).toEqual([
      ['person', '3719', HEAD, { kind: 'person', act: 'release-hold', detail: HEAD }],
    ]);
  });

  it('refuses a lift for a head the file does not name and exits 1', async () => {
    const store = await repoWithHold(HOLD);
    expect(await run(['release-hold-lift', 'a'.repeat(40)], HERE, vi.fn())).toBe(1);
    expect(await store.read()).toEqual(answered(HOLD));
  });
});
