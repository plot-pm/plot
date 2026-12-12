// `resetOnto`'s refusal reason, asserted against a real repository.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { treesGit } from '../src/adapters/trees/trees-git.ts';

const git = (cwd: string, args: readonly string[]): string =>
  execFileSync('git', [...args], { cwd, encoding: 'utf8' });

describe('treesGit.resetOnto: a refusal names its git cause', () => {
  let desk = '';
  let other = '';

  beforeAll(() => {
    desk = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-trees-git-desk-')));
    git(desk, ['init', '--quiet', '--initial-branch=main']);
    git(desk, ['config', 'user.email', 'test@example.com']);
    git(desk, ['config', 'user.name', 'Test']);
    fs.writeFileSync(path.join(desk, 'a.txt'), 'one\n');
    git(desk, ['add', '-A']);
    git(desk, ['commit', '--quiet', '-m', 'first']);
    other = path.join(fs.realpathSync(os.tmpdir()), `plot-trees-git-other-${process.pid}-${Date.now()}`);
    git(desk, ['worktree', 'add', '--quiet', '-b', 'bug/held', other, 'main']);
  });

  afterAll(() => {
    if (other) fs.rmSync(other, { recursive: true, force: true });
    if (desk) fs.rmSync(desk, { recursive: true, force: true });
  });

  const trees = () => treesGit({ repoRoot: desk, scriptDir: path.join(desk, 'scripts') });

  it('answers failed with the checkout stderr where the base does not exist', async () => {
    const result = await trees().resetOnto(desk, 'bug/x', 'origin/no-such-base');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/no-such-base/);
    expect((result.reason ?? '').length).toBeLessThanOrEqual(200);
    expect(result.reason).not.toMatch(/\n/);
  });

  it('answers failed naming the worktree that holds the branch', async () => {
    const result = await trees().resetOnto(desk, 'bug/held', 'main');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/already (checked out|used by worktree)/);
    expect(result.reason).toContain(other);
  });
});
