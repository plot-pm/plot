// Contract test for scripts/check-skill-script-paths.sh — the gate that refuses
// a repository-relative `skills/plot/scripts/` path in a skill or a prompt
// template.
//
// The path resolves only in the Plot repository. These tests pin the four
// properties that make the gate useful: it refuses a token that starts with the
// path and names the file and line, it passes the same path behind a prefix, it
// errors on a missing template, and it passes on the repository itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const gate = path.join(repoRoot, 'scripts', 'check-skill-script-paths.sh');

const run = (root: string|undefined) => spawnSync('bash', root ? [gate, root] : [gate], { encoding: 'utf8' });

/**
 * A throwaway tree holding one spoke SKILL.md with the given lines and both
 * prompt templates, empty unless `templates` is false.
 */
const treeWith = (lines: string[], { templates = true } = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-skillpaths-'));
  mkdirSync(path.join(dir, 'skills', 'plot-demo'), { recursive: true });
  mkdirSync(path.join(dir, 'skills', 'plot', 'templates'), { recursive: true });
  writeFileSync(path.join(dir, 'skills', 'plot-demo', 'SKILL.md'), [...lines, ''].join('\n'));
  if (templates) {
    writeFileSync(path.join(dir, 'skills', 'plot', 'templates', 'worker-prompt.sh'), '');
    writeFileSync(path.join(dir, 'skills', 'plot', 'templates', 'worker-prompt.md'), '');
  }
  return dir;
};

test('skill script paths gate: refuses a repository-relative script path and names file and line', () => {
  const dir = treeWith(['# Demo', '', 'bash skills/plot/scripts/plot-sprint-state.sh']);
  try {
    const got = run(dir);
    assert.equal(got.status, 1, `a repository-relative path must fail:\n${got.stdout}`);
    assert.match(got.stdout, /::error::/);
    assert.match(got.stdout, /skills\/plot-demo\/SKILL\.md:3:/,
      `the failure must name the file and line:\n${got.stdout}`);
    assert.match(got.stdout, /\.\.\/plot\/scripts\/<script>/,
      `and name the form to use:\n${got.stdout}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('skill script paths gate: refuses the path after a backtick, a quote and a parenthesis', () => {
  for (const line of [
    'Run `skills/plot/scripts/plot-context.sh`.',
    'cmd="skills/plot/scripts/plot-context.sh"',
    "cmd='skills/plot/scripts/plot-context.sh'",
    'out=$(skills/plot/scripts/plot-context.sh)',
    'skills/plot/scripts/plot-context.sh',
  ]) {
    const dir = treeWith([line]);
    try {
      const got = run(dir);
      assert.equal(got.status, 1, `must refuse ${line}:\n${got.stdout}`);
      assert.match(got.stdout, /SKILL\.md:1:/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('skill script paths gate: passes a skill-relative or prefixed path', () => {
  const dir = treeWith([
    'bash ../plot/scripts/plot-sprint-state.sh <slug> Active',
    '"${PLOT_SCRIPT_DIR}/plot-open-pr.sh"',
    '{scripts}/plot-open-pr.sh',
    'node .plot/state/verify/x/tools/skills/plot/scripts/board/plot-verify.mjs prepare x',
  ]);
  try {
    const got = run(dir);
    assert.equal(got.status, 0, `prefixed paths must pass:\n${got.stdout}${got.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('skill script paths gate: a missing prompt template is an error naming the path', () => {
  const dir = treeWith(['# Demo'], { templates: false });
  try {
    const got = run(dir);
    assert.equal(got.status, 1, `a missing template must fail:\n${got.stdout}`);
    assert.match(got.stdout, /skills\/plot\/templates\/worker-prompt\.sh/);
    assert.match(got.stdout, /skills\/plot\/templates\/worker-prompt\.md/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('skill script paths gate: passes on the repository', () => {
  const got = run();
  assert.equal(got.status, 0, `the repository must pass its own gate:\n${got.stdout}${got.stderr}`);
});
