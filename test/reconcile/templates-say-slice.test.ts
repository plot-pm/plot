// Contract test for the `## Slices` guidance in both plan templates.
//
// A Slice holds exactly one branch and belongs to one plan; a Wave is the
// fleet's cohort and spans plans (`DESIGN-slice.md`). `sliceVerdicts` in
// `packages/domain/src/rules/eligible.ts` folds over slices in heading order,
// so the template teaches heading order and `waits:`, and keeps `wave` for the
// cohort only.
//
// Two copies carry the guidance: `skills/plot/templates/plan.md`, which every
// adopting repository receives, and `.plot/templates/plan.md`, which this
// repository uses. Each assertion reads both by path, so a rewrite of one copy
// fails on the other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const parser = path.join(repoRoot, 'skills', 'plot', 'scripts', 'plot-plan-meta.sh');

const TEMPLATES = ['skills/plot/templates/plan.md', '.plot/templates/plan.md'];

const read = (rel: string) => readFileSync(path.join(repoRoot, rel), 'utf8');

/** The lines of the `## Slices` section, up to the next `## ` heading, with 1-based line numbers. */
const slicesSection = (rel: string) => {
  const lines = read(rel).split('\n');
  const start = lines.findIndex((l) => /^## Slices\b/.test(l));
  assert.ok(start >= 0, `${rel} has no ## Slices section`);
  const rest = lines.slice(start + 1);
  const len = rest.findIndex((l) => /^## /.test(l));
  return rest.slice(0, len < 0 ? rest.length : len).map((text, i) => ({ text, line: start + 2 + i }));
};

/** The `## Slices` section as one string with runs of whitespace collapsed, so a sentence reads across wrapped lines. */
const slicesProse = (rel: string) => slicesSection(rel).map((l) => l.text).join(' ').replace(/\s+/g, ' ');

test('templates: no Slices line says wave outside inline code or a cohort-marked line', () => {
  const offenders = TEMPLATES.flatMap((rel) =>
    slicesSection(rel)
      .filter(({ text }) => !text.includes('<!-- cohort -->'))
      .filter(({ text }) => /wave/i.test(text.replace(/`[^`]*`/g, '')))
      .map(({ text, line }) => `${rel}:${line}: ${text.trim()}`),
  );
  assert.deepEqual(offenders, [], `the Slices guidance says wave:\n${offenders.join('\n')}`);
});

test('templates: the Slices guidance states one branch per slice', () => {
  for (const rel of TEMPLATES) {
    assert.match(slicesProse(rel), /a slice holds exactly one branch/i, `${rel} does not state one branch per slice`);
  }
});

test('templates: the Slices guidance names heading order as the order rule', () => {
  for (const rel of TEMPLATES) {
    const prose = slicesProse(rel);
    assert.match(prose, /Heading order is the order rule/, `${rel} does not name heading order`);
    assert.match(prose, /every slice ABOVE it has merged/, `${rel} does not say a slice waits on every slice above it`);
  }
});

test('templates: the Slices guidance names waits: for a prerequisite in any plan', () => {
  for (const rel of TEMPLATES) {
    assert.match(
      slicesProse(rel),
      /in this plan or in any other, names the prerequisite in a `waits:` annotation/,
      `${rel} does not name waits:`,
    );
    assert.match(slicesProse(rel), /Annotations \([^)]*waits:[^)]*\) must sit on/, `${rel} omits waits: from its annotation list`);
  }
});

test('templates: the Slices guidance drops the numbered-heading advice', () => {
  for (const rel of TEMPLATES) {
    assert.doesNotMatch(read(rel), /### Wave \d/, `${rel} still advises numbered headings`);
  }
});

/** Parse one template with two slices appended before `## Notes`; the exit code is checked by execFileSync. */
const parseFromTemplate = (rel: string) => {
  const slices = '### Tracer\n\n- `docs/fixture-tracer`\n\n### Second\n\n- `docs/fixture-second` <!-- waits: docs/other -->\n\n';
  const src = read(rel).replace(/^## Notes/m, `${slices}## Notes`);
  const dir = mkdtempSync(path.join(tmpdir(), 'plot-templates-say-slice-'));
  const f = path.join(dir, '2026-12-01-fixture.md');
  writeFileSync(f, src);
  try {
    return JSON.parse(execFileSync('bash', [parser, f], { encoding: 'utf8' }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

// Both templates with the same two slices appended. `feature/<slug>` is a
// branch line the template itself carries outside any comment, under its own
// `### <Name>` heading.
test('templates: plot-plan-meta.sh parses a plan from each template with the same branches as before', () => {
  for (const rel of TEMPLATES) {
    const meta = parseFromTemplate(rel);
    assert.deepEqual(meta.branches, ['docs/fixture-second', 'docs/fixture-tracer', 'feature/<slug>'], rel);
    assert.deepEqual(
      meta.waves.map((w: { name: any; branches: any[]; }) => [w.name, w.branches.map((b: { branch: any; }) => b.branch)]),
      [['<Name>', ['feature/<slug>']], ['Tracer', ['docs/fixture-tracer']], ['Second', ['docs/fixture-second']]],
      rel,
    );
    assert.deepEqual(meta.waves[2].branches[0].waits_on, ['docs/other'], rel);
  }
});

test('templates: the Slices guidance gives every slice a heading, a single slice included', () => {
  for (const rel of TEMPLATES) {
    assert.match(
      slicesProse(rel),
      /EVERY slice gets a `### <Name>` heading, including a plan with only one/,
      `${rel} does not say that a single slice needs a heading`,
    );
  }
});

const transition = path.join(repoRoot, 'skills', 'plot', 'scripts', 'board', 'plot-transition.mjs');

/**
 * Fill one template the way `/plot-idea` step 6 does: substitute `<title>` and
 * `<slug>`, name the slice, and describe its branch. No slice is appended, so
 * the result holds only what the template itself teaches.
 */
const fillLikePlotIdea = (rel: string) =>
  read(rel)
    .replaceAll('<title>', 'Tally median')
    .replaceAll('<slug>', 'tally-median')
    .replaceAll('### <Name>', '### Median of a tally')
    .replace(/^(- `feature\/tally-median`) — <description>$/m, '$1 — report the median of a tally');

// The approval's slice check: `plot-plan-meta.sh` reads the plan and
// `plot-transition.mjs --check-slices` answers it, exit 0 for every branch
// under a heading and 1 for a branch under none.
test('templates: a one-slice plan filled the way plot-idea does passes the approval slice check', () => {
  for (const rel of TEMPLATES) {
    const dir = mkdtempSync(path.join(tmpdir(), 'plot-templates-say-slice-'));
    try {
      const f = path.join(dir, '2026-12-21-tally-median.md');
      writeFileSync(f, fillLikePlotIdea(rel));
      const meta = execFileSync('bash', [parser, f], { encoding: 'utf8' });
      assert.deepEqual(JSON.parse(meta).branches, ['feature/tally-median'], rel);
      const check = spawnSync('node', [transition, '--check-slices', 'tally-median'], { input: meta, encoding: 'utf8' });
      assert.equal(check.status, 0, `${rel}: the approval refuses the plan plot-idea writes:\n${check.stderr}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});
