import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pinnedTipsFile } from '@plot-pm/domain/adapters/pinned-tips/pinned-tips-file';
import { treesGit } from '@plot-pm/domain/adapters/trees/trees-git';
import { restart, type Context } from '../../src/server/entry/design.js';

const SLUG = 'ship-it';
const BRANCH = `idea/${SLUG}-spec`;
const PLAN = `docs/plans/x-${SLUG}.md`;
const SPEC_EMPTY = '# P\n\n## Spec\n\n## Status\n\n- **State:** Design\n';
const SPEC_WRITTEN = '# P\n\n## Spec\n\nSome decided text.\n\n## Status\n\n- **State:** Design\n';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    stdio: 'pipe',
    encoding: 'utf8',
  }).trim();

describe('design.ts restart: an unreadable plan refuses, and every delete pins the tip first', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  /** A bare `origin` holding `main` with the plan and `idea/<slug>-spec` one commit past it. */
  const repository = (specText: string): { root: string; repo: string; origin: string; tip: string } => {
    const root = mkdtempSync(path.join(tmpdir(), 'plot-design-restart-'));
    roots.push(root);
    const origin = path.join(root, 'origin.git');
    const repo = path.join(root, 'repo');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'init', '-q', '-b', 'main', repo);
    mkdirSync(path.join(repo, 'docs', 'plans'), { recursive: true });
    writeFileSync(path.join(repo, PLAN), SPEC_EMPTY);
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'init');
    git(repo, 'remote', 'add', 'origin', origin);
    git(repo, 'push', '-q', 'origin', 'main');
    git(repo, 'remote', 'set-head', 'origin', 'main');
    git(repo, 'checkout', '-q', '-b', BRANCH);
    writeFileSync(path.join(repo, PLAN), specText);
    writeFileSync(path.join(repo, '.plot-spec-marker'), 'x');
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'spec work');
    git(repo, 'push', '-q', 'origin', BRANCH);
    const tip = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'checkout', '-q', 'main');
    return { root, repo, origin, tip };
  };

  const onOrigin = (origin: string): string => git(origin, 'for-each-ref', '--format=%(objectname)', `refs/heads/${BRANCH}`);

  const contextOf = (repo: string, root: string, tip: string | 'unknown'): Context => ({
    repoRoot: repo,
    scriptDir: repo,
    refs: {
      defaultBranch: async () => ({ ok: true, value: 'main' }),
      remoteHead: async () => ({ ok: true, value: 'present' as const }),
      commitSubjects: async () => ({
        ok: true,
        value: [{ at: 1, subject: 'spec work', tree: 't1', parentTree: 't0' }],
      }),
      remoteSha: async () => ({ ok: true, value: tip === 'unknown' ? ('unknown' as const) : { sha: tip } }),
      showFile: async (ref: string, file: string) => ({
        ok: true,
        value: execFileSync('git', ['-C', repo, 'show', `${ref}:${file}`], { encoding: 'utf8' }),
      }),
      recordCommit: async () => ({ ok: true, value: 'abc1234' }),
    },
    host: {
      prState: async () => ({ ok: true, value: null }),
      prCreate: async () => ({ ok: true, value: '' }),
      prMerged: async () => ({ ok: true, value: 'not-merged' as const }),
    },
    trees: treesGit({ repoRoot: repo, scriptDir: repo }),
    pinnedTips: pinnedTipsFile({ cwd: repo, home: path.join(root, 'state') }),
  });

  it('refuses plan-unreadable where the spec ref cannot be listed, and the branch stays on origin', async () => {
    const { root, repo, origin, tip } = repository(SPEC_WRITTEN);
    git(repo, 'update-ref', '-d', `refs/remotes/origin/${BRANCH}`);
    const out: string[] = [];
    const err: string[] = [];
    const code = await restart(contextOf(repo, root, tip), SLUG, (s) => out.push(s), (s) => err.push(s));
    expect(code).toBe(1);
    expect(err.join('')).toContain(
      `plot-design: refused plan-unreadable: could not read the plan on '${BRANCH}' — nothing was deleted`,
    );
    expect(onOrigin(origin)).toBe(tip);
  });

  it('pins the old tip before it deletes an empty spec', async () => {
    const { root, repo, origin, tip } = repository(SPEC_EMPTY);
    const out: string[] = [];
    const code = await restart(contextOf(repo, root, tip), SLUG, (s) => out.push(s), (s) => out.push(s));
    expect(code).toBe(0);
    expect(onOrigin(origin)).toBe('');
    const pinRef = `refs/plot/reaped/${BRANCH}/${tip}`;
    expect(git(repo, 'rev-parse', pinRef)).toBe(tip);
    expect(out.join('')).toContain(pinRef);
    expect(out.join('')).toContain(`git push origin ${pinRef}:refs/heads/${BRANCH}`);
  });

  it('refuses unpinned where the tip does not resolve, and deletes nothing', async () => {
    const { root, repo, origin, tip } = repository(SPEC_EMPTY);
    const err: string[] = [];
    const code = await restart(contextOf(repo, root, 'unknown'), SLUG, () => {}, (s) => err.push(s));
    expect(code).toBe(1);
    expect(err.join('')).toContain('refused unpinned');
    expect(onOrigin(origin)).toBe(tip);
  });
});
