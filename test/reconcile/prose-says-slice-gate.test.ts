// Contract test for scripts/check-prose-says-slice.sh — the gate that refuses
// `wave` in the two plan templates and every skills/*/SKILL.md, outside an
// inline code span, a fenced block and a `<!-- cohort -->` line.
//
// Each test pins a property a naive gate lacks: a location in the refusal,
// substring matching, the three exemptions and no fourth, the frontmatter, the
// ignored files, and failure on a missing scanned file. Exit codes decide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const gate = path.join(repoRoot, 'scripts', 'check-prose-says-slice.sh');

const run = (root: string|undefined) => spawnSync('bash', root ? [gate, root] : [gate], { encoding: 'utf8' });

const SKILL = 'skills/plot-demo/SKILL.md';
const HUB_TEMPLATE = 'skills/plot/templates/plan.md';
const REPO_TEMPLATE = '.plot/templates/plan.md';

/**
 * A throwaway tree holding one spoke SKILL.md and both plan templates, each
 * clean unless `files` overrides it. A `null` value leaves that file out.
 */
const treeWith = (files = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-prose-slice-'));
  const all = {
    [SKILL]: ['---', 'name: plot-demo', 'description: Demo skill.', '---', '# Demo'],
    [HUB_TEMPLATE]: ['# Plan', '## Slices'],
    [REPO_TEMPLATE]: ['# Plan', '## Slices'],
    ...files,
  };
  for (const [rel, lines] of Object.entries(all)) {
    if (lines === null) continue;
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), [...lines, ''].join('\n'));
  }
  return dir;
};

const withTree = (files: {}|undefined, check: { (got: any): void; (got: any): void; (got: any): void; (got: any): void; (got: any): void; (got: any): void; (got: any): void; (got: any): void; (got: any): void; (got: any): void; (got: any): void; (got: any): void; (arg0: SpawnSyncReturns<string>): void; }) => {
  const dir = treeWith(files);
  try {
    check(run(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('prose says slice gate: refuses an unmarked wave and names file and line', () => {
  for (const rel of [SKILL, HUB_TEMPLATE, REPO_TEMPLATE]) {
    withTree({ [rel]: ['# Title', '', 'Add a wave for the next branch.'] }, (got: { status: unknown; stdout: string|string[]; }) => {
      assert.equal(got.status, 1, `${rel} must fail:\n${got.stdout}`);
      assert.match(got.stdout, /::error::/);
      assert.ok(got.stdout.includes(`${rel}:3:`), `the failure must name ${rel}:3:\n${got.stdout}`);
    });
  }
});

test('prose says slice gate: matches waves, Wave 3, wave-name and WAVE', () => {
  for (const line of ['Two waves ship.', '### Wave 3', 'Name the wave-name.', 'THE WAVE.']) {
    withTree({ [SKILL]: [line] }, (got: { status: unknown; stdout: string; }) => {
      assert.equal(got.status, 1, `must refuse "${line}":\n${got.stdout}`);
      assert.match(got.stdout, /SKILL\.md:1:/);
    });
  }
});

test('prose says slice gate: passes a cohort-marked line', () => {
  withTree({ [SKILL]: ['A wave spans plans. <!-- cohort -->'] }, (got: { status: unknown; stdout: any; stderr: any; }) => {
    assert.equal(got.status, 0, `a cohort line must pass:\n${got.stdout}${got.stderr}`);
  });
});

test('prose says slice gate: passes an inline code span', () => {
  withTree({ [SKILL]: ['The scan emits `waves[]` and `long_wave_names`.'] }, (got: { status: unknown; stdout: any; stderr: any; }) => {
    assert.equal(got.status, 0, `a code span must pass:\n${got.stdout}${got.stderr}`);
  });
});

test('prose says slice gate: passes a fenced block, backtick or tilde', () => {
  withTree({ [SKILL]: ['```bash', 'echo wave', '```', '~~~', 'Wave 2', '~~~', 'Done.'] }, (got: { status: unknown; stdout: any; stderr: any; }) => {
    assert.equal(got.status, 0, `a fenced block must pass:\n${got.stdout}${got.stderr}`);
  });
});

test('prose says slice gate: scans after a fence closes', () => {
  withTree({ [SKILL]: ['```', 'wave', '```', 'One wave.'] }, (got: { status: unknown; stdout: string; }) => {
    assert.equal(got.status, 1, `prose after a fence must be scanned:\n${got.stdout}`);
    assert.match(got.stdout, /SKILL\.md:4:/);
  });
});

test('prose says slice gate: an unclosed fence names the file', () => {
  withTree({ [SKILL]: ['```', 'wave'] }, (got: { status: unknown; stdout: string; }) => {
    assert.equal(got.status, 0, `the rest of the file is fenced:\n${got.stdout}`);
    assert.match(got.stdout, /note:.*\n.*skills\/plot-demo\/SKILL\.md/);
  });
});

test('prose says slice gate: refuses a blockquoted wave', () => {
  withTree({ [SKILL]: ['> A wave is quoted here.'] }, (got: { status: unknown; stdout: string; }) => {
    assert.equal(got.status, 1, `a blockquote is not a fence:\n${got.stdout}`);
    assert.match(got.stdout, /SKILL\.md:1:/);
  });
});

test('prose says slice gate: refuses a wave in the frontmatter description', () => {
  withTree({ [SKILL]: ['---', 'name: plot-demo', 'description: Runs one wave.', '---', '# Demo'] }, (got: { status: unknown; stdout: string; }) => {
    assert.equal(got.status, 1, `the frontmatter is prose:\n${got.stdout}`);
    assert.match(got.stdout, /SKILL\.md:3:/);
  });
});

test('prose says slice gate: ignores README.md and docs/plans/', () => {
  withTree({
    'skills/plot-demo/README.md': ['A wave.'],
    'docs/plans/2026-01-01-x.md': ['### Wave 1'],
  }, (got: { status: unknown; stdout: any; stderr: any; }) => {
    assert.equal(got.status, 0, `ignored files must not fail:\n${got.stdout}${got.stderr}`);
  });
});

test('prose says slice gate: a missing scanned file fails and names the path', () => {
  for (const rel of [HUB_TEMPLATE, REPO_TEMPLATE]) {
    withTree({ [rel]: null }, (got: { status: unknown; stdout: string|string[]; }) => {
      assert.equal(got.status, 1, `a missing ${rel} must fail:\n${got.stdout}`);
      assert.ok(got.stdout.includes(rel), `the failure must name ${rel}:\n${got.stdout}`);
    });
  }
});

test('prose says slice gate: an empty skill set fails', () => {
  withTree({ [SKILL]: null }, (got: { status: unknown; stdout: any; }) => {
    assert.equal(got.status, 1, `no SKILL.md must fail:\n${got.stdout}`);
  });
});

test('prose says slice gate: passes on the repository', () => {
  const got = run();
  assert.equal(got.status, 0, `the repository must pass its own gate:\n${got.stdout}${got.stderr}`);
});
