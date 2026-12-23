// Contract test for scripts/check-ts-specifiers.sh: a line a change adds to a
// `.ts` or `.tsx` file names the TypeScript file a relative import loads,
// never a `.js` name for it. Each case runs the script in a real throwaway git
// repository with a bare remote, so the merge base and the files at HEAD are
// the things under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const script = path.join(repo, 'scripts', 'check-ts-specifiers.sh');

// Built from parts, so this file, which the gate reads, holds no `.js` specifier.
const JS = '.js';
const importOf = (spec: string): string => `import { a } from '${spec}';\nexport const b = a;\n`;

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

/** A clone whose `main` holds one `.ts` module and one real `.js` module. */
const fixture = (): Fixture => {
  const root = mkdtempSync(path.join(tmpdir(), 'plot-ts-specifiers-'));
  const remote = path.join(root, 'remote.git');
  const work = path.join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'main', remote);
  git(root, 'clone', '-q', remote, work);
  git(work, 'config', 'user.name', 'Fixture');
  git(work, 'config', 'user.email', 'fixture@example.com');
  write(work, 'packages/x/src/typed.ts');
  write(work, 'packages/x/src/plain.js');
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

test('a .js specifier for an existing .ts file is refused, naming the file and line', withFixture(({ work }) => {
  write(work, 'packages/x/src/user.ts', `// a module\n${importOf(`./typed${JS}`)}`);
  commit(work, 'import with a .js name');
  const r = run(work);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /packages\/x\/src\/user\.ts:2: '\.\/typed\.js' names packages\/x\/src\/typed\.ts/);
}));

test('a .js specifier in a vi.mock, an import() and a parent directory is refused', withFixture(({ work }) => {
  write(work, 'packages/x/test/a.test.ts', [
    `vi.mock('../src/typed${JS}', () => ({}));`,
    `const m = await import('../src/typed${JS}');`,
    'export { m };',
    '',
  ].join('\n'));
  commit(work, 'mock with a .js name');
  const r = run(work);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /a\.test\.ts:1:/);
  assert.match(r.out, /a\.test\.ts:2:/);
}));

test('a .js specifier for a real .js file passes', withFixture(({ work }) => {
  write(work, 'packages/x/src/user.ts', importOf(`./plain${JS}`));
  commit(work, 'import a real .js file');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
}));

test('a clean tree passes and says so', withFixture(({ work }) => {
  write(work, 'packages/x/src/user.ts', importOf('./typed.ts'));
  commit(work, 'import by the real name');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /TypeScript specifiers: clean/);
}));

test('a line that exists on the base passes', withFixture(({ work }) => {
  git(work, 'checkout', '-q', 'main');
  write(work, 'packages/x/src/old.ts', importOf(`./typed${JS}`));
  commit(work, 'an old .js specifier');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  git(work, 'checkout', '-q', '-B', 'feature');
  write(work, 'packages/x/src/old.ts', `export const c = 1;\n${importOf(`./typed${JS}`)}`);
  commit(work, 'edit another line');
  const r = run(work);
  assert.equal(r.status, 0, r.out);
}));

test('push mode reads against the before SHA', withFixture(({ work }) => {
  const before = git(work, 'rev-parse', 'HEAD');
  write(work, 'packages/x/src/user.ts', importOf(`./typed${JS}`));
  commit(work, 'import with a .js name');
  const r = run(work, ['push', before]);
  assert.equal(r.status, 1, r.out);
}));

test('an unreadable base fails', withFixture(({ work }) => {
  const r = run(work, ['push', '0000000000000000000000000000000000000000']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /is not a commit/);
}));
