// `plot-approve.mjs --who <handle> <slug>` on an in-session plan with
// `Impl: same branch` that neither the checkout nor `origin/main` holds: the
// plan is read from its open PR's head, and the approval refuses before any
// write, naming the branch to check out (#2528). Real git under a bare origin,
// a fixture host holding the open PR.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostFixture } from '@plot-pm/domain/adapters/host/host-fixture';
import { planStoreShell } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';
import { refsGit } from '@plot-pm/domain/adapters/refs/refs-git';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import type { Pr } from '@plot-pm/domain/entities/pr';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import { perform, type Context } from '../../src/server/entry/approve.ts';

const SCRIPT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../skills/plot/scripts');
const PLAN = 'docs/plans/2026-12-01-homeless.md';
const WORK = 'feature/homeless';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });

const planText = `# Homeless

## Status

- **State:** Draft
- **Type:** bug
- **Review:** in-session
- **Impl:** same branch
- **Approved:**

## Branches

### Wave one
- \`${WORK}\` — the work
`;

const claudeMd = '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **People:** jw = J W\n';

describe('an in-session same-branch plan that neither the checkout nor origin/main holds', () => {
  const roots: string[] = [];
  // A fleet worker runs under PLOT_UNATTENDED=1, which refuses an in-session approval first.
  let unattended: string | undefined;
  beforeEach(() => {
    unattended = process.env.PLOT_UNATTENDED;
    delete process.env.PLOT_UNATTENDED;
  });
  afterEach(() => {
    if (unattended !== undefined) process.env.PLOT_UNATTENDED = unattended;
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  /** `origin/main` without the plan, `origin/feature/homeless` adding it, and the checkout on `main`. */
  const setup = (): { repo: string; origin: string } => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'plot-approve-homeless-')));
    roots.push(root);
    const origin = path.join(root, 'origin.git');
    const repo = path.join(root, 'repo');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'init', '-q', '-b', 'main', repo);
    git(repo, 'config', 'user.name', 't');
    git(repo, 'config', 'user.email', 't@t');
    git(repo, 'config', 'commit.gpgsign', 'false');
    writeFileSync(path.join(repo, 'CLAUDE.md'), claudeMd);
    mkdirSync(path.join(repo, 'docs/plans/active'), { recursive: true });
    writeFileSync(path.join(repo, 'docs/plans/active/.keep'), '');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'init');
    git(repo, 'remote', 'add', 'origin', origin);
    git(repo, 'push', '-q', 'origin', 'main');
    git(repo, 'remote', 'set-head', 'origin', 'main');

    git(repo, 'switch', '-q', '-c', WORK);
    writeFileSync(path.join(repo, PLAN), planText);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'plan on its work branch');
    git(repo, 'push', '-q', 'origin', WORK);
    git(repo, 'switch', '-q', 'main');
    git(repo, 'branch', '-q', '-D', WORK);
    git(repo, 'fetch', '-q', 'origin');
    return { repo, origin };
  };

  const workPr = (head: string): Pr => ({
    number: 9, repo: '', head: WORK, base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
    draft: false, mergeable: 'mergeable', review: '', checks: 'passing', failingChecks: [],
    url: '', author: '', headSha: head,
  });

  const ctxFor = (repo: string, pr: Pr, calls: string[][]): Context => {
    const context = { repoRoot: repo, scriptDir: SCRIPT_DIR };
    const real = scriptsShell(context);
    const scripts: Scripts = {
      ...real,
      host: async (args) => {
        calls.push([...args]);
        return { ok: true, value: '' };
      },
      awaited: async (script, args, options) =>
        script === 'plot-plan-state.sh' || script === 'plot-issue-status.sh'
          ? { stdout: '', stderr: '', code: 0 }
          : real.awaited(script, args, options),
    };
    return {
      repoRoot: repo,
      scriptDir: SCRIPT_DIR,
      host: hostFixture({ backend: 'github', prs: [pr], commitStatuses: [] }),
      planStore: planStoreShell(context),
      refs: refsGit(context),
      scripts,
      trees: treesGit(context),
    };
  };

  const approve = async (ctx: Context, dryRun: boolean): Promise<{ code: number; said: string }> => {
    const out: string[] = [];
    try {
      const code = await perform(ctx, { dryRun, spike: false, who: 'jw', slug: 'homeless' }, (s) => out.push(s), (s) => out.push(s));
      return { code, said: out.join('') };
    } catch (err) {
      return { code: 1, said: `${out.join('')}\nrefused: ${(err as Error).message}` };
    }
  };

  const tips = (origin: string): string => git(origin, 'for-each-ref', '--format=%(refname) %(objectname)');

  it.each([true, false])('refuses before any write, naming the branch to check out (dry-run: %s)', async (dryRun) => {
    const { repo, origin } = setup();
    const head = git(origin, 'rev-parse', WORK).trim();
    const calls: string[][] = [];
    const before = { tips: tips(origin), head: git(repo, 'rev-parse', 'HEAD').trim() };

    const r = await approve(ctxFor(repo, workPr(head), calls), dryRun);
    expect(r.code, r.said).toBe(1);
    expect(r.said).toContain(`read it from PR #9 (${WORK})`);
    expect(r.said).toContain(`neither this checkout nor origin/main holds ${PLAN}`);
    expect(r.said).toContain(`git switch ${WORK}`);
    expect(r.said).not.toContain('is not present in');

    expect(tips(origin)).toBe(before.tips);
    expect(git(repo, 'rev-parse', 'HEAD').trim()).toBe(before.head);
    expect(git(repo, 'status', '--porcelain').trim()).toBe('');
    expect(git(repo, 'worktree', 'list').trim().split('\n')).toHaveLength(1);
    expect(calls.filter((args) => args[0] === 'pr-merge')).toEqual([]);
  }, 60_000);
});
