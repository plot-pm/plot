// Contract test for packages/domain/scripts/coverage-of-changed.ts — the
// scoped coverage check `Local checks` runs on a changed domain source. Each
// case runs the helper in a fixture package that holds the domain's 100% glob,
// so the check fails where CI's threshold fails, for the changed files only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { vitestArgs } from '../../packages/domain/scripts/coverage-of-changed.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const domain = path.join(here, '..', '..', 'packages', 'domain');
const helper = path.join(domain, 'scripts', 'coverage-of-changed.ts');

const CONFIG = `export default {
  cacheDir: '.vite-cache',
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      all: true,
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts'],
      thresholds: {
        'src/!(adapters)/**/*.ts': { lines: 100, branches: 100, functions: 100, statements: 100 },
      },
    },
  },
};
`;

const PICK = 'export const pick = (flag: boolean): string => {\n  if (flag) return "yes";\n  return "no";\n};\n';

/** A fixture package with `pick`, an untested `other`, and a test that reaches the given flags. */
const fixture = (flags: readonly boolean[]) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-domain-coverage-')));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write('package.json', JSON.stringify({ name: 'fixture', type: 'module', private: true }));
  write('vitest.config.ts', CONFIG);
  write('src/rules/pick.ts', PICK);
  // Untested and unchanged: a run without --coverage.include counts it at 0%
  // under `all: true`, so the passing case fails for that implementation.
  write('src/rules/other.ts', 'export const other = (n: number): number => n * 2;\n');
  write('src/index.ts', "export * from './rules/pick.ts';\n");
  write('src/adapters/world.ts', 'export const world = (): number => 1;\n');
  write(
    'test/pick.test.ts',
    `import { expect, test } from 'vitest';\nimport { pick } from '../src/rules/pick.ts';\n${flags
      .map((flag) => `test('${flag}', () => { expect(typeof pick(${flag})).toBe('string'); });`)
      .join('\n')}\n`,
  );
  fs.symlinkSync(path.join(domain, 'node_modules'), path.join(root, 'node_modules'));
  return root;
};

const run = (root: string, ...paths: string[]) =>
  spawnSync(process.execPath, [helper, ...paths], { cwd: root, encoding: 'utf8', env: { ...process.env, CI: '1' } });

const within = (flags: readonly boolean[], body: (root: string) => void) => {
  const root = fixture(flags);
  try {
    body(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
};

test('a source whose second branch no test reaches fails, naming the branches metric and the file', () => {
  within([true], (root) => {
    const res = run(root, path.join(root, 'src/rules/pick.ts'));
    const out = res.stdout + res.stderr;
    assert.notEqual(res.status, 0, out);
    assert.match(out, /Coverage for branches \(50%\) does not meet/, out);
    assert.match(out, /pick\.ts/, out);
  });
});

test('the same source with both branches covered passes', () => {
  within([true, false], (root) => {
    const res = run(root, path.join(root, 'src/rules/pick.ts'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
  });
});

test('a new source with no test fails at 0%', () => {
  within([true, false], (root) => {
    fs.writeFileSync(path.join(root, 'src/rules/lonely.ts'), 'export const lonely = (n: number): number => n + 1;\n');
    const res = run(root, path.join(root, 'src/rules/lonely.ts'));
    const out = res.stdout + res.stderr;
    assert.notEqual(res.status, 0, out);
    assert.match(out, /\(0%\) does not meet "src\/!\(adapters\)\/\*\*\/\*\.ts" threshold/, out);
  });
});

test('an adapter, the barrel and a deleted path select nothing, exit 0 and say why', () => {
  within([true], (root) => {
    const res = run(
      root,
      path.join(root, 'src/adapters/world.ts'),
      path.join(root, 'src/index.ts'),
      path.join(root, 'src/rules/gone.ts'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /measures no file/);
    assert.match(res.stdout, /src\/adapters\/world\.ts \(an adapter/);
    assert.match(res.stdout, /src\/index\.ts \(the barrel/);
    assert.match(res.stdout, /src\/rules\/gone\.ts \(deleted\)/);
    assert.doesNotMatch(res.stdout + res.stderr, /Coverage/);
  });
});

test('several changed paths become one --coverage.include flag each', () => {
  const args = vitestArgs(['src/rules/a.ts', 'src/b.ts']);
  assert.deepEqual(
    args.filter((arg) => arg.startsWith('--coverage.include')),
    ['--coverage.include=src/rules/a.ts', '--coverage.include=src/b.ts'],
  );
  assert.deepEqual(args.slice(-2), ['src/rules/a.ts', 'src/b.ts']);
});
