// Contract test for the slice vocabulary in the eleven shipped SKILL.md files
// that slice 2 (`plot-reslice`, `plot-pulse`) does not own.
//
// A Slice holds exactly one branch and belongs to one plan; a Wave is the
// fleet's cohort and spans plans (`DESIGN-slice.md`). Each file says `slice`
// for one branch of one plan and keeps `wave` only on a line marked
// `<!-- cohort -->`, in a code span, or in a fenced block. Wire keys such as
// `waves`, `unsliced_waves` and `prose_wave_names` stay as the scripts emit them.
//
// The match is a case-insensitive substring over the line with code spans
// removed, so `waves`, `Wave 1` and `wave-name` all count. The frontmatter is
// scanned too, because `description:` ships. The cohort markers are pinned per
// file, so a blanket marker fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');

/** Each file and the number of `<!-- cohort -->` lines it may carry. */
const FILES = {
  'skills/plot-reconcile/SKILL.md': 0,
  'skills/plot-implement/SKILL.md': 0,
  'skills/plot-deliver/SKILL.md': 0,
  'skills/plot/SKILL.md': 0,
  'skills/plot-dispatch/SKILL.md': 0,
  'skills/plot-panel/SKILL.md': 3,
  'skills/ralph-plot-sprint/SKILL.md': 0,
  'skills/plot-release/SKILL.md': 0,
  'skills/plot-init/SKILL.md': 0,
  'skills/plot-fleet/SKILL.md': 0,
  'skills/plot-board/SKILL.md': 0,
};

const read = (rel: string) => readFileSync(path.join(repoRoot, rel), 'utf8');

/** Lines outside fenced blocks, with 1-based line numbers. */
const proseLines = (text: string) => {
  let fenced = false;
  return text.split('\n').flatMap((line: string, i: number) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      return [];
    }
    return fenced ? [] : [{ text: line, line: i + 1 }];
  });
};

/** The `rel:line: text` of every prose line that says wave outside a code span and carries no cohort marker. */
const offenders = (rel: string, text: string) =>
  proseLines(text)
    .filter(({ text: l }) => !l.includes('<!-- cohort -->'))
    .filter(({ text: l }) => /wave/i.test(l.replace(/`[^`]*`/g, '')))
    .map(({ text: l, line }) => `${rel}:${line}: ${l.trim()}`);

/** The `rel:line: text` of every line carrying a cohort marker. */
const cohortLines = (rel: string, text: string) =>
  text
    .split('\n')
    .flatMap((l: string, i: number) => (l.includes('<!-- cohort -->') ? [`${rel}:${i + 1}: ${l.trim()}`] : []));

for (const [rel, cohorts] of Object.entries(FILES)) {
  test(`${rel}: no line says wave outside a code span, a fenced block or a cohort-marked line`, () => {
    const found = offenders(rel, read(rel));
    assert.deepEqual(found, [], `${rel} says wave:\n${found.join('\n')}`);
  });

  test(`${rel}: carries ${cohorts} cohort marker(s), each on a line that says wave`, () => {
    const marked = cohortLines(rel, read(rel));
    assert.equal(marked.length, cohorts, `${rel} cohort lines:\n${marked.join('\n')}`);
    const idle = marked.filter((m: string) => !/wave/i.test(m.replace(/`[^`]*`/g, '')));
    assert.deepEqual(idle, [], `${rel} marks a line that does not say wave:\n${idle.join('\n')}`);
  });
}

test('the scan finds wave in prose, frontmatter and plurals, and skips spans, fences and cohort lines', () => {
  const sample = [
    '---',
    'description: report which branch waves are complete',
    '---',
    'Wave 1 (Tracer) is eligible.',
    'The `waves` array is a wire key.',
    'The fleet starts a wave across plans. <!-- cohort -->',
    '```',
    'summary: plans=1 waves=4',
    '```',
    '> a quoted wave-name is prose',
  ].join('\n');
  assert.deepEqual(
    offenders('x', sample).map((o: string) => o.split(':')[1]),
    ['2', '4', '10'],
  );
});

test('plot-implement, plot-dispatch and ralph-plot-sprint name heading order and waits:, not concurrent waves', () => {
  for (const rel of [
    'skills/plot-implement/SKILL.md',
    'skills/plot-dispatch/SKILL.md',
    'skills/ralph-plot-sprint/SKILL.md',
  ]) {
    const text = read(rel);
    assert.match(text, /`waits:`/, `${rel} names waits:`);
    assert.doesNotMatch(text, /next wave|prior wave|blocked wave/i, `${rel} keeps the old order rule`);
  }
  assert.match(read('skills/plot-implement/SKILL.md'), /Heading order is the order rule/);
});
