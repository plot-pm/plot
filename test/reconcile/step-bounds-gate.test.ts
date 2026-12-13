// Contract test for scripts/check-step-bounds.sh — the gate that refuses a CI
// step whose own `timeout-minutes` ends it before the `bounded.sh` bound it
// calls. Issue #3778: `Helper contract tests` had `timeout-minutes: 16` over
// `bounded.sh 1500`, so the step limit fired 9 minutes before the suite's own
// bound and a run ended with every test passing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const gate = path.join(repoRoot, 'scripts', 'check-step-bounds.sh');
const realCi = path.join(repoRoot, '.github', 'workflows', 'ci.yml');

const run = (root: string) => spawnSync('bash', [gate, root], { encoding: 'utf8' });

/**
 * A throwaway tree holding `.github/workflows/ci.yml` and, when given, a root
 * `package.json`. Returns the directory `mkdtempSync` returned, so the caller
 * removes exactly that and nothing else.
 */
const treeWith = (ci: string, pkg?: { scripts: { 'test:contracts': string } }) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-step-bounds-'));
  mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true });
  writeFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), ci);
  if (pkg) writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2));
  return dir;
};

/** A workflow of one job `contracts` with one step calling `run`. */
const oneStep = ({
  limit,
  run: body,
  name = 'Helper contract tests',
  jobLimit = 30,
}: { limit: number | undefined; run: string; name?: string; jobLimit?: number }) => [
  'name: CI',
  'on: [push]',
  'jobs:',
  '  contracts:',
  '    runs-on: ubuntu-latest',
  `    timeout-minutes: ${jobLimit}`,
  '    steps:',
  '      - uses: actions/checkout@v4',
  `      - name: ${name}`,
  ...(limit === undefined ? [] : [`        timeout-minutes: ${limit}`]),
  '        run: |',
  '          set -euo pipefail',
  `          ${body}`,
  '',
].join('\n');

const refusalLines = (got: SpawnSyncReturns<string>) => got.stderr.split('\n').filter((l: string) => l.startsWith('check-step-bounds:'));

test('step bounds gate: timeout-minutes 16 over bounded.sh 1500 is refused', () => {
  const dir = treeWith(oneStep({ limit: 16, run: './scripts/owned-run.sh ./scripts/bounded.sh 1500 node --test x.mjs' }));
  const got = run(dir);
  assert.equal(got.status, 1, got.stderr);
  assert.match(got.stderr, /timeout-minutes 16 \(960 s\) is below bounded\.sh 1500 s/, got.stderr);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: timeout-minutes 25 over bounded.sh 1500 passes', () => {
  const dir = treeWith(oneStep({ limit: 25, run: './scripts/bounded.sh 1500 node --test x.mjs' }));
  const got = run(dir);
  assert.equal(got.status, 0, got.stderr);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: 11 minutes over 660 s passes, 10 minutes is refused', () => {
  const pass = treeWith(oneStep({ limit: 11, run: './scripts/bounded.sh 660 node --test x.mjs' }));
  assert.equal(run(pass).status, 0, run(pass).stderr);
  rmSync(pass, { recursive: true, force: true });

  const refuse = treeWith(oneStep({ limit: 10, run: './scripts/bounded.sh 660 node --test x.mjs' }));
  const got = run(refuse);
  assert.equal(got.status, 1, got.stderr);
  assert.match(got.stderr, /timeout-minutes 10 \(600 s\) is below bounded\.sh 660 s/, got.stderr);
  rmSync(refuse, { recursive: true, force: true });
});

test('step bounds gate: the refusal names the job and the step', () => {
  const dir = treeWith(oneStep({ limit: 16, run: './scripts/bounded.sh 1500 true', name: 'Slow suite' }));
  const got = run(dir);
  assert.equal(got.status, 1, got.stderr);
  assert.match(got.stderr, /job contracts step "Slow suite"/, got.stderr);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: the step limit is read, not the job limit', () => {
  const dir = treeWith(oneStep({ limit: 16, jobLimit: 40, run: './scripts/bounded.sh 1500 true' }));
  assert.equal(run(dir).status, 1);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: follows pnpm run and pnpm <script> to the package.json bound', () => {
  const pkg = { scripts: { 'test:contracts': './scripts/owned-run.sh ./scripts/bounded.sh 1500 node --test t/*.mjs' } };
  for (const call of ['pnpm run test:contracts', 'pnpm test:contracts']) {
    const refuse = treeWith(oneStep({ limit: 16, run: call }), pkg);
    const got = run(refuse);
    assert.equal(got.status, 1, `${call}:\n${got.stderr}`);
    assert.match(got.stderr, /below bounded\.sh 1500 s/, got.stderr);
    rmSync(refuse, { recursive: true, force: true });

    const pass = treeWith(oneStep({ limit: 25, run: call }), pkg);
    assert.equal(run(pass).status, 0, call);
    rmSync(pass, { recursive: true, force: true });
  }
});

test('step bounds gate: a bounded.sh mention in a comment is not a call', () => {
  const ci = [
    'jobs:',
    '  contracts:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      # `bounded.sh 1500` used to run here.',
    '      - name: Quick step',
    '        timeout-minutes: 5',
    '        run: |',
    '          # ./scripts/bounded.sh 1500 node --test',
    '          echo done # not bounded.sh 1500 either',
    '',
  ].join('\n');
  const dir = treeWith(ci);
  const got = run(dir);
  assert.equal(got.status, 0, got.stderr);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: a bounded.sh call with no step timeout-minutes is refused', () => {
  const dir = treeWith(oneStep({ limit: undefined, jobLimit: 60, run: './scripts/bounded.sh 660 true' }));
  const got = run(dir);
  assert.equal(got.status, 1, got.stderr);
  assert.match(got.stderr, /job contracts step "Helper contract tests": .*no timeout-minutes of its own/, got.stderr);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: a bound read from a variable is refused', () => {
  const dir = treeWith(oneStep({ limit: 60, run: './scripts/bounded.sh "$BOUND" true' }));
  const got = run(dir);
  assert.equal(got.status, 1, got.stderr);
  assert.match(got.stderr, /bound ".*BOUND.*" is not an integer/, got.stderr);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: a single-line run is read too', () => {
  const ci = [
    'jobs:',
    '  contracts:',
    '    steps:',
    '      - name: One line',
    '        timeout-minutes: 1',
    '        run: ./scripts/bounded.sh 120 true',
    '',
  ].join('\n');
  const dir = treeWith(ci);
  assert.equal(run(dir).status, 1);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: the repository\'s own ci.yml passes', () => {
  const got = run(repoRoot);
  assert.equal(got.status, 0, got.stderr);
});

test('step bounds gate: a copy of ci.yml with one half lowered names that half', () => {
  const real = readFileSync(realCi, 'utf8');
  const half = /(\n  helper-contracts-1:\n[\s\S]*?- name: Helper contract tests\n\s+timeout-minutes: )11\n/;
  assert.match(real, half, 'helper-contracts-1 step limit not found in ci.yml');
  const dir = treeWith(real.replace(half, (_, head) => `${head}10\n`));
  const got = run(dir);
  assert.equal(got.status, 1, got.stderr);
  const lines = refusalLines(got);
  assert.equal(lines.length, 1, got.stderr);
  assert.match(lines[0], /job helper-contracts-1 step "Helper contract tests"/);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: a copy of ci.yml with both halves lowered is refused twice', () => {
  const real = readFileSync(realCi, 'utf8');
  const lowered = real.replace(
    /(\n  helper-contracts-[12]:\n[\s\S]*?- name: Helper contract tests\n\s+timeout-minutes: )11\n/g,
    (_, head) => `${head}10\n`,
  );
  const dir = treeWith(lowered);
  const got = run(dir);
  assert.equal(got.status, 1, got.stderr);
  const lines = refusalLines(got);
  assert.equal(lines.length, 2, got.stderr);
  assert.match(got.stderr, /job helper-contracts-1 step/);
  assert.match(got.stderr, /job helper-contracts-2 step/);
  rmSync(dir, { recursive: true, force: true });
});

test('step bounds gate: an absent ci.yml is a gate failure rather than a silent pass', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-step-bounds-'));
  const got = run(dir);
  assert.equal(got.status, 2, got.stderr);
  rmSync(dir, { recursive: true, force: true });
});
