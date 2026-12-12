// Contract test for scripts/check-js-allowlist.sh: a change adds no tracked
// JavaScript outside the generated bundles and the changesets plugin, and a
// converted file carries no suppression comment. Each case runs the script in
// a real throwaway git repository with a bare remote, so the merge base, the
// revert exemption and the file list are the things under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const script = path.join(repo, 'scripts', 'check-js-allowlist.sh');

// Built from parts, so this file, which the gate reads, holds none of them.
const TS = '@ts-';
const SUPPRESSIONS: readonly string[] = [`// ${TS}nocheck`, `// ${TS}ignore`, `// ${TS}expect-error`, `const x = y ${'as'} any;`];

type Fixture = { readonly root: string; readonly work: string };

const git = (cwd: string, ...args: string[]): string => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

const write = (work: string, file: string, text = 'export const a = 1;\n'): void => {
  mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
  writeFileSync(path.join(work, file), text);
};

const commit = (work: string, message: string): void => {
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '-m', message);
};

/** A clone whose `main` holds the real tsconfig, one `.mjs` file and one converted `.ts` file. */
const fixture = (): Fixture => {
  const root = mkdtempSync(path.join(tmpdir(), 'plot-js-allowlist-'));
  const remote = path.join(root, 'remote.git');
  const work = path.join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'main', remote);
  git(root, 'clone', '-q', remote, work);
  git(work, 'config', 'user.name', 'Fixture');
  git(work, 'config', 'user.email', 'fixture@example.com');
  mkdirSync(path.join(work, 'scripts'));
  copyFileSync(path.join(repo, 'scripts', 'tsconfig.node-ts.json'), path.join(work, 'scripts', 'tsconfig.node-ts.json'));
  write(work, 'test/reconcile/old.test.mjs');
  write(work, 'test/reconcile/typed.test.ts');
  commit(work, 'initial');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  git(work, 'checkout', '-q', '-b', 'feature');
  return { root, work };
};

const run = (work: string, args: readonly string[] = []): { status: number | null; out: string } => {
  const r = spawnSync('bash', [script, ...args], { cwd: work, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
};

const withFixture = (fn: (f: Fixture) => void) => (): void => {
  const f = fixture();
  try {
    fn(f);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
};

test('a branch that adds no JavaScript passes and says so', withFixture(({ work }) => {
  write(work, 'test/reconcile/new.test.ts');
  write(work, 'test/reconcile/old.test.mjs', 'export const a = 2;\n');
  commit(work, 'edit an existing .mjs and add a .ts');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /No new JavaScript: clean \(2 converted files read/);
}));

test('a new .mjs, .js or .cjs is refused and named', withFixture(({ work }) => {
  write(work, 'test/reconcile/added.test.mjs');
  write(work, 'scripts/tool.js');
  write(work, 'lib/thing.cjs');
  commit(work, 'add JavaScript');
  const r = run(work);
  assert.equal(r.status, 1, r.out);
  for (const file of ['test/reconcile/added.test.mjs', 'scripts/tool.js', 'lib/thing.cjs']) assert.match(r.out, new RegExp(file.replace(/\./g, '\\.')));
  assert.match(r.out, /node scripts\/convert-js\.ts <file>/);
}));

test('a rename to a JavaScript name counts as an addition', withFixture(({ work }) => {
  git(work, 'mv', 'test/reconcile/typed.test.ts', 'test/reconcile/typed.test.mjs');
  commit(work, 'rename back');
  const r = run(work);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /test\/reconcile\/typed\.test\.mjs/);
}));

test('the generated bundles and the changesets plugin are exempt', withFixture(({ work }) => {
  write(work, 'skills/plot/scripts/board/plot-new.mjs');
  write(work, '.changeset/changelog-functions.js', 'module.exports = {};\n');
  commit(work, 'add a bundle and the plugin');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
}));

test('the mod helper is not exempt', withFixture(({ work }) => {
  write(work, 'mods/plot-follow/bin/follow.mjs');
  commit(work, 'add the mod helper');
  const r = run(work);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /mods\/plot-follow\/bin\/follow\.mjs/);
}));

for (const suppression of SUPPRESSIONS) {
  test(`a converted file holding "${suppression}" is refused`, withFixture(({ work }) => {
    write(work, 'test/reconcile/typed.test.ts', `const y = 1;\n${suppression}\nexport const a = y;\n`);
    commit(work, 'suppress');
    const r = run(work);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /test\/reconcile\/typed\.test\.ts:2:/);
  }));
}

test('a suppression outside the converted files passes, and a cast to a type named anything passes', withFixture(({ work }) => {
  write(work, 'packages/x/src/a.ts', `// ${TS}ignore\nexport const a = 1;\n`);
  write(work, 'test/reconcile/typed.test.ts', `type anything = number;\nexport const a = 1 ${'as'} anything;\n`);
  commit(work, 'outside the list');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
}));

test('a range of revert commits passes; one ordinary commit beside it does not', withFixture(({ work }) => {
  write(work, 'test/reconcile/back.test.mjs');
  commit(work, 'Revert "Convert back.test.mjs"');
  assert.equal(run(work).status, 0);
  assert.match(run(work).out, /is a revert, which passes/);
  write(work, 'test/reconcile/other.ts');
  commit(work, 'an ordinary commit');
  const r = run(work);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /back\.test\.mjs/);
}));

test('push mode compares with the before SHA', withFixture(({ work }) => {
  const before = git(work, 'rev-parse', 'HEAD');
  write(work, 'test/reconcile/pushed.test.mjs');
  commit(work, 'add JavaScript');
  const r = run(work, ['push', before]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /pushed\.test\.mjs/);
  assert.equal(run(work, ['push', git(work, 'rev-parse', 'HEAD')]).status, 0);
}));

test('an unreadable base fails, never passes', withFixture(({ work }) => {
  const r = run(work, ['pr', 'origin/no-such-branch']);
  assert.equal(r.status, 1, r.out);
  assert.equal(run(work, ['push', 'deadbeef']).status, 1);
}));
