import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostFixture } from '@plot-pm/domain/adapters/host/host-fixture';
import { refsFixture } from '@plot-pm/domain/adapters/refs/refs-fixture';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { trackerFixture } from '@plot-pm/domain/adapters/tracker/tracker-fixture';
import { treesFixture } from '@plot-pm/domain/adapters/trees/trees-fixture';
import { verifyRunFixture, type VerifyRunCall } from '@plot-pm/domain/adapters/verify-run/verify-run-fixture';
import { deskRoot } from '@plot-pm/domain/rules/desk-root';
import { jurorPath } from '@plot-pm/domain/rules/panel';
import type { PlanStore, Scripts, Trees } from '@plot-pm/domain';
import { claims, prepare, record, type Context } from '../../src/server/entry/verify.js';
import type { PushLock } from '../../src/server/entry/ladder.js';

/** Every child process any module started while armed: the API name and the program. */
const spawned = vi.hoisted(() => ({ armed: false, calls: [] as [string, unknown][] }));

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>();
  const names = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'] as const;
  const seen = Object.fromEntries(
    names.map((name) => [
      name,
      (...args: unknown[]) => {
        if (spawned.armed) spawned.calls.push([name, args[0]]);
        return (real[name] as (...a: unknown[]) => unknown)(...args);
      },
    ]),
  );
  return { ...real, ...seen, default: { ...real, ...seen } };
});

const answered = <T>(value: T) => ({ ok: true as const, value });

const SLUG = 'p';
const PLAN = 'docs/plans/p.md';
const MAIN_TIP = 'a'.repeat(40);
const DELIVERY = 'd'.repeat(40);
const PLAN_TEXT = '# P\n\n## Claims\n\n1. one\n\n## Status\n\n- **Delivered:** 2026-10-01\n\n## Changelog\n\n- one\n';

/** A lock that is always free, for a test with one writer. */
const freeLock: PushLock = { take: async () => 'held', release: async () => {} };

const quiet = () => undefined;

describe('verify asks its ports and starts no process of its own', () => {
  const roots: string[] = [];
  beforeEach(() => {
    spawned.calls.length = 0;
    spawned.armed = false;
  });
  afterEach(() => {
    spawned.armed = false;
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  /** A plain directory as the repository, and an installed Plot that holds both bundles. */
  const estate = (): { repo: string; scriptDir: string } => {
    const root = mkdtempSync(path.join(tmpdir(), 'plot-verify-ports-'));
    roots.push(root);
    const repo = path.join(root, 'repo');
    mkdirSync(path.join(repo, 'docs', 'plans'), { recursive: true });
    writeFileSync(path.join(repo, PLAN), PLAN_TEXT);
    const install = path.join(root, 'install');
    const scriptDir = path.join(install, 'skills', 'plot', 'scripts');
    mkdirSync(path.join(scriptDir, 'board'), { recursive: true });
    writeFileSync(path.join(scriptDir, 'board', 'plot-verify.mjs'), '');
    writeFileSync(path.join(scriptDir, 'board', 'plot-local-checks.mjs'), '');
    writeFileSync(path.join(install, 'package.json'), '{"version":"9.9.9"}');
    return { repo, scriptDir };
  };

  /** Trees that make the directory they are asked to add, and start nothing. */
  const trees = (staged: readonly string[] = []): Trees => {
    const base = treesFixture({ staged: [...staged] });
    return {
      ...base,
      add: async (dir: string) => {
        mkdirSync(dir, { recursive: true });
        return answered(undefined);
      },
    };
  };

  const contextOf = (repo: string, scriptDir: string, calls: VerifyRunCall[], staged: readonly string[] = []): Context => ({
    repoRoot: repo,
    scriptDir,
    scriptsRel: 'skills/plot/scripts',
    run: verifyRunFixture({ calls }),
    refs: refsFixture({
      branches: ['main'],
      shas: { 'origin/main^{commit}': MAIN_TIP, [`${DELIVERY}^{commit}`]: DELIVERY },
      recordCommits: { [`${PLAN}\tDelivered`]: DELIVERY },
      files: { [`${DELIVERY}:${PLAN}`]: PLAN_TEXT },
      config: { 'user.name': 'Jo' },
    }),
    host: hostFixture({ backend: 'github' }),
    planStore: {
      listDir: async () => answered(['p.md']),
      readPlan: async () => answered({ type: 'feature', phase: 'delivered', slices: [] }),
      readText: async (file: string) => answered(file.endsWith(PLAN) ? PLAN_TEXT : null),
      writeText: async () => answered(undefined),
    } as unknown as PlanStore,
    scripts: {
      config: async (_key: string, fallback: string) => answered(fallback),
      host: async () => answered(''),
      awaited: async () => ({ stdout: '', stderr: '', code: 0 }),
    } as unknown as Scripts,
    trees: trees(staged),
    issueTracker: () => trackerFixture({ scheme: 'jira', opened: [] }),
    retryWait: async () => undefined,
    lock: freeLock,
  });

  it('records a process started through refs-git, so the recorder can see one', async () => {
    const { repo } = estate();
    spawned.armed = true;
    await refsGit({ repoRoot: repo, scriptDir: repo }, undefined, undefined, null).isRepository();
    expect(spawned.calls.length).toBeGreaterThan(0);
  });

  it('prepare installs through VerifyRun and starts nothing else', async () => {
    const { repo, scriptDir } = estate();
    const calls: VerifyRunCall[] = [];
    const ctx = contextOf(repo, scriptDir, calls);
    const lines: string[] = [];
    spawned.armed = true;
    const code = await prepare(ctx, { command: 'prepare', slug: SLUG, at: '', sha: '' }, ['prepare', SLUG], (s) => void lines.push(s), quiet);
    spawned.armed = false;
    expect(code).toBe(0);
    expect(spawned.calls).toEqual([]);
    expect(calls).toEqual([{ kind: 'installDependencies', dir: path.join(repo, '.plot', 'state', 'verify', SLUG, 'pin') }]);
    expect(lines.join('')).toContain(`summary: pin=${DELIVERY} delivery=${DELIVERY} tools=9.9.9`);
  });

  it('claims reads the plan through Refs and starts nothing', async () => {
    const { repo, scriptDir } = estate();
    const calls: VerifyRunCall[] = [];
    const lines: string[] = [];
    spawned.armed = true;
    const code = await claims(contextOf(repo, scriptDir, calls), { command: 'claims', slug: SLUG, at: '', sha: DELIVERY }, (s) => void lines.push(s));
    spawned.armed = false;
    expect(code).toBe(0);
    expect(spawned.calls).toEqual([]);
    expect(calls).toEqual([]);
    expect(lines.join('')).toContain('one');
  });

  it('record takes the name and the fetch from Refs and starts nothing', async () => {
    const { repo, scriptDir } = estate();
    const run = path.join(repo, '.plot', 'state', 'verify', SLUG);
    mkdirSync(run, { recursive: true });
    const facts = { slug: SLUG, plan: PLAN, delivery: DELIVERY, judged: DELIVERY, tools: '9.9.9', toolsSource: 'installed', toolsRoot: '', deliveredOn: '2026-10-01', files: [] };
    writeFileSync(path.join(run, 'run.json'), JSON.stringify(facts));
    const juror = path.join(repo, jurorPath(SLUG, 'a', 'verify-'));
    mkdirSync(path.dirname(juror), { recursive: true });
    writeFileSync(juror, 'Claim-1: supported\n');
    const tmpwt = path.join(deskRoot({ configured: '', repoRoot: repo }), `.plot-verify-${SLUG}.${process.pid}`);
    const calls: VerifyRunCall[] = [];
    const ctx = contextOf(repo, scriptDir, calls, [tmpwt]);
    spawned.armed = true;
    const code = await record(ctx, { command: 'record', slug: SLUG, at: '', sha: '' }, quiet, quiet);
    spawned.armed = false;
    expect(code).toBe(0);
    expect(spawned.calls).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('verify.ts names no git, node or pnpm command', () => {
    const source = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'server', 'entry', 'verify.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/['"](git|node|pnpm)['"]/);
    expect(source).not.toMatch(/\brunProcess\b/);
  });
});
