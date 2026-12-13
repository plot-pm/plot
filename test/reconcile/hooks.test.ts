// Contract test for hooks/hooks.json — the PreToolUse gate wiring.
// The command string carries escaped inner quotes:
//   "\"${CLAUDE_PLUGIN_ROOT}/skills/plot/scripts/plot-gates.sh\""
// Those quotes are load-bearing: the gate is fail-open by design, so an
// unquoted expansion under a plugin root containing a space would not
// error — it would silently never fire. This pins (a) the JSON decodes to
// a shell line that survives a space in CLAUDE_PLUGIN_ROOT and still
// blocks, and (b) the unquoted form degrades to exactly that silent miss.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, cpSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Every directory this file creates, removed after its last test by the exact
// path mkdtempSync returned — never by a glob over the shared temp directory.
const made: string[] = [];
const scratch = (prefix: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  made.push(dir);
  return dir;
};
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');

const hooksJson = JSON.parse(readFileSync(path.join(repoRoot, 'hooks', 'hooks.json'), 'utf8'));
const hookCommands = hooksJson.hooks.PreToolUse[0].hooks.map((h: { command: any; }) => h.command);
const hookCommand = hookCommands[0];

// A plugin root whose path contains a space, holding the real scripts.
function pluginRootWithSpace() {
  const base = scratch('plot-hooks-');
  const root = path.join(base, 'plot plugin');
  mkdirSync(path.join(root, 'skills', 'plot'), { recursive: true });
  cpSync(path.join(repoRoot, 'skills', 'plot', 'scripts'), path.join(root, 'skills', 'plot', 'scripts'), {
    recursive: true,
  });
  return root;
}

// Minimal blocking fixture: Draft plan + staged impl file on its branch.
// A repo where the gate MUST block: a Draft plan on the shared ref, an
// implementation commit staged on a branch that implements it.
//
// The bare origin is load-bearing. The gate reads the plan from origin/<main>,
// so a fixture without a remote makes it fail open — and these tests prove a
// shell-quoting property THROUGH the block, so a fail-open fixture would let
// them pass while proving nothing about quoting at all.
function blockingRepo() {
  const tmp = scratch('plot-hooks-repo-');
  const dir = path.join(tmp, 'repo');
  mkdirSync(dir, { recursive: true });
  const sh = (c: string) => execSync(c, { cwd: dir, stdio: 'pipe' });
  sh('git init -q -b main && git config user.email t@t && git config user.name t && git config commit.gpgsign false');
  writeFileSync(path.join(dir, 'README.md'), 'x');
  mkdirSync(path.join(dir, 'docs', 'plans'), { recursive: true });
  writeFileSync(
    path.join(dir, 'docs', 'plans', '2026-01-01-x.md'),
    '# P\n\n## Status\n\n- **Phase:** Draft\n- **Type:** feature\n',
  );
  sh('git add -A && git commit -qm init');

  const origin = path.join(tmp, 'origin.git');
  execSync(`git init --bare -q -b main "${origin}"`, { cwd: tmp, stdio: 'pipe' });
  sh(`git remote add origin "${origin}" && git push -q origin main`);
  sh('git remote set-head origin main');

  sh('git checkout -qb feature/x');
  mkdirSync(path.join(dir, 'src'), { recursive: true });
  writeFileSync(path.join(dir, 'src', 'a.js'), 'y');
  sh('git add -A');
  return dir;
}

function runHookCommand(command: string, cwd: string, pluginRoot: string) {
  return spawnSync('sh', ['-c', command], {
    cwd,
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: pluginRoot },
    input: JSON.stringify({ tool_input: { command: 'git commit -m x' } }),
    encoding: 'utf8',
  });
}

test('hooks.json: quoted command survives a space in CLAUDE_PLUGIN_ROOT and blocks', () => {
  const root = pluginRootWithSpace();
  const repo = blockingRepo();
  const r = runHookCommand(hookCommand, repo, root);
  assert.equal(r.status, 2, `gate must fire and block (stderr: ${r.stderr})`);
  assert.match(r.stderr, /still Draft/);
});

test('hooks.json: the unquoted form would fail open silently (why the quotes exist)', () => {
  const root = pluginRootWithSpace();
  const repo = blockingRepo();
  const unquoted = hookCommand.replaceAll('"', '');
  const r = runHookCommand(unquoted, repo, root);
  assert.notEqual(r.status, 2, 'unquoted expansion must not reach the gate');
  assert.equal(r.status, 127, 'sh reports command-not-found — which hook runners treat as allow');
});

// Every hook command carries the same escaped quotes for the same reason, and a
// test naming only the first would let the next entry ship unquoted — the exact
// silent miss the two tests above exist to pin.
test('hooks.json: every PreToolUse command quotes its plugin-root expansion', () => {
  assert.ok(hookCommands.length >= 1, 'plot-gates.sh is wired');
  for (const command of hookCommands) {
    assert.match(
      command,
      /^"\$\{CLAUDE_PLUGIN_ROOT\}\/[^"]+"$/,
      `unquoted expansion in: ${command} — a plugin root with a space would silently never fire`,
    );
  }
});

// The state gate is reached through plot-gates.sh, which is wired, and its
// launcher is on disk. A hook entry naming a missing file is a gate that never
// fires, which reads exactly like a gate that passed.
test('hooks.json: the state gate is reached through plot-gates.sh, and both scripts are on disk', () => {
  assert.equal(hookCommands.some((c: string|string[]) => c.includes('plot-state-gate.sh')), false, 'the state gate has no entry of its own');
  assert.equal(hookCommands.some((c: string|string[]) => c.includes('plot-phase-gate.sh')), false, 'the phase gate has no entry of its own');
  const wired = hookCommands.find((c: string|string[]) => c.includes('plot-gates.sh'));
  assert.ok(wired, 'plot-gates.sh must be a PreToolUse hook');
  const rel = wired.replaceAll('"', '').replace('${CLAUDE_PLUGIN_ROOT}/', '');
  assert.ok(existsSync(path.join(repoRoot, rel)), `${rel} must exist`);
  assert.ok(existsSync(path.join(repoRoot, 'skills/plot/scripts/plot-state-gate.sh')), 'the state launcher must exist');
});
