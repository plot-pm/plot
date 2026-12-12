import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hostFixture } from '@plot-pm/domain/adapters/host/host-fixture';
import { refsFixture } from '@plot-pm/domain/adapters/refs/refs-fixture';
import { verifyRunFixture } from '@plot-pm/domain/adapters/verify-run/verify-run-fixture';
import { trackerFixture } from '@plot-pm/domain/adapters/tracker/tracker-fixture';
import { treesFixture } from '@plot-pm/domain/adapters/trees/trees-fixture';
const answered = <T>(value: T) => ({ ok: true as const, value });
import { deskRoot } from '@plot-pm/domain/rules/desk-root';
import { jurorPath } from '@plot-pm/domain/rules/panel';
import type { IssueOpen, PlanStore, Scripts } from '@plot-pm/domain';
import { record, type Context } from '../../src/server/entry/verify.js';
import type { PushLock } from '../../src/server/entry/ladder.js';

const PLAN = 'docs/plans/p.md';
const JUDGED = 'b'.repeat(40);
const ON_MAIN = '# P\n\n## Status\n\n- **Delivered:** 2026-10-01\n\n## Changelog\n\n- one\n';

/** A lock that is always free, for a test with one writer and no contention to model. */
const freeLock: PushLock = {
  take: async () => 'held',
  release: async () => {},
};

describe('record opens one issue across a rejected push', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  /** A repository with an `origin` that holds `main`, and a prepared run for `p`. */
  const repository = (): string => {
    const root = mkdtempSync(path.join(tmpdir(), 'plot-verify-record-'));
    roots.push(root);
    const origin = path.join(root, 'origin.git');
    const repo = path.join(root, 'repo');
    const git = (cwd: string, ...args: string[]) =>
      execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' });
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'init', '-q', '-b', 'main', repo);
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'init');
    git(repo, 'remote', 'add', 'origin', origin);
    git(repo, 'push', '-q', 'origin', 'main');
    git(repo, 'remote', 'set-head', 'origin', 'main');
    const run = path.join(repo, '.plot', 'state', 'verify', 'p');
    mkdirSync(run, { recursive: true });
    const facts = { slug: 'p', plan: PLAN, delivery: 'a'.repeat(40), judged: JUDGED, tools: 'c'.repeat(40), deliveredOn: '2026-10-01', files: [] };
    writeFileSync(path.join(run, 'run.json'), JSON.stringify(facts));
    const juror = path.join(repo, jurorPath('p', 'a', 'verify-'));
    mkdirSync(path.dirname(juror), { recursive: true });
    writeFileSync(juror, 'Claim-1: refuted\n');
    return repo;
  };

  it('opens on the first run, keeps the id through the rejected push, and pushes the same id on the re-run', async () => {
    const repo = repository();
    const tmpwt = path.join(deskRoot({ configured: '', repoRoot: repo }), `.plot-verify-p.${process.pid}`);
    const opened: IssueOpen[] = [];
    const resolved: [string, string][] = [];
    const written: string[] = [];
    let pushCode = 1;
    const ctx = (): Context => ({
      repoRoot: repo,
      scriptDir: repo,
      scriptsRel: '',
      run: verifyRunFixture(),
      refs: refsFixture({ branches: ['main'], files: { [`${JUDGED}:${PLAN}`]: ON_MAIN } }),
      host: hostFixture({ backend: 'github' }),
      planStore: {
        listDir: async () => answered([]),
        readPlan: async () => answered({ type: 'feature', phase: 'delivered' }),
        readText: async (file: string) => answered(file.endsWith(PLAN) ? ON_MAIN : null),
        writeText: async (file: string, content: string) => {
          if (file.endsWith(PLAN)) written.push(content);
          return answered(undefined);
        },
      } as unknown as PlanStore,
      scripts: {
        config: async (key: string, fallback: string) => answered(key === 'Tracker' ? 'jira' : fallback),
        host: async () => answered(''),
        awaited: async () => ({ stdout: '', stderr: '', code: pushCode }),
      } as unknown as Scripts,
      trees: treesFixture({ staged: [tmpwt], pushFailsAt: [tmpwt] }),
      issueTracker: (declared, backend) => {
        resolved.push([declared, backend]);
        return trackerFixture({ scheme: 'jira', opened });
      },
      retryWait: async () => undefined,
      lock: freeLock,
    });
    const args = { command: 'record' as const, slug: 'p', at: '', sha: '' };
    const quiet = () => undefined;

    expect(await record(ctx(), args, quiet, quiet)).toBe(1);
    expect(opened).toHaveLength(1);
    expect(written[0]).toContain('- Claim-1 refuted — one — a refuted — #1\n');
    const stateFile = path.join(repo, '.plot', 'state', 'verify', 'p.json');
    expect(JSON.parse(readFileSync(stateFile, 'utf8')).issues).toEqual({ one: { issue: '1' } });

    pushCode = 0;
    expect(await record(ctx(), args, quiet, quiet)).toBe(0);
    expect(opened).toHaveLength(1);
    expect(written[1]).toContain('- Claim-1 refuted — one — a refuted — #1\n');
    expect(resolved).toEqual([
      ['jira', 'github'],
      ['jira', 'github'],
    ]);
    expect(JSON.parse(readFileSync(stateFile, 'utf8')).issues).toEqual({ one: { issue: '1' } });
  });
  it('re-derives the record from the plan text main holds after a rejected push', async () => {
    const repo = repository();
    const tmpwt = path.join(deskRoot({ configured: '', repoRoot: repo }), `.plot-verify-p.${process.pid}`);
    const opened: IssueOpen[] = [];
    const written: string[] = [];
    const moved = `${ON_MAIN}- moved on main\n`;
    let reset = false;
    let pushes = 0;
    const base = treesFixture({ staged: [tmpwt] });
    const ctx: Context = {
      repoRoot: repo,
      scriptDir: repo,
      scriptsRel: '',
      run: verifyRunFixture(),
      refs: refsFixture({ branches: ['main'], files: { [`${JUDGED}:${PLAN}`]: ON_MAIN } }),
      host: hostFixture({ backend: 'github' }),
      planStore: {
        listDir: async () => answered([]),
        readPlan: async () => answered({ type: 'feature', phase: 'delivered' }),
        readText: async (file: string) => answered(file.endsWith(PLAN) ? (reset ? moved : ON_MAIN) : null),
        writeText: async (file: string, content: string) => {
          if (file.endsWith(PLAN)) written.push(content);
          return answered(undefined);
        },
      } as unknown as PlanStore,
      scripts: {
        config: async (key: string, fallback: string) => answered(key === 'Tracker' ? 'jira' : fallback),
        host: async () => answered(''),
        awaited: async () => {
          pushes += 1;
          return { stdout: '', stderr: '', code: pushes === 1 ? 1 : 0 };
        },
      } as unknown as Scripts,
      trees: {
        ...base,
        resetBranch: async (...args: Parameters<typeof base.resetBranch>) => {
          reset = true;
          return base.resetBranch(...args);
        },
      },
      issueTracker: () => trackerFixture({ scheme: 'jira', opened }),
      retryWait: async () => undefined,
      lock: freeLock,
    };
    const quiet = () => undefined;

    expect(await record(ctx, { command: 'record', slug: 'p', at: '', sha: '' }, quiet, quiet)).toBe(0);

    expect(pushes).toBe(2);
    expect(opened).toHaveLength(1);
    expect(written).toHaveLength(2);
    expect(written[0]).not.toContain('- moved on main');
    expect(written[1]).toContain('- moved on main\n');
    expect(written[1]).toMatch(/- \*\*Verified:\*\* /);
    expect(written[1]).toContain('- Claim-1 refuted — one — a refuted — #1\n');
  });

  describe('a supported claim that was refuted with an issue', () => {
    /** A context whose default branch holds `onMain` and whose juror supports claim 1. */
    const supportedRun = (onMain: string) => {
      const repo = repository();
      writeFileSync(path.join(repo, jurorPath('p', 'a', 'verify-')), 'Claim-1: supported\n');
      const tmpwt = path.join(deskRoot({ configured: '', repoRoot: repo }), `.plot-verify-p.${process.pid}`);
      const opened: IssueOpen[] = [];
      const written: string[] = [];
      const ctx: Context = {
        repoRoot: repo,
        scriptDir: repo,
        scriptsRel: '',
        run: verifyRunFixture(),
        refs: refsFixture({ branches: ['main'], files: { [`${JUDGED}:${PLAN}`]: ON_MAIN } }),
        host: hostFixture({ backend: 'github' }),
        planStore: {
          listDir: async () => answered([]),
          readPlan: async () => answered({ type: 'feature', phase: 'delivered' }),
          readText: async (file: string) => answered(file.endsWith(PLAN) ? onMain : null),
          writeText: async (file: string, content: string) => {
            if (file.endsWith(PLAN)) written.push(content);
            return answered(undefined);
          },
        } as unknown as PlanStore,
        scripts: {
          config: async (key: string, fallback: string) => answered(key === 'Tracker' ? 'jira' : fallback),
          host: async () => answered(''),
          awaited: async () => ({ stdout: '', stderr: '', code: 0 }),
        } as unknown as Scripts,
        trees: treesFixture({ staged: [tmpwt] }),
        issueTracker: () => trackerFixture({ scheme: 'jira', opened }),
        retryWait: async () => undefined,
        lock: freeLock,
      };
      return { repo, ctx, opened, written };
    };
    const args = { command: 'record' as const, slug: 'p', at: '', sha: '' };
    const quiet = () => undefined;

    it('keeps the issue its refuted line on the default branch names', async () => {
      const onMain = `${ON_MAIN}\n## Verification\n\n- Claim-1 refuted — one — a refuted — #12\n`;
      const { ctx, opened, written } = supportedRun(onMain);

      expect(await record(ctx, args, quiet, quiet)).toBe(0);

      expect(opened).toHaveLength(0);
      expect(written.at(-1)).toContain('- Claim-1 supported — one — 1 of 1 (a) — was #12\n');
    });

    it('keeps the issue its state entry names', async () => {
      const { repo, ctx, opened, written } = supportedRun(ON_MAIN);
      writeFileSync(path.join(repo, '.plot', 'state', 'verify', 'p.json'), JSON.stringify({ issues: { one: { issue: '7' } } }));

      expect(await record(ctx, args, quiet, quiet)).toBe(0);

      expect(opened).toHaveLength(0);
      expect(written.at(-1)).toContain('- Claim-1 supported — one — 1 of 1 (a) — was #7\n');
    });

    it('renders no tail for a claim that never carried an issue', async () => {
      const { ctx, written } = supportedRun(ON_MAIN);

      expect(await record(ctx, args, quiet, quiet)).toBe(0);

      expect(written.at(-1)).toContain('- Claim-1 supported — one — 1 of 1 (a)\n');
    });
  });
});
