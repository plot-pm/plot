// Contract test for /plot-init's adoption commit (#4416).
//
// The subject is a real run in a scratch repository: `plot-write-config.sh`
// stores the snapshot before its first write, the test writes what steps 3 and
// 4 write, and `plot-adopt.mjs commit` commits the difference. No writer names
// a path to the command; every expectation is read back from git.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const bundle = path.join(scripts, 'board', 'plot-adopt.mjs');

const made: string[] = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'core.excludesFile=/dev/null', ...args], { encoding: 'utf8', cwd });

const env = (over: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => {
  const base: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    PLOT_BUDGET_ACCOUNT: 'ada',
    PLOT_PLUGIN_ROOT: '/nonexistent-plugin-root',
    PLOT_NPM_BIN: '/nonexistent-npm-bin',
  };
  delete base.PLOT_UNATTENDED;
  delete base.PLOT_SCRIPTS_DIR;
  return { ...base, ...over };
};

/** A repository whose one commit holds the given files, or no commit where `files` is null. */
const sandbox = (label: string, files: Record<string, string> | null): string => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-init-commit-${label}-`)));
  made.push(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Ada Lovelace');
  git(root, 'config', 'commit.gpgsign', 'false');
  if (files !== null) {
    for (const [p, content] of Object.entries(files)) write(root, p, content);
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'init');
  }
  return root;
};

const write = (root: string, rel: string, content: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
};

/** Runs `plot-write-config.sh` for a single person. */
const adopt = (root: string, ...extra: string[]): { status: number | null; stdout: string } => {
  const file = path.join(os.tmpdir(), `plot-answers-${path.basename(root)}.json`);
  made.push(file);
  fs.writeFileSync(file, JSON.stringify({ definitionOfDone: ['test'], worktreeRoot: '' }));
  const r = spawnSync(path.join(scripts, 'plot-write-config.sh'), ['--answers', file, '--repo', root, ...extra], {
    encoding: 'utf8',
    env: env(),
  });
  return { status: r.status, stdout: r.stdout };
};

/** What step 3 writes: the two `.gitkeep` files and the template. */
const skeleton = (root: string): void => {
  write(root, 'docs/plans/active/.gitkeep', '');
  write(root, 'docs/plans/delivered/.gitkeep', '');
  write(root, '.plot/templates/plan.md', '# Plan\n');
};

interface Answer {
  status: number | null;
  out: Record<string, unknown>;
  stderr: string;
}

const commit = (root: string, args: string[] = [], over: NodeJS.ProcessEnv = {}): Answer => {
  const r = spawnSync('node', [bundle, 'commit', ...args], { cwd: root, encoding: 'utf8', env: env(over) });
  const line = r.stdout.trim();
  return { status: r.status, out: line === '' ? {} : (JSON.parse(line) as Record<string, unknown>), stderr: r.stderr };
};

const snapshotFile = (root: string): string => path.join(root, '.plot', 'state', 'adoption.json');
const headFiles = (root: string): string[] => git(root, 'show', '--name-only', '--format=', 'HEAD').split('\n').filter(Boolean).sort();
const status = (root: string): string => git(root, 'status', '--porcelain', '--untracked-files=all');

test('commits what init wrote and leaves the person’s CLAUDE.md edit uncommitted', () => {
  const root = sandbox('claude', { 'CLAUDE.md': '# t\n', 'src/foo.ts': 'a\n' });
  write(root, 'CLAUDE.md', '# t\n\nmy edit\n');
  write(root, 'src/foo.ts', 'b\n');
  write(root, 'staged.txt', 's\n');
  git(root, 'add', 'staged.txt');
  assert.equal(adopt(root).status, 0);
  assert.ok(fs.existsSync(snapshotFile(root)), 'the snapshot is stored');
  skeleton(root);

  const dry = commit(root, ['--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(dry.out.sha, undefined, 'a dry run carries no sha');
  const committed = ['.gitignore', '.plot/templates/plan.md', 'docs/plans/active/.gitkeep', 'docs/plans/delivered/.gitkeep'];
  assert.deepEqual(dry.out.committed, committed);
  assert.deepEqual(dry.out.left, [{ path: 'CLAUDE.md', reason: 'dirty-before' }]);
  assert.equal(git(root, 'rev-list', '--count', 'HEAD').trim(), '1', 'a dry run commits nothing');

  const done = commit(root, ['--expect', String(dry.out.listId), '--subject', 'chore: adopt Plot']);
  assert.equal(done.status, 0, done.stderr);
  assert.equal(done.out.sha, git(root, 'rev-parse', 'HEAD').trim());
  assert.equal(done.out.branch, 'main');
  assert.deepEqual(headFiles(root), committed);
  assert.equal(git(root, 'log', '-1', '--format=%s').trim(), 'chore: adopt Plot');
  assert.match(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /my edit/);
  assert.deepEqual(status(root).split('\n').filter(Boolean).sort(), ['A  staged.txt', ' M CLAUDE.md', ' M src/foo.ts'].sort());
  assert.ok(!JSON.stringify(done.out).includes('src/foo.ts'), 'an untouched dirty path is named nowhere');
});

test('an untracked CLAUDE.md and an edited settings file merged into go to left; a new README is committed', () => {
  const root = sandbox('untracked', { 'README.md': 'r\n', '.claude/settings.json': '{}\n' });
  write(root, 'CLAUDE.md', '# never committed\n');
  write(root, '.claude/settings.json', '{"mine":true}\n');
  assert.equal(adopt(root).status, 0);
  skeleton(root);
  write(root, '.claude/settings.json', '{"mine":true,"plugins":{}}\n');
  write(root, 'docs/plans/README.md', '# Plans\n');
  const dry = commit(root, ['--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(dry.out.left, [
    { path: '.claude/settings.json', reason: 'dirty-before' },
    { path: 'CLAUDE.md', reason: 'dirty-before' },
  ]);
  assert.ok((dry.out.committed as string[]).includes('docs/plans/README.md'));
  assert.ok(!(dry.out.committed as string[]).includes('CLAUDE.md'));
});

test('an ignored .claude/settings.json is in neither list and the rest commits', () => {
  const root = sandbox('ignored', { 'CLAUDE.md': '# t\n', '.gitignore': '.claude/\n' });
  assert.equal(adopt(root).status, 0);
  skeleton(root);
  write(root, '.claude/settings.json', '{}\n');
  const done = commit(root);
  assert.equal(done.status, 0, done.stderr);
  assert.ok(!JSON.stringify(done.out).includes('.claude/settings.json'));
  assert.deepEqual(done.out.left, []);
  assert.deepEqual(headFiles(root), ['.gitignore', '.plot/templates/plan.md', 'CLAUDE.md', 'docs/plans/active/.gitkeep', 'docs/plans/delivered/.gitkeep']);
  assert.equal(status(root), '');
});

test('only left paths beside a staged file refuse nothing-to-commit and run no commit', () => {
  const root = sandbox('nothing', {
    'CLAUDE.md': '# t\n',
    '.gitignore': 'node_modules/\n',
    'docs/plans/active/.gitkeep': '',
    'docs/plans/delivered/.gitkeep': '',
    '.plot/templates/plan.md': '# Plan\n',
    'staged.txt': 'a\n',
  });
  write(root, 'CLAUDE.md', '# t\n\nedit\n');
  write(root, '.gitignore', 'node_modules/\ndist/\n');
  write(root, 'staged.txt', 'b\n');
  git(root, 'add', 'staged.txt');
  assert.equal(adopt(root).status, 0);
  const dry = commit(root, ['--dry-run']);
  assert.equal(dry.status, 1);
  assert.equal(dry.out.reason, 'nothing-to-commit');
  assert.deepEqual(dry.out.left, [
    { path: '.gitignore', reason: 'dirty-before' },
    { path: 'CLAUDE.md', reason: 'dirty-before' },
  ]);
  const real = commit(root);
  assert.equal(real.out.reason, 'nothing-to-commit');
  assert.equal(git(root, 'rev-list', '--count', 'HEAD').trim(), '1');
  assert.match(status(root), /^M {2}staged\.txt$/m);
});

test('a repository with no commit stores head null and gets its first commit', () => {
  const root = sandbox('unborn', null);
  write(root, 'CLAUDE.md', '# t\n');
  assert.equal(adopt(root).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(snapshotFile(root), 'utf8')).head, null);
  skeleton(root);
  const done = commit(root);
  assert.equal(done.status, 0, done.stderr);
  assert.equal(done.out.branch, 'main');
  assert.deepEqual(done.out.left, [{ path: 'CLAUDE.md', reason: 'dirty-before' }]);
  assert.deepEqual(headFiles(root), ['.gitignore', '.plot/templates/plan.md', 'docs/plans/active/.gitkeep', 'docs/plans/delivered/.gitkeep']);
});

test('a commit made after the snapshot refuses head-moved, also from no commit', () => {
  for (const files of [{ 'CLAUDE.md': '# t\n' }, null]) {
    const root = sandbox('moved', files);
    if (files === null) write(root, 'CLAUDE.md', '# t\n');
    assert.equal(adopt(root).status, 0);
    git(root, 'commit', '-q', '--allow-empty', '-m', 'later');
    skeleton(root);
    const r = commit(root);
    assert.equal(r.status, 1);
    assert.equal(r.out.reason, 'head-moved');
    assert.equal(git(root, 'log', '-1', '--format=%s').trim(), 'later');
  }
});

test('a dry run and a refused adoption store no record, and commit refuses no-record', () => {
  const root = sandbox('dry', { 'CLAUDE.md': '# t\n' });
  assert.equal(adopt(root, '--dry-run').status, 0);
  assert.equal(fs.existsSync(snapshotFile(root)), false);
  const adopted = sandbox('adopted', { 'CLAUDE.md': '# t\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n' });
  assert.equal(adopt(adopted).status, 1);
  assert.equal(fs.existsSync(snapshotFile(adopted)), false);
  const r = commit(adopted);
  assert.equal(r.status, 1);
  assert.equal(r.out.reason, 'no-record');
});

test('a path written after the dry run refuses list-changed and prints the current list', () => {
  const root = sandbox('changed', { 'CLAUDE.md': '# t\n' });
  assert.equal(adopt(root).status, 0);
  skeleton(root);
  const dry = commit(root, ['--dry-run']);
  write(root, 'late.txt', 'saved while the question was open\n');
  const r = commit(root, ['--expect', String(dry.out.listId)]);
  assert.equal(r.status, 1);
  assert.equal(r.out.reason, 'list-changed');
  assert.ok((r.out.committed as string[]).includes('late.txt'));
  assert.equal(git(root, 'rev-list', '--count', 'HEAD').trim(), '1');
});

test('PLOT_UNATTENDED=1 refuses unattended before it reads, and a failing hook gives commit-failed', () => {
  const root = sandbox('hook', { 'CLAUDE.md': '# t\n' });
  const none = commit(root, [], { PLOT_UNATTENDED: '1' });
  assert.equal(none.out.reason, 'unattended', 'refused before it found there is no record');
  assert.equal(adopt(root).status, 0);
  skeleton(root);
  const hook = path.join(root, '.git', 'hooks', 'pre-commit');
  fs.writeFileSync(hook, '#!/bin/sh\necho "subject refused by policy" >&2\nexit 1\n');
  fs.chmodSync(hook, 0o755);
  const r = commit(root);
  assert.equal(r.status, 1);
  assert.equal(r.out.reason, 'commit-failed');
  assert.equal(r.out.detail, 'subject refused by policy');
  assert.equal(git(root, 'rev-list', '--count', 'HEAD').trim(), '1');
  assert.match(status(root), /^\?\? docs\/plans\/active\/\.gitkeep$/m);
  assert.match(status(root), /^ M CLAUDE\.md$/m);
});
