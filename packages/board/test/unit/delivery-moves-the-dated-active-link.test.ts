// Delivery and supersession move a plan's active index link by its target,
// not by its name (#4253): a link named `active/<YYYY-MM-DD>-<slug>.md` is the
// plan's link as much as `active/<slug>.md`, and another plan's link stays.
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run as deliver } from '../../src/server/entry/deliver.ts';
import { run as supersede } from '../../src/server/entry/supersede.ts';

const SCRIPT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../skills/plot/scripts');
const PLAN = 'docs/plans/2026-12-12-p.md';
// The other plan's FILE name does not end in `-p.md`: the deliver entry's
// `findPlanFile` matches a slug by `endsWith`, so `p` would resolve to it. Its
// LINK names below do end in the same words, which is what this slice asserts.
const OTHER = 'docs/plans/2026-12-01-other.md';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });

const planText = (title: string, state: string): string =>
  `# ${title}\n\n## Status\n\n- **State:** ${state}\n- **Review:** pr\n${state === 'Approved' ? '- **Approved:** 2026-12-12 by jw\n' : ''}\n## Notes\n\n- one\n`;

describe('delivery and supersession move the active link by its target', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  /** A repository whose `main` holds plan `p` (Approved) and plan `other` (Draft), with the given active links. */
  const setup = (links: Record<string, string>): { repo: string; origin: string } => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'plot-dated-link-')));
    roots.push(root);
    const origin = path.join(root, 'origin.git');
    const repo = path.join(root, 'repo');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'init', '-q', '-b', 'main', repo);
    git(repo, 'config', 'user.name', 't');
    git(repo, 'config', 'user.email', 't@t');
    git(repo, 'config', 'commit.gpgsign', 'false');
    mkdirSync(path.join(repo, 'docs/plans/active'), { recursive: true });
    writeFileSync(path.join(repo, PLAN), planText('p', 'Approved'));
    writeFileSync(path.join(repo, OTHER), planText('other', 'Draft'));
    for (const [name, target] of Object.entries(links)) symlinkSync(target, path.join(repo, 'docs/plans/active', name));
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'init');
    git(repo, 'remote', 'add', 'origin', origin);
    git(repo, 'push', '-q', 'origin', 'main');
    git(repo, 'remote', 'set-head', 'origin', 'main');
    return { repo, origin };
  };

  const runEntry = async (
    entry: typeof deliver | typeof supersede,
    repo: string,
    argv: string[],
  ): Promise<{ code: number; said: string }> => {
    const out: string[] = [];
    const err: string[] = [];
    // An empty environment: supersede refuses a caller running under `PLOT_UNATTENDED=1`.
    const code =
      entry === supersede
        ? await supersede(argv, repo, SCRIPT_DIR, (s) => out.push(s), (s) => err.push(s), {})
        : await deliver(argv, repo, SCRIPT_DIR, (s) => out.push(s), (s) => err.push(s));
    return { code, said: `${out.join('')}\n--- stderr ---\n${err.join('')}` };
  };

  /** The index entries on `origin/main`, each with its link target. */
  const indexOf = (origin: string, dir: 'active' | 'delivered'): Record<string, string> => {
    const names = git(origin, 'ls-tree', '--name-only', 'main', `docs/plans/${dir}/`).split('\n').filter((line) => line !== '');
    return Object.fromEntries(names.map((name) => [path.basename(name), git(origin, 'show', `main:${name}`)]));
  };

  it('delivering a plan with a dated active link leaves no active link and one delivered link', async () => {
    const { repo, origin } = setup({ '2026-12-12-p.md': '../2026-12-12-p.md' });

    const r = await runEntry(deliver, repo, ['--who', 'jw', 'p']);
    expect(r.code, r.said).toBe(0);

    expect(indexOf(origin, 'active')).toEqual({});
    expect(indexOf(origin, 'delivered')).toEqual({ 'p.md': '../2026-12-12-p.md' });
  }, 60_000);

  it('delivering a plan with a slug-named active link moves it as before', async () => {
    const { repo, origin } = setup({ 'p.md': '../2026-12-12-p.md' });

    const r = await runEntry(deliver, repo, ['--who', 'jw', 'p']);
    expect(r.code, r.said).toBe(0);

    expect(indexOf(origin, 'active')).toEqual({});
    expect(indexOf(origin, 'delivered')).toEqual({ 'p.md': '../2026-12-12-p.md' });
  }, 60_000);

  it('delivering a plan leaves the active links of another plan whose name ends in the same words', async () => {
    const { repo, origin } = setup({
      '2026-12-12-p.md': '../2026-12-12-p.md',
      'not-p.md': '../2026-12-01-other.md',
      '2026-12-01-not-p.md': '../2026-12-01-other.md',
    });

    const r = await runEntry(deliver, repo, ['--who', 'jw', 'p']);
    expect(r.code, r.said).toBe(0);

    expect(indexOf(origin, 'active')).toEqual({
      'not-p.md': '../2026-12-01-other.md',
      '2026-12-01-not-p.md': '../2026-12-01-other.md',
    });
    expect(indexOf(origin, 'delivered')).toEqual({ 'p.md': '../2026-12-12-p.md' });
  }, 60_000);

  it('delivering a plan with a dated and a slug-named active link removes both', async () => {
    const { repo, origin } = setup({ '2026-12-12-p.md': '../2026-12-12-p.md', 'p.md': '../2026-12-12-p.md' });

    const r = await runEntry(deliver, repo, ['--who', 'jw', 'p']);
    expect(r.code, r.said).toBe(0);

    expect(indexOf(origin, 'active')).toEqual({});
    expect(indexOf(origin, 'delivered')).toEqual({ 'p.md': '../2026-12-12-p.md' });
  }, 60_000);

  it('superseding a plan with a dated active link leaves no active link', async () => {
    const { repo, origin } = setup({ '2026-12-12-p.md': '../2026-12-12-p.md', 'not-p.md': '../2026-12-01-other.md' });

    const r = await runEntry(supersede, repo, ['--who', 'jw', '--by', 'other', 'p']);
    expect(r.code, r.said).toBe(0);

    expect(indexOf(origin, 'active')).toEqual({ 'not-p.md': '../2026-12-01-other.md' });
    expect(indexOf(origin, 'delivered')).toEqual({ 'p.md': '../2026-12-12-p.md' });
  }, 60_000);
});
