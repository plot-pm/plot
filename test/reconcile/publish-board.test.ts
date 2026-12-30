// Contract test for .dev/scripts/publish-board.sh — the release step that
// publishes @plot-pm/board to npm.
//
// `npm view` reads the registry with a delay, so a run shortly after a publish
// sees no version and attempts the publish again. npm then refuses with E409
// (staged) or E403 (published). The script skips only where the refusal names
// the board's version as a whole string, and fails with npm's code otherwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const script = path.join(repoRoot, '.dev', 'scripts', 'publish-board.sh');

const V = '0.39.0';

type Stub = {
  /** What `npm view` prints; empty means the registry shows nothing yet. */
  view?: string;
  /** The exit code of `npm publish`. */
  publishCode?: number;
  /** What `npm publish` prints. */
  publishOutput?: string;
};

type Board = { version?: string; changelog?: boolean };

/** A temporary board directory and a stub `npm` that appends each call to calls.log. */
const fixture = (t: { after: (fn: () => void) => void }, board: Board, stub: Stub) => {
  const root = mkdtempSync(path.join(tmpdir(), 'plot-publish-board-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const version = board.version ?? V;
  const boardDir = path.join(root, 'board');
  const binDir = path.join(root, 'bin');
  mkdirSync(boardDir);
  mkdirSync(binDir);
  writeFileSync(path.join(boardDir, 'package.json'), `${JSON.stringify({ name: '@plot-pm/board', version })}\n`);
  if (board.changelog !== false) writeFileSync(path.join(boardDir, 'CHANGELOG.md'), `# @plot-pm/board\n\n## ${version}\n\n- a change\n`);
  writeFileSync(path.join(root, 'view.txt'), stub.view ?? '');
  writeFileSync(path.join(root, 'publish.txt'), stub.publishOutput ?? '');
  const log = path.join(root, 'calls.log');
  const npm = path.join(binDir, 'npm');
  writeFileSync(
    npm,
    [
      '#!/usr/bin/env bash',
      `printf '%s\\n' "$*" >> '${log}'`,
      'case "$1" in',
      "  --version) echo 11.6.0 ;;",
      `  view) if [ -s '${path.join(root, 'view.txt')}' ]; then cat '${path.join(root, 'view.txt')}'; exit 0; fi; echo 'npm error code E404' >&2; exit 1 ;;`,
      `  publish) cat '${path.join(root, 'publish.txt')}' >&2; exit ${stub.publishCode ?? 0} ;;`,
      'esac',
      '',
    ].join('\n'),
  );
  chmodSync(npm, 0o755);
  return { boardDir, binDir, log };
};

const run = (f: ReturnType<typeof fixture>) => {
  const r = spawnSync('bash', [script, f.boardDir], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${f.binDir}${path.delimiter}${process.env.PATH ?? ''}` },
  });
  const calls = existsSync(f.log) ? readFileSync(f.log, 'utf8').split('\n').filter(Boolean) : [];
  return { status: r.status, out: `${r.stdout}${r.stderr}`, calls };
};

const e409 = (v: string) => `npm error code E409\nnpm error 409 Conflict - PUT https://registry.npmjs.org/@plot-pm%2fboard - Cannot publish over previously staged version "${v}"\n`;
const e403 = (list: string) => `npm error code E403\nnpm error 403 403 Forbidden - PUT https://registry.npmjs.org/@plot-pm%2fboard - You cannot publish over the previously published versions: ${list}\n`;

const STAGED_SKIP = `npm: @plot-pm/board@${V} is staged on the registry (npm refused the publish: E409) — skipping`;
const PUBLISHED_SKIP = `npm: @plot-pm/board@${V} is already published (npm refused the publish: E403) — skipping`;

test('npm view answers the version → skip with no publish call', (t) => {
  const r = run(fixture(t, {}, { view: V }));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /already published — skipping/);
  assert.ok(!r.calls.some((c) => c.startsWith('publish')), r.calls.join('\n'));
});

test('npm view answers nothing and publish refuses E409 for the same version → staged skip', (t) => {
  const r = run(fixture(t, {}, { publishCode: 1, publishOutput: e409(V) }));
  assert.equal(r.status, 0, r.out);
  assert.ok(r.out.includes(STAGED_SKIP), r.out);
  assert.ok(r.calls.some((c) => c.startsWith('publish')), r.calls.join('\n'));
});

test('publish refuses E403 for the same version, trailing period included → published skip', (t) => {
  const r = run(fixture(t, {}, { publishCode: 1, publishOutput: e403(`${V}.`) }));
  assert.equal(r.status, 0, r.out);
  assert.ok(r.out.includes(PUBLISHED_SKIP), r.out);
});

test('publish refuses E403 with a list whose last entry is the version → published skip', (t) => {
  const r = run(fixture(t, {}, { publishCode: 1, publishOutput: e403(`0.38.0, ${V}.`) }));
  assert.equal(r.status, 0, r.out);
  assert.ok(r.out.includes(PUBLISHED_SKIP), r.out);
});

test('publish refuses E409 for a different version → npm exit code', (t) => {
  const r = run(fixture(t, {}, { publishCode: 1, publishOutput: e409('0.38.0') }));
  assert.equal(r.status, 1, r.out);
  assert.ok(!r.out.includes('skipping'), r.out);
});

for (const list of ['0.38.0.', `${V}1.`, `0.38.0, ${V}1.`]) {
  test(`publish refuses E403 for "${list}" → npm exit code`, (t) => {
    const r = run(fixture(t, {}, { publishCode: 1, publishOutput: e403(list) }));
    assert.equal(r.status, 1, r.out);
    assert.ok(!r.out.includes('skipping'), r.out);
  });
}

for (const [name, text] of [
  ['E409 with no quoted version', 'npm error code E409\nnpm error 409 Conflict - Cannot publish over previously staged version\n'],
  ['E409 with an empty quoted version', 'npm error code E409\nnpm error 409 Conflict - Cannot publish over previously staged version ""\n'],
  ['E403 with no version list', 'npm error code E403\nnpm error 403 Forbidden - You cannot publish over the previously published versions: .\n'],
  ['E403 with another reason', `npm error code E403\nnpm error 403 Forbidden - You do not have permission to publish "${V}"\n`],
] as const) {
  test(`publish refuses ${name} → npm exit code`, (t) => {
    const r = run(fixture(t, {}, { publishCode: 1, publishOutput: text }));
    assert.equal(r.status, 1, r.out);
    assert.ok(!r.out.includes('skipping'), r.out);
  });
}

test('publish fails E401 → npm exit code, and npm output is printed', (t) => {
  const r = run(fixture(t, {}, { publishCode: 7, publishOutput: 'npm error code E401\nnpm error 401 Unauthorized - unable to authenticate\n' }));
  assert.equal(r.status, 7, r.out);
  assert.match(r.out, /npm error code E401/);
  assert.match(r.out, /401 Unauthorized - unable to authenticate/);
});

test('publish succeeds → ✓ Published', (t) => {
  const r = run(fixture(t, {}, { publishCode: 0, publishOutput: '+ @plot-pm/board@0.39.0\n' }));
  assert.equal(r.status, 0, r.out);
  assert.ok(r.out.includes(`✓ Published @plot-pm/board@${V}`), r.out);
  assert.match(r.out, /\+ @plot-pm\/board@0\.39\.0/);
  assert.ok(r.calls.includes('publish --provenance --access public'), r.calls.join('\n'));
});

test('a prerelease version → its skip line and no npm call except --version', (t) => {
  const r = run(fixture(t, { version: '0.40.0-rc.1' }, {}));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /is a prerelease — 'latest' publishes only final versions; skipping/);
  assert.deepEqual(r.calls, ['--version']);
});

test('a version with no CHANGELOG entry → its skip line and no npm call except --version', (t) => {
  const r = run(fixture(t, { changelog: false }, {}));
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /has no changesets CHANGELOG entry/);
  assert.deepEqual(r.calls, ['--version']);
});

test('create-release.sh holds no npm publish line and calls publish-board.sh once, after the GitHub release step', () => {
  const text = readFileSync(path.join(repoRoot, '.dev', 'scripts', 'create-release.sh'), 'utf8');
  const lines = text.split('\n').filter((l) => !l.trimStart().startsWith('#'));
  assert.ok(!lines.some((l) => /npm publish/.test(l)), 'create-release.sh still runs npm publish');
  const calls = lines.map((l, i) => [l, i] as const).filter(([l]) => l.includes('publish-board.sh'));
  assert.equal(calls.length, 1, calls.map(([l]) => l).join('\n'));
  const releaseStep = lines.findIndex((l) => l.includes('gh release create'));
  assert.ok(releaseStep >= 0 && calls[0]![1] > releaseStep, 'publish-board.sh runs before the GitHub release step');
});
