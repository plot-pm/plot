import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { removeTree } from '../rm-tree.mjs';

/**
 * `plot-ask.mjs shape-drift <slug>`: the plan's shape letters at the commit
 * that first wrote its `Approved:` line against `origin/<default>`, read
 * through real git.
 */

const { run } = await import('../../src/server/entry/main.js');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');
const PLAN = 'docs/plans/2026-12-01-the-shaped-plan.md';
const PANEL = '.plot/panels/2026-12-01-the-shaped-plan';

const made: string[] = [];
const savedEnv = {
  root: process.env.PLOT_REPO_ROOT,
  scripts: process.env.PLOT_SCRIPTS_DIR,
  mock: process.env.PLOT_BOARD_MOCK,
};
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  vi.restoreAllMocks();
  restore('PLOT_REPO_ROOT', savedEnv.root);
  restore('PLOT_SCRIPTS_DIR', savedEnv.scripts);
  restore('PLOT_BOARD_MOCK', savedEnv.mock);
  for (const dir of made.splice(0)) removeTree(dir);
});

const planText = (opts: { approved?: boolean; shape?: string; slice?: string }): string => [
  '# The shaped plan',
  '',
  '## Status',
  '',
  `- **State:** ${opts.approved ? 'Approved' : 'Draft'}`,
  ...(opts.shape === undefined ? [] : [`- **Shape:** ${opts.shape}`]),
  ...(opts.approved ? ['- **Approved:** 2026-12-02, jwloka, pr'] : []),
  '',
  '## Slices',
  '',
  '### The slice',
  '',
  `- \`feature/the-slice\`${opts.slice === undefined ? '' : ` <!-- shape: ${opts.slice} -->`} — the work`,
  '',
].join('\n');

const juror = (letter: string): string => `# Shape\n\nShape: ${letter}\n\nThe reasons.\n`;

const git = (root: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });

/** An empty repository on `main` with the env pointing at it. */
const repo = (): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-shape-drift-'));
  made.push(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  process.env.PLOT_REPO_ROOT = root;
  process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;
  delete process.env.PLOT_BOARD_MOCK;
  return root;
};

/** Writes the files and commits them. */
const commit = (root: string, files: Record<string, string>, message: string): void => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
};

/** Points `origin/main` at the checkout's HEAD. */
const publish = (root: string): void => {
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
};

const ask = async (argv: string[]): Promise<{ code: number; out: string }> => {
  let out = '';
  const code = await run(argv, HERE, (s) => { out += s; });
  return { code, out };
};

describe('plot-ask shape-drift', () => {
  it('answers drift naming the author letter where Shape changed after the Approved commit, exit 0', async () => {
    const root = repo();
    commit(root, { [PLAN]: planText({ approved: true, shape: 'V' }) }, 'approve');
    commit(root, { [PLAN]: planText({ approved: true, shape: 'O' }) }, 'reshape');
    publish(root);
    expect(await ask(['shape-drift', 'the-shaped-plan'])).toEqual({ code: 0, out: 'drift author V->O\n' });
  });

  it('reads the first Approved commit, not a later edit of the same line', async () => {
    const root = repo();
    commit(root, { [PLAN]: planText({ shape: 'V' }) }, 'draft');
    commit(root, { [PLAN]: planText({ approved: true, shape: 'V' }) }, 'approve');
    commit(root, { [PLAN]: planText({ approved: true, shape: 'A' }).replace('2026-12-02, jwloka, pr', '2026-12-03, jwloka, pr') }, 'reshape and re-date');
    publish(root);
    expect(await ask(['shape-drift', 'the-shaped-plan'])).toEqual({ code: 0, out: 'drift author V->A\n' });
  });

  it('answers drift naming the juror letter where only the juror letter changed', async () => {
    const root = repo();
    commit(root, {
      [PLAN]: planText({ approved: true, shape: 'V' }),
      [`${PANEL}/shape-r1-shape-and-slices.md`]: juror('V'),
    }, 'approve');
    commit(root, { [`${PANEL}/shape-r2-shape-and-slices.md`]: juror('H') }, 'second round');
    publish(root);
    expect(await ask(['shape-drift', 'the-shaped-plan'])).toEqual({ code: 0, out: 'drift juror V->H\n' });
  });

  it('does not see a juror file added after the Approved commit at the approval side', async () => {
    const root = repo();
    commit(root, { [PLAN]: planText({ approved: true, shape: 'V' }) }, 'approve');
    commit(root, { [`${PANEL}/shape-r1-shape-and-slices.md`]: juror('V') }, 'late juror');
    publish(root);
    expect(await ask(['shape-drift', 'the-shaped-plan'])).toEqual({ code: 0, out: 'drift juror none->V\n' });
  });

  it('answers drift naming the branch where a slice letter was added after approval', async () => {
    const root = repo();
    commit(root, { [PLAN]: planText({ approved: true, shape: 'V' }) }, 'approve');
    commit(root, { [PLAN]: planText({ approved: true, shape: 'V', slice: 'V' }) }, 'slice letter');
    publish(root);
    expect(await ask(['shape-drift', 'the-shaped-plan'])).toEqual({ code: 0, out: 'drift slice feature/the-slice none->V\n' });
  });

  it('answers clean where the letters did not change', async () => {
    const root = repo();
    commit(root, { [PLAN]: planText({ approved: true, shape: 'V' }) }, 'approve');
    commit(root, { 'README.md': 'unrelated\n' }, 'unrelated');
    publish(root);
    expect(await ask(['shape-drift', 'the-shaped-plan'])).toEqual({ code: 0, out: 'clean\n' });
  });

  it('answers no-reading where the plan held no letter at its Approved commit', async () => {
    const root = repo();
    commit(root, { [PLAN]: planText({ approved: true }) }, 'approve');
    commit(root, { [PLAN]: planText({ approved: true, shape: 'V' }) }, 'shape later');
    publish(root);
    expect(await ask(['shape-drift', 'the-shaped-plan'])).toEqual({ code: 0, out: 'no-reading\n' });
  });

  it('answers no-reading not-approved for a plan with no Approved value', async () => {
    const root = repo();
    commit(root, { [PLAN]: planText({ shape: 'V' }) }, 'draft');
    publish(root);
    expect(await ask(['shape-drift', 'the-shaped-plan'])).toEqual({ code: 0, out: 'no-reading not-approved\n' });
  });

  it('answers unaskable for a slug with no plan on the default branch, exit 2', async () => {
    const root = repo();
    commit(root, { [PLAN]: planText({ approved: true, shape: 'V' }) }, 'approve');
    publish(root);
    expect(await ask(['shape-drift', 'no-such-plan'])).toEqual({ code: 2, out: 'unaskable plan-not-found\n' });
  });

  it('answers unaskable, never clean, where git cannot read the default branch, exit 2', async () => {
    const root = repo();
    commit(root, { [PLAN]: planText({ approved: true, shape: 'V' }) }, 'approve');
    // No origin/main: the plan cannot be read from the default branch.
    const { code, out } = await ask(['shape-drift', 'the-shaped-plan']);
    expect(code).toBe(2);
    expect(out).toMatch(/^unaskable \S/);
    expect(out.endsWith('\n')).toBe(true);
  });

  it.each([
    ['no slug', ['shape-drift']],
    ['a slug with a slash', ['shape-drift', '../x']],
    ['an extra argument', ['shape-drift', 'a', 'b']],
  ])('exits 2 with the usage line for %s', async (_name, argv) => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const { code, out } = await ask(argv);
    expect(code).toBe(2);
    expect(out).toBe('');
    expect(err).toHaveBeenCalledWith('usage: plot-ask.mjs shape-drift <slug>\n');
  });
});
