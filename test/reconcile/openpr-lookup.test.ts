// Contract test for skills/plot/scripts/plot-open-pr.sh's plan lookup: the
// script reads `board/plot-plan-for-branch.mjs`'s exit code, refuses a missing
// lookup bundle, and refuses every exit other than 0 and 1 with the code and
// the bundle's stderr, opening nothing — `--dry-run` included.
//
// The scripts are copied into a sandbox so the lookup bundle can be removed or
// stubbed. Both cases stop before the slice bundle or the host is asked, so a
// placeholder slice bundle and no host stub suffice.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(here, '..', '..', 'skills', 'plot', 'scripts');

let tmp: fs.PathLike;

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-openpr-lookup-'));
});

after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A scripts dir holding the opener, its temp helper, a placeholder slice bundle and `lookup` (or none). */
const scriptsWith = (name: string, lookup: string|NodeJS.ArrayBufferView<ArrayBufferLike>|undefined) => {
  const dir = path.join(tmp, name, 'scripts');
  fs.mkdirSync(path.join(dir, 'board'), { recursive: true });
  for (const file of ['plot-open-pr.sh', 'plot-tmp.sh']) fs.copyFileSync(path.join(SCRIPTS, file), path.join(dir, file));
  fs.writeFileSync(path.join(dir, 'board', 'plot-slice-pr.mjs'), 'process.exit(3);\n');
  if (lookup !== undefined) fs.writeFileSync(path.join(dir, 'board', 'plot-plan-for-branch.mjs'), lookup);
  return dir;
};

/** A git repository with `feature/alpha` checked out. */
const repoIn = (name: string) => {
  const repo = path.join(tmp, name, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'feature/alpha', repo]);
  return repo;
};

const openPr = (scripts: string, repo: string) =>
  spawnSync('bash', [path.join(scripts, 'plot-open-pr.sh'), '--dry-run'], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: tmp },
  });

test('open-pr: a missing plan lookup bundle refuses and names it', () => {
  const scripts = scriptsWith('missing', undefined);
  const result = openPr(scripts, repoIn('missing'));
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /cannot find .*board\/plot-plan-for-branch\.mjs/);
  assert.equal(result.stdout, '');
});

test('open-pr: a lookup that exits 2 refuses with the code and the bundle text', () => {
  const scripts = scriptsWith('unread', "process.stderr.write('boom\\n');\nprocess.exit(2);\n");
  const result = openPr(scripts, repoIn('unread'));
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /plan lookup exited 2/);
  assert.match(result.stderr, /boom/);
  assert.equal(result.stdout, '');
});
