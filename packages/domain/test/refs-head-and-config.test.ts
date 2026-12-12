import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { refsGit } from '../src/adapters/refs/refs-git.js';

/** `Refs.headOf` and `Refs.configValue` against a real repository and a plain directory. */

const git = (cwd: string, args: readonly string[]): string =>
  execFileSync('git', [...args], { cwd, encoding: 'utf8' }).trim();

let root = '';
let repo = '';
let plain = '';

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-head-config-'));
  repo = path.join(root, 'repo');
  plain = path.join(root, 'plain');
  fs.mkdirSync(repo);
  fs.mkdirSync(plain);
  git(repo, ['init', '--quiet', '--initial-branch=main']);
  git(repo, ['config', 'user.email', 'test@example.com']);
  git(repo, ['config', 'user.name', 'Jo Tester']);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '--quiet', '-m', 'first']);
  process.env.GIT_CEILING_DIRECTORIES = root;
});

afterAll(() => {
  delete process.env.GIT_CEILING_DIRECTORIES;
  fs.rmSync(root, { recursive: true, force: true });
});

const refsAt = (dir: string) => refsGit({ repoRoot: dir, scriptDir: dir }, undefined, undefined, null);

describe('refsGit: headOf and configValue', () => {
  it('headOf answers the HEAD commit of a repository directory', async () => {
    expect(await refsAt(repo).headOf(repo)).toEqual({ ok: true, value: git(repo, ['rev-parse', 'HEAD']) });
  });

  it('headOf answers unaskable for a directory in no repository', async () => {
    const answer = await refsAt(repo).headOf(plain);
    expect(answer.ok).toBe(false);
    expect(answer.ok ? '' : answer.why).toBe('unaskable');
  });

  it('configValue answers the configured value', async () => {
    expect(await refsAt(repo).configValue('user.name')).toEqual({ ok: true, value: 'Jo Tester' });
  });

  it('configValue answers null for an unset key', async () => {
    expect(await refsAt(repo).configValue('plot.never-set')).toEqual({ ok: true, value: null });
  });

  it('configValue answers unaskable outside a repository', async () => {
    const answer = await refsAt(plain).configValue('user.name');
    expect(answer.ok).toBe(false);
    expect(answer.ok ? '' : answer.why).toBe('unaskable');
  });
});
