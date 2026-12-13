// Contract test for the slice vocabulary in `plot-reslice` and `plot-pulse`.
//
// A Slice holds exactly one branch and belongs to one plan; a Wave is the
// fleet's cohort and spans plans (`DESIGN-slice.md`). Both SKILL.md files say
// `slice` for one branch of one plan and keep `wave` only on a line marked
// `<!-- cohort -->`, in a code span, or in a fenced block. Wire keys such as
// `waves` and the scan's footer stay as the scripts emit them.
//
// The match is a case-insensitive substring over the line with code spans
// removed, so `waves`, `Wave 1` and `wave-name` all count. The frontmatter is
// scanned too, because `description:` ships.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');

const FILES = ['skills/plot-reslice/SKILL.md', 'skills/plot-pulse/SKILL.md'];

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

for (const rel of FILES) {
  test(`${rel}: no line says wave outside a code span, a fenced block or a cohort-marked line`, () => {
    const found = offenders(rel, readFileSync(path.join(repoRoot, rel), 'utf8'));
    assert.deepEqual(found, [], `${rel} says wave:\n${found.join('\n')}`);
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

test('plot-reslice states one branch per slice and keeps its command name', () => {
  const text = readFileSync(path.join(repoRoot, 'skills/plot-reslice/SKILL.md'), 'utf8');
  assert.match(text, /a slice holds exactly one branch/i);
  assert.match(text, /^name: plot-reslice$/m);
  assert.doesNotMatch(text, /slice that holds several branches/i);
});

test('plot-pulse drops "runnable concurrently" and names heading order', () => {
  const text = readFileSync(path.join(repoRoot, 'skills/plot-pulse/SKILL.md'), 'utf8');
  assert.doesNotMatch(text, /runnable concurrently/i);
  assert.match(text, /Heading order is the order rule/);
});
