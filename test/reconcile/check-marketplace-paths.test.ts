// Contract test for scripts/check-marketplace-paths.sh — the gate that keeps a
// path into the marketplace checkout out of shipped scripts and docs.
//
// `~/.claude/plugins/marketplaces/<marketplace>/` is the marketplace's git
// checkout and can carry unreleased commits; five Plot entries read it until
// `every-plot-entry-runs-the-installed-plugin`. These tests pin both
// directions: the gate refuses every form that builds the path, and it passes
// prose, comments, the allowlisted rule and the generated bundles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const gate = path.join(repoRoot, 'scripts', 'check-marketplace-paths.sh');

const run = (root: string) => spawnSync('bash', [gate, root], { encoding: 'utf8' });

/** A throwaway tree holding the given files, keyed by path relative to its root. */
const treeOf = (files: Record<string, string>) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-marketplace-gate-'));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
  return dir;
};

/** Runs the gate over a tree of `files` and removes the tree. */
const gateOver = (files: Record<string, string>) => {
  const dir = treeOf(files);
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('marketplace gate: refuses a script holding the literal path and names the file and line', () => {
  const got = gateOver({
    'skills/plot/scripts/demo.sh': [
      '#!/usr/bin/env bash',
      'set -u',
      'scripts=~/.claude/plugins/marketplaces/x/skills/plot/scripts',
      '',
    ].join('\n'),
  });
  assert.equal(got.status, 1, `the literal path must fail:\n${got.stdout}`);
  assert.match(got.stdout, /skills\/plot\/scripts\/demo\.sh:3:/, `and name the file and line:\n${got.stdout}`);
});

test('marketplace gate: refuses a path composed from $HOME, ${HOME}, a variable or a substitution', () => {
  for (const line of [
    'p="$HOME/.claude/plugins/marketplaces/plot-marketplace"',
    'p="${HOME}/.claude/plugins/marketplaces/plot-marketplace"',
    'p="${PLUGINS}/marketplaces/plot-marketplace"',
    'p="$plugin_root/marketplaces"',
    'p="$(plugin_root)/marketplaces/m"',
  ]) {
    const got = gateOver({ 'skills/plot/scripts/demo.sh': `#!/usr/bin/env bash\n${line}\n` });
    assert.equal(got.status, 1, `must refuse: ${line}\n${got.stdout}`);
  }
});

test('marketplace gate: refuses a TypeScript join over the directory name', () => {
  const got = gateOver({
    'packages/board/src/server/entry/other.ts': "const m = join(pluginRoot, 'marketplaces');\n",
  });
  assert.equal(got.status, 1, got.stdout);
  assert.match(got.stdout, /other\.ts:1:/);
});

test('marketplace gate: a comment, a bare directory name and the explanatory sentence pass', () => {
  const got = gateOver({
    'skills/plot/scripts/demo.sh': [
      '#!/usr/bin/env bash',
      '# ~/.claude/plugins/marketplaces/x/skills/plot/scripts was the bug',
      'echo ok  # not "$HOME/.claude/plugins/marketplaces/x"',
      "printf 'the marketplaces/ copy is searched last\\n'",
      '',
    ].join('\n'),
    'packages/domain/src/rules/other.ts': [
      '/**',
      ' * `~/.claude/plugins/marketplaces/<m>/` is the checkout.',
      ' */',
      '// $HOME/.claude/plugins/marketplaces',
      '',
    ].join('\n'),
    'docs/adoption-guide.md': [
      '# Adoption',
      '',
      'The installed copy is under `~/.claude/plugins/cache/`. `~/.claude/plugins/marketplaces/plot-marketplace/` is the marketplace\'s git checkout, which can carry unreleased commits. Use the cache copy.',
      '',
    ].join('\n'),
  });
  assert.equal(got.status, 0, got.stdout);
  assert.match(got.stdout, /Marketplace paths: clean\./);
});

test('marketplace gate: the explanatory sentence exempts itself, not the rest of its line', () => {
  const got = gateOver({
    'docs/adoption-guide.md':
      "`~/.claude/plugins/marketplaces/m/` is the marketplace's git checkout. Set `PLOT_SCRIPTS=~/.claude/plugins/marketplaces/m/skills/plot/scripts`.\n",
  });
  assert.equal(got.status, 1, got.stdout);
  assert.match(got.stdout, /docs\/adoption-guide\.md:1:/);
});

test('marketplace gate: it scans the guide, which holds the install path', () => {
  const got = gateOver({
    'docs/guide.md': 'Set `PLOT_SCRIPTS=~/.claude/plugins/marketplaces/m/skills/plot/scripts`.\n',
  });
  assert.equal(got.status, 1, got.stdout);
  assert.match(got.stdout, /docs\/guide\.md:1:/);
});

test('marketplace gate: the allowlisted rule passes, and the same line elsewhere fails', () => {
  const line = "const MARKETPLACES = join(pluginRoot, 'marketplaces');\n";
  const allowed = gateOver({ 'packages/domain/src/rules/plugin-install.ts': line });
  assert.equal(allowed.status, 0, `the allowlisted rule must pass:\n${allowed.stdout}`);

  const other = gateOver({ 'packages/domain/src/rules/plugin-other.ts': line });
  assert.equal(other.status, 1, `the same line outside the allowlist must fail:\n${other.stdout}`);
});

test('marketplace gate: the generated bundles and test fixtures are not scanned', () => {
  const line = 'const p = "~/.claude/plugins/marketplaces/x/skills/plot/scripts";\n';
  const got = gateOver({
    'skills/plot/scripts/board/board-server.mjs': line,
    'skills/plot/scripts/plot-real.sh': '#!/usr/bin/env bash\necho ok\n',
    'packages/board/test/unit/x.test.ts': line,
  });
  assert.equal(got.status, 0, got.stdout);
});

test('marketplace gate: fails when it scans zero files', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-marketplace-gate-'));
  try {
    const got = run(dir);
    assert.equal(got.status, 1, `an empty scan set must fail:\n${got.stdout}`);
    assert.match(got.stdout, /scanned zero files/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("marketplace gate: passes on the repository's own tree", () => {
  const got = run(repoRoot);
  assert.equal(got.status, 0, got.stdout);
  assert.match(got.stdout, /Marketplace paths: clean\./);
});
