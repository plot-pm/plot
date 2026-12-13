// Contract test for the parallel-agents cap raise in
// skills/plot/scripts/plot-dispatch.sh (`update_parallel_agents_cap`).
//
// Issue #3838: the cap raise wrote `{"autoDispatch":…,"parallelAgents":…}` with
// printf and dropped every other field, so a switch a person set off read back
// as its `## Plot Config` value. The function now asks
// `board/plot-fleet-cap.mjs`, which merges onto the current settings and logs
// the write. These tests source the function alone, against the shipped bundle.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const dispatch = path.join(scripts, 'plot-dispatch.sh');

let repo: fs.PathLike;
const controls = () => path.join(repo, '.plot', 'state', 'fleet-controls.json');
const log = () => path.join(repo, '.plot', 'state', 'fleet-controls.jsonl');

const raise = (cap: number, scriptDir = scripts) => {
  const env = { ...process.env };
  delete env.PLOT_REPO_ROOT;
  delete env.PLOT_SCRIPTS_DIR;
  return spawnSync(
    'bash',
    [
      '-c',
      'script_dir="$1" repo_root="$2"; . <(sed -n "/^update_parallel_agents_cap() {/,/^}/p" "$3"); update_parallel_agents_cap "$4"',
      '_', scriptDir, repo, dispatch, String(cap),
    ],
    { encoding: 'utf8', env },
  );
};

const seed = (settings: { autoDispatch: boolean; parallelAgents: number; machineOverride: boolean; autoReview: boolean; autoVerify: boolean; autoDesign: boolean; autoAdmit: boolean; }) => {
  fs.mkdirSync(path.dirname(controls()), { recursive: true });
  fs.writeFileSync(controls(), JSON.stringify(settings));
};

const HELD = {
  autoDispatch: true,
  parallelAgents: 2,
  machineOverride: true,
  autoReview: false,
  autoVerify: false,
  autoDesign: false,
  autoAdmit: false,
};

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-cap-raise-'));
  execFileSync('git', ['init', '-q', repo]);
  // The config says ON, so a dropped switch would read back as on.
  fs.writeFileSync(
    path.join(repo, 'CLAUDE.md'),
    '# Scratch\n\n## Plot Config\n\n- **Auto-review:** true\n- **Auto-verify:** true\n',
  );
});
afterEach(() => {
  fs.rmSync(repo, { recursive: true, force: true });
});

test('a cap raise keeps autoReview:false and autoVerify:false the file holds', () => {
  seed(HELD);
  const res = raise(5);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(controls(), 'utf8')), { ...HELD, parallelAgents: 5 });
});

test('a cap raise appends one log line with source dispatch and the full objects', () => {
  seed(HELD);
  assert.equal(raise(5).status, 0);
  const lines = fs.readFileSync(log(), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].source, 'dispatch');
  assert.deepEqual(lines[0].before, HELD);
  assert.deepEqual(lines[0].after, { ...HELD, parallelAgents: 5 });
});

test('a cap raise that changes nothing still logs', () => {
  seed(HELD);
  assert.equal(raise(2).status, 0);
  const lines = fs.readFileSync(log(), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0].before, lines[0].after);
});

test('a cap raise with no file logs before: null', () => {
  assert.equal(raise(4).status, 0);
  const [line] = fs.readFileSync(log(), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(line.before, null);
  assert.equal(line.after.parallelAgents, 4);
  assert.equal(line.after.autoReview, true, 'a switch the file did not hold is seeded from the config');
});

test('a missing bundle fails the raise and writes nothing', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-cap-raise-scripts-'));
  try {
    const res = raise(5, empty);
    assert.notEqual(res.status, 0);
    assert.equal(fs.existsSync(controls()), false);
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});
