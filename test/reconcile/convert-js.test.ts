// Contract test for scripts/convert-js.ts: it renames hand-written JavaScript
// to TypeScript, respells the relative specifiers that name a renamed file,
// infers types in the renamed files that scripts/tsconfig.node-ts.json
// includes, and changes nothing on a second run. Each case runs the real
// script, so TypeScript resolves from this repository, inside a throwaway git
// repository that holds a copy of the real tsconfig.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { respell } from '../../scripts/convert-js.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const codemod = path.join(repo, 'scripts', 'convert-js.ts');
const gate = path.join(repo, 'scripts', 'check-js-allowlist.sh');

const git = (cwd: string, ...args: string[]): string => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

const write = (work: string, file: string, text: string): void => {
  mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
  writeFileSync(path.join(work, file), text);
};

const read = (work: string, file: string): string => readFileSync(path.join(work, file), 'utf8');

const run = (work: string, args: readonly string[] = []): { status: number | null; stdout: string; stderr: string } => {
  const r = spawnSync(process.execPath, [codemod, ...args], { cwd: work, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};

/** A repository holding the real tsconfig and a small JavaScript estate. */
const withRepo = (fn: (work: string) => void) => (): void => {
  const root = mkdtempSync(path.join(tmpdir(), 'plot-convert-js-'));
  try {
    const work = path.join(root, 'work');
    git(root, 'init', '-q', '-b', 'main', work);
    git(work, 'config', 'user.name', 'Fixture');
    git(work, 'config', 'user.email', 'fixture@example.com');
    mkdirSync(path.join(work, 'scripts'));
    copyFileSync(path.join(repo, 'scripts', 'tsconfig.node-ts.json'), path.join(work, 'scripts', 'tsconfig.node-ts.json'));
    write(work, 'test/reconcile/helpers.mjs', 'export const double = (n) => n * 2;\nexport const greet = (name) => `hi ${name}`;\n');
    write(work, 'test/reconcile/use.test.mjs', "import { double } from './helpers.mjs';\nexport const four = double(2);\n");
    write(work, 'scripts/tool.mjs', "const { greet } = await import('../test/reconcile/helpers.mjs');\nexport const hello = greet('x');\n");
    write(work, 'mods/plot-follow/bin/follow.mjs', 'export const follow = () => 1;\n');
    write(work, 'skills/plot/scripts/board/plot-x.mjs', "import './plot-y.mjs';\n");
    write(work, 'skills/plot/scripts/board/plot-y.mjs', 'export {};\n');
    write(work, '.changeset/changelog-functions.js', 'module.exports = {};\n');
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '-m', 'initial');
    fn(work);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test('respell names the renamed file and leaves every other specifier', () => {
  const moved = new Map([['a/helpers.mjs', 'a/helpers.ts']]);
  const text = [
    "import { x } from './helpers.mjs';",
    "export * from './helpers.mjs';",
    "const y = await import('./helpers.mjs');",
    "import './other.mjs';",
    "import z from 'pkg/index.mjs';",
  ].join('\n');
  const answer = respell('a/main.ts', text, moved, () => true);
  assert.equal(answer.count, 3);
  assert.match(answer.text, /from '\.\/helpers\.ts';\nexport \* from '\.\/helpers\.ts';\nconst y = await import\('\.\/helpers\.ts'\)/);
  assert.match(answer.text, /import '\.\/other\.mjs';/);
  assert.match(answer.text, /'pkg\/index\.mjs'/);
});

test('respell repairs a .mjs specifier whose file is gone and whose .ts sibling is tracked', () => {
  const exists = (file: string): boolean => file === 'a/gone.ts';
  const answer = respell('a/main.ts', "import './gone.mjs';\nimport './absent.mjs';\n", new Map(), exists);
  assert.equal(answer.count, 1);
  assert.equal(answer.text, "import './gone.ts';\nimport './absent.mjs';\n");
});

test('a whole-repository run renames, respells, infers and keeps the bundles and the plugin', withRepo((work) => {
  const r = run(work);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /convert-js: renamed 4 files, respelled 2 specifiers, inferred types in \d+ files/);
  for (const file of ['test/reconcile/helpers.ts', 'test/reconcile/use.test.ts', 'scripts/tool.ts', 'mods/plot-follow/bin/follow.ts']) assert.ok(existsSync(path.join(work, file)), file);
  assert.match(read(work, 'test/reconcile/use.test.ts'), /from '\.\/helpers\.ts'/);
  assert.match(read(work, 'scripts/tool.ts'), /import\('\.\.\/test\/reconcile\/helpers\.ts'\)/);
  assert.match(read(work, 'test/reconcile/helpers.ts'), /\(n: number\)/);
  assert.ok(existsSync(path.join(work, 'skills/plot/scripts/board/plot-x.mjs')));
  assert.equal(read(work, 'skills/plot/scripts/board/plot-x.mjs'), "import './plot-y.mjs';\n");
  assert.ok(existsSync(path.join(work, '.changeset/changelog-functions.js')));
  assert.match(git(work, 'status', '--porcelain'), /^R {2}mods\/plot-follow\/bin\/follow\.mjs -> mods\/plot-follow\/bin\/follow\.ts$/m);
}));

test('a second run changes nothing', withRepo((work) => {
  assert.equal(run(work).status, 0);
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '-m', 'converted');
  const r = run(work);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /convert-js: renamed 0 files, respelled 0 specifiers, inferred types in 0 files/);
  assert.equal(git(work, 'status', '--porcelain'), '');
}));

test('a named file is the only file renamed, and its importers follow it', withRepo((work) => {
  const r = run(work, ['test/reconcile/helpers.mjs', '--no-infer']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /renamed test\/reconcile\/helpers\.mjs -> test\/reconcile\/helpers\.ts/);
  assert.ok(existsSync(path.join(work, 'test/reconcile/use.test.mjs')));
  assert.match(read(work, 'test/reconcile/use.test.mjs'), /from '\.\/helpers\.ts'/);
  assert.equal(read(work, 'test/reconcile/helpers.ts'), 'export const double = (n) => n * 2;\nexport const greet = (name) => `hi ${name}`;\n');
}));

test('a renamed file outside the include is renamed, not inferred, and exits 1', withRepo((work) => {
  write(work, 'packages/x/lib.mjs', 'export const f = (a) => a;\n');
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '-m', 'a package file');
  const r = run(work, ['packages/x/lib.mjs']);
  assert.equal(r.status, 1, r.stdout);
  assert.ok(existsSync(path.join(work, 'packages/x/lib.ts')));
  assert.match(r.stderr, /packages\/x\/lib\.ts/);
}));

test('--ext names the extension, and a bad one is a usage error', withRepo((work) => {
  assert.equal(run(work, ['--ext', 'js']).status, 2);
  const r = run(work, ['--ext', 'mts', '--no-infer', 'scripts/tool.mjs']);
  assert.equal(r.status, 1, r.stdout);
  assert.ok(existsSync(path.join(work, 'scripts/tool.mts')));
}));

test('--list prints the files the gate reads', withRepo((work) => {
  assert.equal(run(work).status, 0);
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '-m', 'converted');
  const listed = run(work, ['--list']).stdout.trim().split('\n');
  assert.deepEqual(listed, ['mods/plot-follow/bin/follow.ts', 'scripts/tool.ts', 'test/reconcile/helpers.ts', 'test/reconcile/use.test.ts']);
  const r = spawnSync('bash', [gate, 'push', git(work, 'rev-parse', 'HEAD')], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`\\(${listed.length} converted files read`));
}));
