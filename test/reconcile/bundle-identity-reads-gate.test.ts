// Contract test for scripts/check-bundle-identity-reads.sh — the gate that
// keeps the git email read out of every bundle but `board-server.mjs`.
//
// Each case builds a fixture bundle directory and a fixture source directory,
// never the repository's bundles: a PR carries no bundle, so the committed ones
// are `main`'s. The key is joined here so this file's own text does not hold it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const gate = path.join(here, '..', '..', 'scripts', 'check-bundle-identity-reads.sh');
const KEY = ['user', 'email'].join('.');

const MAIN_STATE_CUT = `runProcess("git", ["-C", path, "-c", \`user.name=\${who}\`, "-c", "${KEY}=plot@localhost", "merge"]);\n`;
const MAIN_TREES = `userEmail: (path) => runScript("git", ["-C", path, "config", "--get", "${KEY}"], asText, inRepo),\n`;
const BRANCH_STATE_CUT = 'runProcess("git", ["-C", path, "merge"], { ...inRepo, env: { GIT_AUTHOR_EMAIL: MERGE_EMAIL } });\n';
const BRANCH_ADOPT = '["Bash(git config user", "email)"].join(".")\n';
const BOARD_SERVER = `runScript("git", ["-C", path, "config", "--get", "${KEY}"], asText, { cwd: repoRoot });\n`;

const LONG_AGO = new Date('2026-01-01T00:00:00Z');

/** A bundle directory holding `files`, and a source directory older than every bundle. */
const estate = (files: Record<string, string>) => {
  const root = mkdtempSync(path.join(tmpdir(), 'plot-identity-gate-'));
  const bundles = path.join(root, 'board');
  const sources = path.join(root, 'src');
  mkdirSync(bundles);
  mkdirSync(sources);
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(bundles, name), text);
  const source = path.join(sources, 'trees-git.ts');
  writeFileSync(source, 'export const x = 1;\n');
  utimesSync(source, LONG_AGO, LONG_AGO);
  return { root, bundles, sources, source };
};

const run = (bundles: string, sources: string, env: Record<string, string> = {}) => {
  const base = { ...process.env };
  delete base.CI;
  return spawnSync('bash', [gate, bundles, sources], { encoding: 'utf8', env: { ...base, ...env } });
};

test('identity gate: main\'s bundles fail, naming each bundle that holds the key', () => {
  const { root, bundles, sources } = estate({
    'board-server.mjs': BOARD_SERVER,
    'plot-state-cut.mjs': MAIN_STATE_CUT,
    'plot-ask.mjs': MAIN_TREES,
    'plot-adopt.mjs': `"Bash(git config ${KEY})"\n`,
  });
  try {
    const got = run(bundles, sources);
    assert.equal(got.status, 1, got.stdout + got.stderr);
    assert.match(got.stderr, /plot-state-cut\.mjs/);
    assert.match(got.stderr, /plot-ask\.mjs/);
    assert.match(got.stderr, /plot-adopt\.mjs/);
    assert.doesNotMatch(got.stderr, /board-server\.mjs\n/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('identity gate: a fresh build of the branch passes, with the board server exempt', () => {
  const { root, bundles, sources } = estate({
    'board-server.mjs': BOARD_SERVER,
    'plot-state-cut.mjs': BRANCH_STATE_CUT,
    'plot-adopt.mjs': BRANCH_ADOPT,
  });
  try {
    const got = run(bundles, sources);
    assert.equal(got.status, 0, got.stdout + got.stderr);
    assert.match(got.stdout, /2 bundles hold no/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('identity gate: bundles older than a source are reported stale, and fail under CI', () => {
  const { root, bundles, sources, source } = estate({ 'plot-state-cut.mjs': MAIN_STATE_CUT });
  try {
    utimesSync(path.join(bundles, 'plot-state-cut.mjs'), LONG_AGO, LONG_AGO);
    const later = new Date('2026-06-01T00:00:00Z');
    utimesSync(source, later, later);
    const local = run(bundles, sources);
    assert.equal(local.status, 0, local.stdout + local.stderr);
    assert.match(local.stdout, /stale: .*trees-git\.ts.*pnpm build:board/);
    const ci = run(bundles, sources, { CI: 'true' });
    assert.equal(ci.status, 1, ci.stdout + ci.stderr);
    assert.match(ci.stdout, /stale/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('identity gate: a missing bundle directory fails', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'plot-identity-gate-'));
  try {
    const got = run(path.join(root, 'absent'), root);
    assert.equal(got.status, 1, got.stdout + got.stderr);
    assert.match(got.stderr, /no bundle directory/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('identity gate: a directory with no bundle but the board server fails', () => {
  const { root, bundles, sources } = estate({ 'board-server.mjs': BOARD_SERVER });
  try {
    const got = run(bundles, sources);
    assert.equal(got.status, 1, got.stdout + got.stderr);
    assert.match(got.stderr, /no bundle to read/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('identity gate: an unreadable bundle fails rather than reading as clean', (t) => {
  if (process.getuid?.() === 0) {
    t.skip('root reads a file whatever its mode');
    return;
  }
  const { root, bundles, sources } = estate({ 'plot-state-cut.mjs': BRANCH_STATE_CUT, 'plot-ask.mjs': BRANCH_STATE_CUT });
  const locked = path.join(bundles, 'plot-ask.mjs');
  try {
    chmodSync(locked, 0o000);
    const got = run(bundles, sources);
    assert.equal(got.status, 1, got.stdout + got.stderr);
    assert.match(got.stderr, /could not read/);
  } finally {
    chmodSync(locked, 0o644);
    rmSync(root, { recursive: true, force: true });
  }
});
