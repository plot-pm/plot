import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXIT, runGates } from '../../src/server/entry/gate.ts';
import { briefPushGateOf } from '../../src/server/entry/work-gate.ts';

const KEYS = ['PLOT_BRIEF_ONLY', 'PLOT_BRIEF_BRANCH'] as const;
let prior: Partial<Record<(typeof KEYS)[number], string>> = {};
let tmp = '';
beforeEach(() => {
  prior = Object.fromEntries(KEYS.flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k]]])));
  tmp = mkdtempSync(join(tmpdir(), 'plot-brief-push-'));
});
afterEach(() => {
  for (const k of KEYS) {
    if (prior[k] === undefined) delete process.env[k];
    else process.env[k] = prior[k];
  }
  rmSync(tmp, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });

/** Runs the command only where the gate allows it, as the hook does. */
const gated = async (current: string, cwd: string, command: string): Promise<number> => {
  const gate = briefPushGateOf({ currentBranch: async () => current, defaultBranch: async () => 'main' });
  const code = await runGates([gate], 'all', command, () => {});
  if (code === EXIT.allow) execFileSync('sh', ['-c', command], { cwd, stdio: 'ignore' });
  return code;
};

describe('the brief-push gate', () => {
  it('leaves no slice ref on the remote, and still lets the default branch through', async () => {
    const remote = join(tmp, 'remote.git');
    const work = join(tmp, 'work');
    execFileSync('git', ['init', '--bare', '-b', 'main', remote]);
    execFileSync('git', ['init', '-b', 'main', work]);
    git(work, 'config', 'user.email', 't@t');
    git(work, 'config', 'user.name', 't');
    git(work, 'remote', 'add', 'origin', remote);
    git(work, 'commit', '--allow-empty', '-m', 'seed');
    process.env.PLOT_BRIEF_ONLY = '1';
    process.env.PLOT_BRIEF_BRANCH = 'bug/the-slice';

    git(work, 'checkout', '-b', 'bug/the-slice');
    git(work, 'commit', '--allow-empty', '-m', 'Started');
    expect(await gated('bug/the-slice', work, 'git push -u origin bug/the-slice')).toBe(EXIT.refuse);
    expect(await gated('bug/the-slice', work, 'git push')).toBe(EXIT.refuse);
    expect(git(work, 'ls-remote', '--heads', 'origin').trim()).toBe('');

    git(work, 'checkout', 'main');
    expect(await gated('main', work, 'git push origin main')).toBe(EXIT.allow);
    expect(git(work, 'ls-remote', '--heads', 'origin')).toContain('refs/heads/main');
    expect(git(work, 'ls-remote', '--heads', 'origin')).not.toContain('bug/the-slice');
  });

  it('allows everything outside a brief-only run', async () => {
    delete process.env.PLOT_BRIEF_ONLY;
    process.env.PLOT_BRIEF_BRANCH = 'bug/the-slice';
    const gate = briefPushGateOf({ currentBranch: async () => 'bug/the-slice', defaultBranch: async () => 'main' });
    expect(await runGates([gate], 'all', 'git push -u origin bug/the-slice', () => {})).toBe(EXIT.allow);
  });

  /** The exit code for `command` with `currentBranch` answering per directory. */
  const decide = async (command: string, branchOf: (cwd: string) => string, defaultBranch: () => Promise<string> = async () => 'main') => {
    const gate = briefPushGateOf({ currentBranch: async (cwd) => branchOf(cwd), defaultBranch });
    return runGates([gate], 'all', command, () => {});
  };

  it('refuses a push of another branch where no brief branch is named', async () => {
    process.env.PLOT_BRIEF_ONLY = '1';
    delete process.env.PLOT_BRIEF_BRANCH;
    expect(await decide('git push -u origin bug/x', () => 'main')).toBe(EXIT.refuse);
    expect(await decide('git push --all', () => 'main')).toBe(EXIT.refuse);
    expect(await decide('git push --mirror origin', () => 'main')).toBe(EXIT.refuse);
    expect(await decide('git push origin main', () => 'bug/x')).toBe(EXIT.allow);
    expect(await decide('git push origin --delete bug/x', () => 'main')).toBe(EXIT.allow);
  });

  it('refuses every push where no brief branch is named and the default branch does not read', async () => {
    process.env.PLOT_BRIEF_ONLY = '1';
    delete process.env.PLOT_BRIEF_BRANCH;
    expect(await decide('git push origin main', () => 'main', async () => '')).toBe(EXIT.refuse);
    expect(
      await decide('git push origin main', () => 'main', async () => {
        throw new Error('no git');
      }),
    ).toBe(EXIT.refuse);
  });

  it('reads the branch of the directory a cd places the push in', async () => {
    process.env.PLOT_BRIEF_ONLY = '1';
    process.env.PLOT_BRIEF_BRANCH = 'bug/the-slice';
    const branchOf = (cwd: string) => (cwd === '/wt' ? 'bug/the-slice' : 'main');
    expect(await decide('cd /wt && git push', branchOf)).toBe(EXIT.refuse);
    expect(await decide('git -C /wt push origin HEAD', branchOf)).toBe(EXIT.refuse);
    expect(await decide('git push', branchOf)).toBe(EXIT.allow);
  });

  it('refuses a push of the checked-out branch in a directory the text does not give', async () => {
    process.env.PLOT_BRIEF_ONLY = '1';
    process.env.PLOT_BRIEF_BRANCH = 'bug/the-slice';
    expect(await decide('cd "$wt" && git push', () => 'main')).toBe(EXIT.refuse);
  });
});
