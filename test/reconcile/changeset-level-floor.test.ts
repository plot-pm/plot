// Contract test for scripts/check-changeset-packages.sh — the root package's
// frontmatter level holds the highest skill bump of the same changeset.
//
// The fixtures are handed to the script through its root argument, so the
// asserted population is known rather than whatever `.changeset/` holds today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const check = path.join(repoRoot, 'scripts', 'check-changeset-packages.sh');

const OPEN = '<!' + '--';
const CLOSE = '--' + '>';

const run = (root: string) => spawnSync('bash', [check, root], { encoding: 'utf8' });

/**
 * A changeset with the root at `level` and one skill bumped at `skillLevel`.
 *
 * @param level - the frontmatter level of the root package.
 * @param skillLevel - the level of the one skill in the bumps block.
 * @returns the file's full contents.
 */
const changeset = (level: string, skillLevel: string) =>
  [
    '---',
    `'fixture-root': ${level}`,
    '---',
    '',
    'A description long enough to clear the floor.',
    '',
    OPEN,
    'bumps:',
    '  skills:',
    `    plot-dispatch: ${skillLevel}`,
    CLOSE,
    '',
  ].join('\n');

/**
 * A throwaway repository holding a root manifest and one changeset.
 *
 * @param text - the changeset's contents.
 * @returns the fixture root.
 */
const treeWith = (text: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-changeset-floor-'));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'fixture-root' }));
  mkdirSync(path.join(dir, '.changeset'));
  writeFileSync(path.join(dir, '.changeset', 'one.md'), text);
  return dir;
};

test('floor: a patch root under a minor skill bump exits 1 and names file, levels and skill', () => {
  const dir = treeWith(changeset('patch', 'minor'));
  try {
    const got = run(dir);
    assert.equal(got.status, 1, `${got.stdout}${got.stderr}`);
    assert.match(got.stdout, /::error file=\.changeset\/one\.md::/);
    assert.match(got.stdout, /plot-dispatch: minor > fixture-root: patch/);
    assert.match(got.stdout, /Raise the 'fixture-root' level/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('floor: a minor root under a minor skill bump exits 0', () => {
  const dir = treeWith(changeset('minor', 'minor'));
  try {
    const got = run(dir);
    assert.equal(got.status, 0, `${got.stdout}${got.stderr}`);
    assert.doesNotMatch(got.stdout, /::error/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
