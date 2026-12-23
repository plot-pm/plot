// Contract test for skills/plot/scripts/board/plot-local-checks.mjs — the
// checks a branch's change needs, run as an agent runs it: in a repository,
// with the config in its CLAUDE.md, the branch against its base and the
// working tree both read.
//
// This is the second slice of
// docs/plans/2026-10-02-an-agent-runs-the-tests-its-change-touches.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'board', 'plot-local-checks.mjs');
const repoRoot = path.join(here, '..', '..');
const vitestBin = path.join(repoRoot, 'packages', 'domain', 'node_modules', '.bin', 'vitest');
const vitestPkg = path.join(repoRoot, 'packages', 'domain', 'node_modules', 'vitest');

const CONFIG = [
  '# Sandbox',
  '',
  '## Plot Config',
  '',
  '- **Local checks:** test/*.test.mjs = node --test {tests}; src/** = echo typecheck',
  '- **Local checks limit:** 2',
  '- **CI suites:** pnpm run test:all',
  '',
].join('\n');

/**
 * `vitest related` resolves its own project root through `realpath`
 * internally and compares it against the literal `--run` argument; given a
 * symlinked path it reports no related test and exits 0 (#1317). `node --test
 * <file>` runs the file it is given directly and has no such comparison, so it
 * cannot expose this failure — only a `vitest related`-style check can.
 */
const CONFIG_VITEST = [
  '# Sandbox',
  '',
  '## Plot Config',
  '',
  `- **Local checks:** src/** = ${vitestBin} related --run {changed}`,
  '',
].join('\n');

/**
 * A repository whose `origin` is itself, so `origin/main...HEAD` reads with no
 * network. Main holds a script, two tests naming it and a generated file; the
 * branch changes the script and the generated file and leaves one file
 * uncommitted. An ignored bundle input map holds one row, as a board build
 * leaves it.
 */
const MAP = 'packages/board/dist/bundle-inputs.json';

const sandbox = (config = CONFIG, repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-local-checks-'))) => {
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
  const write = (file: string, content: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), content);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  write('CLAUDE.md', config);
  write('.gitattributes', 'gen/*.mjs -merge\n');
  write('src/tool.sh', 'echo tool\n');
  write('src/wide.sh', 'echo wide\n');
  write('gen/bundle.mjs', '// generated\n');
  write('test/tool.test.mjs', "// runs src/tool.sh\n");
  write('test/other.test.mjs', "// unrelated\n");
  write('test/w1.test.mjs', '// wide.sh\n');
  write('test/w2.test.mjs', '// wide.sh\n');
  write('test/w3.test.mjs', '// wide.sh\n');
  write('docs/note.md', 'a note\n');
  write('.gitignore', 'packages/board/dist/\n');
  write(MAP, JSON.stringify([{ shipped: 'skills/plot/scripts/board/plot-tool.mjs', inputs: ['src/tool.sh'] }]));
  git('add', '-A');
  git('commit', '-q', '-m', 'main');
  git('remote', 'add', 'origin', repo);
  git('fetch', '-q', 'origin');
  git('remote', 'set-head', 'origin', 'main');
  git('checkout', '-q', '-b', 'feature/x');
  write('src/tool.sh', 'echo changed\n');
  write('gen/bundle.mjs', '// regenerated\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'branch');
  write('docs/note.md', 'an uncommitted edit\n');
  write('src/wide.sh', 'echo wider\n');
  return repo;
};

const runIn = (cwd: string, ...args: string[]) => {
  const env = { ...process.env };
  delete env.PLOT_REPO_ROOT;
  return spawnSync('node', [bundle, ...args], { cwd, encoding: 'utf8', timeout: 60_000, env });
};

test('the bundle prints the selected tests, the glob check, and the report for a branch and its working tree', () => {
  const repo = sandbox();
  try {
    const res = runIn(repo);
    assert.equal(res.status, 0, res.stderr);
    const real = fs.realpathSync(repo);
    const lines = res.stdout.trim().split('\n');
    assert.deepEqual(lines, [
      '# base: origin/main (nearest: HEAD is 1 commit past it)',
      `node --test ${real}/test/tool.test.mjs`,
      'echo typecheck',
      '# CI runs these: src/wide.sh is named by 3 test files',
      '# untested here, CI runs it: docs/note.md',
      '# CI suites: pnpm run test:all',
      'summary: commands=2 tests=1 over_limit=1 untested=1',
    ]);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('the generated file selects nothing and is not reported', () => {
  const repo = sandbox();
  try {
    const res = runIn(repo);
    assert.doesNotMatch(res.stdout, /gen\/bundle\.mjs/, res.stdout);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('outside a git repository the bundle exits 2 and says so', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-local-checks-norepo-'));
  try {
    const res = runIn(dir);
    assert.equal(res.status, 2, res.stdout + res.stderr);
    assert.match(res.stderr, /not inside a git repository/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * A repository whose check runs `vitest related`, under its own `mkdtemp`
 * directory, plus a symlink to that directory elsewhere in `TMPDIR`. `cwd` is
 * the symlink, so a caller that normalises only one of `root`/`cwd` is
 * exercised: `os.tmpdir()` is already a symlink on macOS, so `sandbox()`
 * above sits in the symlinked case too, but it cannot prove which side a fix
 * resolved — this fixture controls both names, and its check command is the
 * one (`vitest related`) that actually fails silently on a symlinked path.
 */
const vitestSandbox = () => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-local-checks-vitest-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', target, ...args], { stdio: 'ignore' });
  const write = (file: string, content: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
    fs.mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
    fs.writeFileSync(path.join(target, file), content);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  write('CLAUDE.md', CONFIG_VITEST);
  write('vitest.config.mjs', 'export default { test: { globals: false } };\n');
  write('src/a.mjs', 'export const a = 1;\n');
  write('test/a.test.mjs', [
    "import { describe, it, expect } from 'vitest';",
    "import { a } from '../src/a.mjs';",
    "describe('a', () => { it('is 2', () => { expect(a).toBe(2); }); });",
    '',
  ].join('\n'));
  fs.mkdirSync(path.join(target, 'node_modules'), { recursive: true });
  fs.symlinkSync(vitestPkg, path.join(target, 'node_modules', 'vitest'));
  write('.gitignore', 'packages/board/dist/\n');
  write(MAP, JSON.stringify([{ shipped: 'skills/plot/scripts/board/plot-a.mjs', inputs: ['src/a.mjs'] }]));
  git('add', '-A');
  git('commit', '-q', '-m', 'main');
  git('remote', 'add', 'origin', target);
  git('fetch', '-q', 'origin');
  git('remote', 'set-head', 'origin', 'main');
  git('checkout', '-q', '-b', 'feature/x');
  write('src/a.mjs', 'export const a = 2;\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'branch');

  const link = path.join(os.tmpdir(), `plot-local-checks-vitest-link-${path.basename(target)}`);
  fs.symlinkSync(target, link);
  return { target, link };
};

type VitestSandbox = { target: string; link: string };

const removeVitestSandbox = ({ target, link }: VitestSandbox) => {
  fs.rmSync(link, { force: true });
  fs.rmSync(target, { recursive: true, force: true });
};

test('a worktree reached through a symlinked directory prints the real path, and the command finds its test', () => {
  const pair = vitestSandbox();
  try {
    const res = runIn(pair.link);
    assert.equal(res.status, 0, res.stderr);
    const real = fs.realpathSync(pair.target);
    const line = res.stdout.trim().split('\n')[1];
    assert.equal(line, `${vitestBin} related --run ${real}/src/a.mjs`);
    assert.notEqual(real, pair.link, 'the fixture must actually differ by symlink, or this proves nothing');

    const run = spawnSync(vitestBin, ['related', '--run', `${real}/src/a.mjs`], {
      cwd: pair.link,
      encoding: 'utf8',
    });
    assert.match(
      run.stderr + run.stdout,
      /1 passed/,
      'the printed command must find and pass the test, not just print a path',
    );
  } finally {
    removeVitestSandbox(pair);
  }
});

/**
 * The seam where a root can arrive unresolved: `git rev-parse --show-toplevel`.
 * Git on this machine already prints the real path, so a `git` on PATH stands
 * in for one that reports the symlink it was reached through. Every other
 * git call goes to the real binary.
 */
const gitReporting = (toplevel: string) => {
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-local-checks-shim-'));
  const shim = path.join(dir, 'git');
  fs.writeFileSync(
    shim,
    `#!/bin/sh\nif [ "$1" = rev-parse ] && [ "$2" = --show-toplevel ]; then echo '${toplevel}'; exit 0; fi\nexec '${real}' "$@"\n`,
    { mode: 0o755 },
  );
  return dir;
};

test('a root reported through a symlink is printed as its real path, and the command finds its test', () => {
  const pair = vitestSandbox();
  const shim = gitReporting(pair.link);
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${shim}${path.delimiter}${process.env.PATH}` };
    delete env.PLOT_REPO_ROOT;
    const res = spawnSync('node', [bundle], { cwd: pair.link, encoding: 'utf8', timeout: 60_000, env });
    assert.equal(res.status, 0, res.stderr);
    const real = fs.realpathSync(pair.target);
    assert.notEqual(real, pair.link, 'the fixture must differ by symlink, or this proves nothing');
    const line = res.stdout.trim().split('\n')[1];
    assert.equal(line, `${vitestBin} related --run ${real}/src/a.mjs`);
  } finally {
    fs.rmSync(shim, { recursive: true, force: true });
    removeVitestSandbox(pair);
  }
});

test('a repository at a real path, with no symlink in it, prints that path as given', () => {
  // `os.tmpdir()` is a symlink on macOS, so the control resolves its directory first.
  const repo = sandbox(CONFIG, fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-local-checks-'))));
  try {
    assert.equal(fs.realpathSync(repo), repo, 'the control path holds a symlink, so it proves nothing');
    const res = runIn(repo);
    assert.equal(res.status, 0, res.stderr);
    const line = res.stdout.trim().split('\n')[1];
    assert.equal(line, `node --test ${repo}/test/tool.test.mjs`);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a deleted file still appears in the report though it has no real path of its own', () => {
  const repo = sandbox();
  try {
    fs.rmSync(path.join(repo, 'docs/note.md'));
    execFileSync('git', ['-C', repo, 'rm', '-q', '--cached', 'docs/note.md'], { stdio: 'ignore' });
    const res = runIn(repo);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /# untested here, CI runs it: docs\/note\.md/);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

const runCi = (cwd: string, ...args: string[]) => {
  const env = { ...process.env };
  delete env.PLOT_REPO_ROOT;
  return spawnSync('node', [bundle, '--ci', ...args], { cwd, encoding: 'utf8', timeout: 60_000, env });
};

test('--ci prints the selection as JSON: every naming test with no limit, the always checks, and the untested paths', () => {
  const repo = sandbox();
  try {
    const res = runCi(repo);
    assert.equal(res.status, 0, res.stderr);
    const real = fs.realpathSync(repo);
    const selection = JSON.parse(res.stdout);
    assert.deepEqual(selection.suites, ['src', 'test']);
    assert.deepEqual(selection.tests, ['test/tool.test.mjs', 'test/w1.test.mjs', 'test/w2.test.mjs', 'test/w3.test.mjs']);
    assert.deepEqual(selection.checks, [
      {
        suite: 'test',
        command: `node --test ${real}/test/tool.test.mjs ${real}/test/w1.test.mjs ${real}/test/w2.test.mjs ${real}/test/w3.test.mjs`,
        tests: ['test/tool.test.mjs', 'test/w1.test.mjs', 'test/w2.test.mjs', 'test/w3.test.mjs'],
        always: false,
      },
      { suite: 'src', command: 'echo typecheck', tests: [], always: true },
    ]);
    assert.equal(selection.corpus, false);
    assert.deepEqual(selection.untested, ['docs/note.md']);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('--ci answers corpus for a changed plan, sprint or .plot/ file read from --files', () => {
  const repo = sandbox();
  const list = path.join(repo, '.git', 'changed.txt');
  try {
    for (const file of ['docs/plans/2026-10-30-x.md', 'docs/sprints/w44.md', '.plot/briefs/x.md']) {
      fs.writeFileSync(list, `${file}\n`);
      const res = runCi(repo, '--files', list);
      assert.equal(res.status, 0, res.stderr);
      const selection = JSON.parse(res.stdout);
      assert.equal(selection.corpus, true, file);
      assert.ok(selection.suites.includes('corpus'), file);
      assert.deepEqual(selection.untested, [], file);
    }
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a plan-only change prints the plan-only line and no test command, and --ci answers planOnly', () => {
  const repo = sandbox();
  const list = path.join(repo, '.git', 'changed.txt');
  try {
    fs.writeFileSync(path.join(repo, 'test', 'parser.test.mjs'), '// plot-reads: docs/plans\n// runs panel.md\n');
    fs.writeFileSync(list, 'docs/plans/x.md\n.plot/panels/y/panel.md\ndocs/stories/s/DESIGN.md\n');
    const res = runIn(repo, '--files', list);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^# plan-only change: CI runs gates only$/m, res.stdout);
    assert.doesNotMatch(res.stdout, /^node --test/m, res.stdout);
    assert.match(res.stdout, /^summary: commands=0 tests=0 /m, res.stdout);
    const ci = runCi(repo, '--files', list);
    assert.equal(ci.status, 0, ci.stderr);
    assert.equal(JSON.parse(ci.stdout).planOnly, true);
    fs.writeFileSync(list, 'docs/plans/x.md\nsrc/tool.sh\n');
    assert.equal(JSON.parse(runCi(repo, '--files', list).stdout).planOnly, false);
    assert.doesNotMatch(runIn(repo, '--files', list).stdout, /plan-only change/);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a plan-only change under the plan directory prints the estate reader commands; a story change alone prints none', () => {
  const repo = sandbox();
  const list = path.join(repo, '.git', 'changed.txt');
  const readers = ['branch-claims', 'plan-shape-blind', 'plan-store', 'sprint-item', 'sprint-score', 'slice-chain', 'slice-pr-annotation'];
  try {
    fs.writeFileSync(path.join(repo, 'test', 'parser.test.mjs'), '// plot-reads: docs/plans\n');
    fs.mkdirSync(path.join(repo, 'packages', 'domain', 'corpus'), { recursive: true });
    for (const name of readers) fs.writeFileSync(path.join(repo, 'packages', 'domain', 'corpus', `${name}.corpus.test.ts`), '// reads\n');
    execFileSync('git', ['-C', repo, 'add', '-A'], { stdio: 'ignore' });
    execFileSync('git', ['-C', repo, 'commit', '-q', '-m', 'readers'], { stdio: 'ignore' });
    const real = fs.realpathSync(repo);
    fs.writeFileSync(list, 'docs/plans/x.md\n');
    const res = runIn(repo, '--files', list);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^# plan-only change: CI runs gates and the estate readers$/m, res.stdout);
    assert.ok(res.stdout.split('\n').includes(`node --test ${real}/test/parser.test.mjs`), res.stdout);
    const corpus = `pnpm --filter @plot-pm/domain exec vitest run --config vitest.corpus.config.ts ${readers.map((name) => `corpus/${name}.corpus.test.ts`).join(' ')}`;
    assert.ok(res.stdout.split('\n').includes(corpus), res.stdout);
    const ci = runCi(repo, '--corpus', 'packages/domain/corpus/**', '--files', list);
    assert.equal(ci.status, 0, ci.stderr);
    assert.deepEqual(JSON.parse(ci.stdout).planOnlyReaders, {
      contracts: ['test/parser.test.mjs'],
      corpus: readers.map((name) => `packages/domain/corpus/${name}.corpus.test.ts`),
    });

    fs.writeFileSync(list, 'docs/stories/s/DESIGN.md\n');
    const story = runIn(repo, '--files', list);
    assert.equal(story.status, 0, story.stderr);
    assert.match(story.stdout, /^# plan-only change: CI runs gates only$/m, story.stdout);
    assert.doesNotMatch(story.stdout, /^node --test|vitest/m, story.stdout);
    assert.deepEqual(JSON.parse(runCi(repo, '--corpus', 'packages/domain/corpus/**', '--files', list).stdout).planOnlyReaders, {
      contracts: [],
      corpus: [],
    });
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a plan-only change keeps a declared check with no {tests} and drops one with {tests}', () => {
  const config = [
    '## Plot Config',
    '',
    '- **Local checks:** docs/** = echo check-plan {changed}; docs/** = node --test {tests}; ** = echo gates',
    '',
  ].join('\n');
  const repo = sandbox(config);
  const list = path.join(repo, '.git', 'changed.txt');
  try {
    fs.writeFileSync(path.join(repo, 'test', 'plan.test.mjs'), '// runs docs/plans/x.md\n');
    fs.writeFileSync(list, 'docs/plans/x.md\n');
    const res = runIn(repo, '--files', list);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^# plan-only change: CI runs gates only$/m, res.stdout);
    assert.match(res.stdout, /^echo check-plan .*docs\/plans\/x\.md$/m, res.stdout);
    assert.match(res.stdout, /^echo gates$/m, res.stdout);
    assert.doesNotMatch(res.stdout, /^node --test/m, res.stdout);
    assert.match(res.stdout, /^summary: commands=2 tests=0 /m, res.stdout);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('--ci with an unknown argument exits 2', () => {
  const repo = sandbox();
  try {
    const res = runCi(repo, '--nope');
    assert.equal(res.status, 2, res.stdout + res.stderr);
    assert.match(res.stderr, /usage: plot-local-checks\.mjs \[--ci \[--corpus <glob>\]\] \[--files <path>\]/);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('--ci --corpus selects the corpus tests that name a changed script, and only those', () => {
  const repo = sandbox();
  const list = path.join(repo, '.git', 'changed.txt');
  try {
    fs.mkdirSync(path.join(repo, 'corpus'));
    fs.writeFileSync(path.join(repo, 'corpus', 'tool.corpus.test.ts'), "// runs src/tool.sh\n");
    fs.writeFileSync(path.join(repo, 'corpus', 'other.corpus.test.ts'), '// unrelated\n');
    execFileSync('git', ['-C', repo, 'add', 'corpus'], { stdio: 'ignore' });
    execFileSync('git', ['-C', repo, 'commit', '-q', '-m', 'corpus'], { stdio: 'ignore' });
    fs.writeFileSync(list, 'src/tool.sh\n');
    const named = JSON.parse(runCi(repo, '--corpus', 'corpus/**', '--files', list).stdout);
    assert.equal(named.corpus, false);
    assert.deepEqual(named.corpusTests, ['corpus/tool.corpus.test.ts']);
    assert.ok(named.suites.includes('corpus'));
    const without = JSON.parse(runCi(repo, '--files', list).stdout);
    assert.deepEqual(without.corpusTests, []);
    assert.ok(!without.suites.includes('corpus'));
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('--corpus without --ci exits 2', () => {
  const repo = sandbox();
  try {
    const env = { ...process.env };
    delete env.PLOT_REPO_ROOT;
    const res = spawnSync('node', [bundle, '--corpus', 'corpus/**'], { cwd: repo, encoding: 'utf8', timeout: 60_000, env });
    assert.equal(res.status, 2, res.stdout + res.stderr);
    assert.match(res.stderr, /unknown argument --corpus/);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

/**
 * `feature/x` branches off `sprint/s1`, which holds a change to `src/wide.sh`
 * of its own; the plan naming `feature/x` carries `Sprint: s1`.
 */
const sprintSandbox = () => {
  const repo = sandbox();
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
  const write = (file: string, content: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), content);
  };
  git('checkout', '-q', '-f', 'main');
  git('clean', '-fdq');
  git('checkout', '-q', '-b', 'sprint/s1');
  write('src/wide.sh', 'echo sprint\n');
  write('test/own.test.mjs', '// wide.sh\n');
  write(
    'docs/plans/2026-11-01-x.md',
    [
      '# X',
      '',
      '## Status',
      '',
      '- **State:** Approved',
      '- **Type:** feature',
      '- **Sprint:** s1',
      '',
      '## Slices',
      '',
      '### Slice',
      '',
      '- `feature/x` — the slice',
      '',
    ].join('\n'),
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'sprint');
  git('fetch', '-q', 'origin');
  git('checkout', '-q', '-B', 'feature/x');
  write('src/tool.sh', 'echo slice\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'slice');
  return repo;
};

test('a slice branch off its sprint branch prints only the slice\'s tests; --base main prints the sprint\'s too', () => {
  const repo = sprintSandbox();
  try {
    const real = fs.realpathSync(repo);
    const own = runIn(repo);
    assert.equal(own.status, 0, own.stderr);
    assert.match(own.stdout, new RegExp(`node --test ${real}/test/tool\\.test\\.mjs\\n`), own.stdout);
    assert.doesNotMatch(own.stdout, /own\.test\.mjs/, own.stdout);
    const wide = runIn(repo, '--base', 'main');
    assert.equal(wide.status, 0, wide.stderr);
    assert.match(wide.stdout, /own\.test\.mjs/, wide.stdout);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a branch off a sprint branch that no plan names is read against that sprint branch, and the first line says so', () => {
  const repo = sprintSandbox();
  try {
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
    git('checkout', '-q', '-B', 'bug/y', 'origin/sprint/s1');
    fs.writeFileSync(path.join(repo, 'src', 'tool.sh'), 'echo fix\n');
    git('commit', '-q', '-am', 'fix');
    const res = runIn(repo);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout.split('\n')[0], '# base: origin/sprint/s1 (nearest: HEAD is 1 commit past it; main 2)');
    assert.match(res.stdout, /tool\.test\.mjs/, res.stdout);
    assert.doesNotMatch(res.stdout, /own\.test\.mjs/, res.stdout);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('--base reads origin/<branch> and an abbreviated commit id as the same base as <branch>', () => {
  const repo = sprintSandbox();
  try {
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    const sha = git('rev-parse', 'origin/sprint/s1').trim();
    const prefixed = runIn(repo, '--base', 'origin/sprint/s1');
    assert.equal(prefixed.status, 0, prefixed.stderr);
    assert.equal(prefixed.stderr, '');
    assert.equal(prefixed.stdout.split('\n')[0], '# base: origin/sprint/s1 (the --base argument)');
    assert.match(prefixed.stdout, /tool\.test\.mjs/, prefixed.stdout);
    assert.doesNotMatch(prefixed.stdout, /own\.test\.mjs/, prefixed.stdout);
    const short = runIn(repo, '--base', sha.slice(0, 9));
    assert.equal(short.status, 0, short.stderr);
    assert.equal(short.stderr, '');
    assert.equal(short.stdout.split('\n')[0], `# base: ${sha} (the --base argument)`);
    assert.match(short.stdout, /tool\.test\.mjs/, short.stdout);
    assert.doesNotMatch(short.stdout, /own\.test\.mjs/, short.stdout);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('--base that names no branch origin holds and no commit exits 2 and names the accepted forms', () => {
  const repo = sandbox();
  try {
    const res = runIn(repo, '--base', 'origin/sprint/gone');
    assert.equal(res.status, 2, res.stdout + res.stderr);
    assert.equal(res.stdout, '');
    assert.equal(
      res.stderr,
      'plot-local-checks: --base origin/sprint/gone names no branch origin holds and no commit; give <branch>, origin/<branch> or a commit id\n',
    );
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a branch whose plan names no sprint is read against the default branch', () => {
  const repo = sandbox();
  try {
    const res = runIn(repo);
    assert.match(res.stdout, /tool\.test\.mjs/, res.stdout);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('--run stops at the first failing command and exits 1 with the command and its output', () => {
  const config = ['## Plot Config', '', '- **Local checks:** src/** = echo boom && exit 3; src/** = touch ran-second', ''].join('\n');
  const repo = sandbox(config);
  try {
    const res = runIn(repo, '--run');
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(res.stdout, /FAILED: echo boom && exit 3\nboom\n/, res.stdout);
    assert.equal(fs.existsSync(path.join(repo, 'ran-second')), false);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('--run exits 0 when every command passes', () => {
  const config = ['## Plot Config', '', '- **Local checks:** src/** = touch ran-first; src/** = touch ran-second', ''].join('\n');
  const repo = sandbox(config);
  try {
    const res = runIn(repo, '--run');
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(fs.existsSync(path.join(repo, 'ran-second')), true);
    assert.match(res.stdout, /passed: 2 commands/);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('--run with --ci, and --base without a value, exit 2', () => {
  const repo = sandbox();
  try {
    assert.equal(runIn(repo, '--run', '--ci').status, 2);
    assert.equal(runIn(repo, '--base').status, 2);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a path two bundles hold selects the tests naming either bundle', () => {
  const repo = sandbox();
  const list = path.join(repo, '.git', 'changed.txt');
  try {
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
    fs.writeFileSync(path.join(repo, 'src', 'shared.ts'), 'export const x = 1;\n');
    fs.writeFileSync(path.join(repo, 'test', 'a.test.mjs'), "// runs plot-a.mjs\n");
    fs.writeFileSync(path.join(repo, 'test', 'b.test.mjs'), "// runs plot-b.mjs\n");
    git('add', '-A');
    git('commit', '-q', '-m', 'bundles');
    fs.writeFileSync(
      path.join(repo, MAP),
      JSON.stringify([
        { shipped: 'skills/plot/scripts/board/plot-a.mjs', inputs: ['src/a.ts', 'src/shared.ts'] },
        { shipped: 'skills/plot/scripts/board/plot-b.mjs', inputs: ['src/b.ts', 'src/shared.ts'] },
      ]),
    );
    fs.writeFileSync(list, 'src/shared.ts\n');
    const res = runCi(repo, '--files', list);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
    assert.deepEqual(JSON.parse(res.stdout).tests, ['test/a.test.mjs', 'test/b.test.mjs']);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

const DAMAGES: [string, (file: string) => void][] = [
  ['missing', (file) => fs.rmSync(file)],
  ['unparseable', (file) => fs.writeFileSync(file, '[{"shipped":')],
];

for (const [reason, damage] of DAMAGES) {
  test(`a ${reason} bundle input map falls back to the entry pairs, and the first line names the fallback`, () => {
    const repo = sandbox();
    const list = path.join(repo, '.git', 'changed.txt');
    try {
      const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
      fs.writeFileSync(path.join(repo, 'test', 'approve.test.mjs'), "// runs plot-approve.mjs\n");
      git('add', '-A');
      git('commit', '-q', '-m', 'approve test');
      damage(path.join(repo, MAP));
      const line = `# bundle inputs: ${MAP} is ${reason}; selecting by bundle entry sources (BOARD_BUNDLE_ENTRIES) — run pnpm build:board for the full map`;

      const local = runIn(repo);
      assert.equal(local.status, 0, local.stderr);
      const lines = local.stdout.split('\n');
      assert.equal(lines[0], line);
      assert.equal(lines[1], '# base: origin/main (nearest: HEAD is 2 commits past it)');

      fs.writeFileSync(list, 'packages/board/src/server/entry/approve.ts\npackages/domain/src/workflows/approve.ts\n');
      const ci = runCi(repo, '--files', list);
      assert.equal(ci.status, 0, ci.stderr);
      assert.equal(ci.stderr.split('\n')[0], line);
      const selection = JSON.parse(ci.stdout);
      assert.deepEqual(selection.tests, ['test/approve.test.mjs']);

      fs.writeFileSync(list, 'packages/domain/src/workflows/approve.ts\n');
      assert.deepEqual(JSON.parse(runCi(repo, '--files', list).stdout).tests, []);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
}

// The 14 paths #3653 changed. Its PR CI passed and main went red on
// approve-batch.test.ts, which runs plot-approve.sh and never names the bundle.
const PR_3653 = [
  '.changeset/plot-approve-asks-the-pr-of-the-adding-merge.md',
  'packages/board/src/server/entry/approve.ts',
  'packages/board/src/server/entry/needs-design.ts',
  'packages/board/src/server/entry/open-prs.ts',
  'packages/board/src/server/interrogate.ts',
  'packages/board/test/unit/approve-host.test.ts',
  'packages/board/test/unit/approve.test.ts',
  'packages/board/test/unit/needs-design.test.ts',
  'packages/domain/src/rules/plan-pr.ts',
  'packages/domain/src/workflows/approve.ts',
  'packages/domain/test/approve-spike.test.ts',
  'packages/domain/test/rules-plan-pr.test.ts',
  'packages/domain/test/workflows-approve.test.ts',
  'skills/plot-approve/SKILL.md',
];

const ciOnRepo = (paths: any[]) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-local-checks-repo-'));
  try {
    const list = path.join(dir, 'changed.txt');
    fs.writeFileSync(list, `${paths.join('\n')}\n`);
    const res = runCi(repoRoot, '--files', list);
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

test('the diff of #3653 selects approve-batch.test.ts, which runs the approve launcher', () => {
  assert.ok(ciOnRepo(PR_3653).tests.includes('test/reconcile/approve-batch.test.ts'));
});

test('a source the approve bundle imports, with no entry change, selects the launcher test', (t) => {
  if (!fs.existsSync(path.join(repoRoot, MAP))) return t.skip(`${MAP} is missing; run pnpm build:board`);
  assert.ok(ciOnRepo(['packages/domain/src/workflows/approve.ts']).tests.includes('test/reconcile/approve-batch.test.ts'));
});

test('a changed bundle source selects the test naming its launcher, and an unreadable .sh does not stop the selection', () => {
  const repo = sandbox();
  const list = path.join(repo, '.git', 'changed.txt');
  try {
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
    const write = (file: string, content: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
      fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      fs.writeFileSync(path.join(repo, file), content);
    };
    write('skills/plot/scripts/plot-tool.sh', 'bundle="$script_dir/board/plot-tool.mjs"\nexec node "$bundle" "$@"\n');
    write('skills/plot/scripts/plot-gone.sh', 'bundle="$script_dir/board/plot-tool.mjs"\n');
    write('skills/plot/scripts/plot-noted.sh', '# bundle="$script_dir/board/plot-tool.mjs"\n');
    write('test/launch.test.mjs', "// runs plot-tool.sh\n");
    write('test/gone.test.mjs', "// runs plot-gone.sh\n");
    write('test/noted.test.mjs', "// runs plot-noted.sh\n");
    git('add', '-A');
    git('commit', '-q', '-m', 'launchers');
    fs.rmSync(path.join(repo, 'skills/plot/scripts/plot-gone.sh'));
    fs.writeFileSync(list, 'src/tool.sh\n');
    const res = runCi(repo, '--files', list);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(JSON.parse(res.stdout).tests, ['test/launch.test.mjs', 'test/tool.test.mjs']);
    const local = runIn(repo, '--files', list);
    assert.equal(local.status, 0, local.stderr);
    assert.match(local.stdout, /^node --test \S*\/test\/launch\.test\.mjs \S*\/test\/tool\.test\.mjs$/m, local.stdout);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('git ignores the bundle input map, so no pull request carries it', () => {
  const res = spawnSync('git', ['-C', repoRoot, 'check-ignore', '-q', MAP], { encoding: 'utf8' });
  assert.equal(res.status, 0, `git check-ignore ${MAP} exited ${res.status}: ${res.stderr}`);
});

test('this repository declares its Local checks cheapest first', () => {
  const text = fs.readFileSync(path.join(repoRoot, 'CLAUDE.md'), 'utf8');
  const key = /^- \*\*Local checks:\*\* (.+)$/m.exec(text)?.[1] ?? '';
  const commands = key.split(';').map((pair) => pair.slice(pair.indexOf('=') + 1).trim());
  const at = (needle: string) => commands.findIndex((command) => command.includes(needle));
  const tiers = [at('check-script-names.sh'), at('tsc --noEmit'), at('*gate*.test.ts'), at('node --test {tests}'), at('vitest related')];
  assert.ok(tiers.every((index) => index >= 0), `a tier is missing: ${tiers}`);
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b), `the key is not cheapest first: ${tiers}`);
  assert.ok(commands.findLastIndex((c) => c.includes('tsc --noEmit')) < at('*gate*.test.ts'));
});

test('a changed domain source selects the scoped coverage check, and a changed domain test does not', async () => {
  const { parseLocalChecks, localChecks } = await import('../../packages/domain/src/rules/local-checks.ts');
  const text = fs.readFileSync(path.join(repoRoot, 'CLAUDE.md'), 'utf8');
  const checks = parseLocalChecks(/^- \*\*Local checks:\*\* (.+)$/m.exec(text)?.[1] ?? '');
  const commandsFor = (file: string) =>
    localChecks({ changed: [file], generated: [], references: new Map(), checks, limit: 20 }).commands;
  const source = commandsFor('packages/domain/src/rules/x.ts');
  assert.ok(
    source.some((command) => command.includes('test:coverage:changed') && command.endsWith('packages/domain/src/rules/x.ts')),
    source.join('\n'),
  );
  const testFile = commandsFor('packages/domain/test/x.test.ts');
  assert.ok(!testFile.some((command) => command.includes('test:coverage:changed')), testFile.join('\n'));
  assert.ok(testFile.some((command) => command.includes('vitest related')), testFile.join('\n'));
});

/**
 * An adopting project: `Definition of Done: test, lint`, no `Local checks`, a
 * `package.json` defining `test` only, and no lock file. `branch` names what
 * the branch commits; the working tree holds `edits` as tracked uncommitted
 * edits and two untracked files, one with a space and one with a non-ASCII
 * name. The bundle input map is written, so no `# bundle inputs:` line prints.
 */
const DONE_CONFIG = ['# Adopter', '', '## Plot Config', '', '- **Definition of Done:** test, lint', ''].join('\n');

const doneSandbox = (branch: Record<string, string>, edits: Record<string, string>) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-local-checks-done-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), content);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  write('CLAUDE.md', DONE_CONFIG);
  write('package.json', JSON.stringify({ name: 'adopter', scripts: { test: 'node --test', build: 'true' } }));
  write('src/app.txt', 'app\n');
  write('docs/note.md', 'a note\n');
  write('docs/plans/x.md', '# X\n');
  write('.gitignore', 'packages/board/dist/\n');
  write(MAP, JSON.stringify([{ shipped: 'skills/plot/scripts/board/plot-tool.mjs', inputs: ['src/tool.sh'] }]));
  git('add', '-A');
  git('commit', '-q', '-m', 'main');
  git('remote', 'add', 'origin', repo);
  git('fetch', '-q', 'origin');
  git('remote', 'set-head', 'origin', 'main');
  git('checkout', '-q', '-b', 'feature/x');
  for (const [file, content] of Object.entries(branch)) write(file, content);
  if (Object.keys(branch).length > 0) {
    git('add', '-A');
    git('commit', '-q', '-m', 'branch');
  }
  for (const [file, content] of Object.entries(edits)) write(file, content);
  write('.omc/my draft.txt', 'untracked\n');
  write('.omc/naïve.txt', 'untracked\n');
  return repo;
};

test('with no Local checks key, the Definition of Done prints its commands, and an untracked file is no changed path', () => {
  const repo = doneSandbox({ 'src/app.txt': 'changed\n' }, { 'docs/note.md': 'an uncommitted edit\n' });
  try {
    const res = runIn(repo);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(res.stdout.trim().split('\n'), [
      '# base: origin/main (nearest: HEAD is 1 commit past it)',
      '# Definition of Done: 1 command(s), no Local checks key',
      '# not run: the Definition of Done names lint, which package.json does not define',
      'npm run test',
      '# the Definition of Done commands above cover 2 changed path(s)',
      'summary: commands=1 tests=0 over_limit=0 untested=2',
    ]);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a plan-only change prints no Definition of Done command', () => {
  const repo = doneSandbox({ 'docs/plans/x.md': '# X, changed\n' }, {});
  try {
    const res = runIn(repo);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^# plan-only change: /m, res.stdout);
    assert.doesNotMatch(res.stdout, /# Definition of Done:|npm run test/, res.stdout);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('an empty change prints no Definition of Done command, and the untracked files do not make it non-empty', () => {
  const repo = doneSandbox({}, {});
  try {
    const res = runIn(repo);
    assert.equal(res.status, 0, res.stderr);
    assert.doesNotMatch(res.stdout, /# Definition of Done:|npm run test|\.omc/, res.stdout);
    assert.match(res.stdout, /^summary: commands=0 tests=0 over_limit=0 untested=0$/m, res.stdout);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});
