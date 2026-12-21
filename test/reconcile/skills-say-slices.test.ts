// Contract test for the word the skills teach: `## Slices`, not `## Branches`.
//
// `plot-plan-meta.sh` settles which is accurate, in its own comment: a Slice
// holds one branch and belongs to one plan; a Wave is the fleet cohort that
// spans plans, and the section was always the former. The skills taught the
// legacy word eighteen times against one correct use, so every plan written
// from a skill carried it forward.
//
// WHY PROSE NEEDS A STRUCTURAL GATE, and why this one is shaped as it is:
//
// The obvious implementation — `sed -i 's/## Branches/## Slices/g'` over
// `skills/` — produces the same occurrence total as the correct change and
// breaks it in two ways a count cannot see:
//
//   1. ONE INSTRUCTION IS TOLERANT. `plot-deliver` describes what its reader
//      ACCEPTS. It must GAIN `## Slices` and KEEP `Branches`: narrowed to
//      strict it stops reading the 600+ plans on this estate that say the
//      legacy word, and every other test still passes.
//   2. A BLANKET `grep → 0` GATE WOULD FALSIFY SHIPPED HISTORY.
//      `plot-plan-meta.sh` records "renaming its `## Branches` to `## Slices`
//      took it from 6 branches to 0" — a sentence that must keep the word to
//      stay true — and the same gate would rewrite changelog entries and the
//      fixtures whose whole purpose is proving the parser still reads it.
//
// So every assertion below names a FILE and a SENTENCE. Nothing here counts
// occurrences repo-wide: that number went 632 → 656 between the plan's
// approval and its dispatch, so a gate phrased as a total would already be
// failing for a reason unrelated to the work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');

/** Read one repo-relative file. */
const read = (rel: string) => {
  const p = path.join(repoRoot, rel);
  assert.ok(existsSync(p), `${rel} is missing`);
  return readFileSync(p, 'utf8');
};

/**
 * The files that must teach `## Slices` and carry no `## Branches` at all.
 *
 * NAMED EXPLICITLY RATHER THAN GLOBBED. A glob over `skills/` would sweep in
 * the two tolerant instructions and the one line that keeps both words, which
 * are the whole difficulty of this change.
 */
const TEACH_SLICES = [
  'skills/plot/SKILL.md',
  'skills/plot-approve/SKILL.md',
  'skills/plot-implement/SKILL.md',
  'skills/plot-reconcile/SKILL.md',
  'skills/plot/templates/plan.md',
  'docs/guide.md',
  'skills/tracer-bullets/README.md',
];

for (const rel of TEACH_SLICES) {
  test(`${rel} teaches \`## Slices\` and no longer says \`## Branches\``, () => {
    const text = read(rel);
    assert.ok(text.includes('## Slices'), `${rel} does not teach \`## Slices\``);
    assert.ok(
      !text.includes('## Branches'),
      `${rel} still says \`## Branches\` — every occurrence in this file is an instruction`,
    );
  });
}

test('the SHIPPED template teaches Slices — the highest-value target', () => {
  // Every adopting project receives this file. It said `## Branches` while
  // this repository's own `.plot/templates/plan.md` said `## Slices`: we had
  // fixed ours and shipped theirs.
  const shipped = read('skills/plot/templates/plan.md');
  assert.match(shipped, /^## Slices$/m, 'the shipped template has no `## Slices` heading');

  // The local template is the reference, and it is NOT this branch's to change.
  const local = read('.plot/templates/plan.md');
  assert.match(local, /^## Slices$/m, 'the local template no longer says `## Slices`');
});

test('plot-deliver stays TOLERANT — it gains Slices and keeps Branches', () => {
  // THE TRAP A FIND-AND-REPLACE FALLS INTO. This sentence describes what the
  // reader ACCEPTS, so narrowing it to `Slices` alone silently stops it
  // reading every legacy plan while passing every other test.
  const text = read('skills/plot-deliver/SKILL.md');
  const line = text.split('\n').find((l) => l.includes('Parse it for PR references'));
  assert.ok(line, 'the plan-parsing instruction is gone from plot-deliver');
  assert.ok(line.includes('## Slices'), 'plot-deliver does not accept `## Slices`');
  assert.ok(line.includes('## Branches'), 'plot-deliver NARROWED — it no longer accepts `## Branches`');
});

test('the Slice/Wave distinction is stated ONCE, where a reader meets it', () => {
  // Stating it in all nine skills is what the plan forbids. It belongs in the
  // guide, two lines above where waves are introduced, because that is the
  // first place a reader is asked to tell the two apart. Before this it lived
  // only in a script comment, invisible to the person writing a plan.
  const guide = read('docs/guide.md');
  assert.equal(
    guide.split('A slice is not a wave.').length - 1,
    1,
    'the Slice/Wave distinction is not stated exactly once in docs/guide.md',
  );

  const others = [
    'skills/plot/SKILL.md',
    'skills/plot-approve/SKILL.md',
    'skills/plot-deliver/SKILL.md',
    'skills/plot-implement/SKILL.md',
      'skills/plot-reconcile/SKILL.md',
      'skills/plot/intro-to-using-plot.md',
    ];
  for (const rel of others) {
    assert.ok(
      !read(rel).includes('A slice is not a wave.'),
      `${rel} repeats the distinction — the plan says state it ONCE`,
    );
  }
});

test('the parser still reads all three spellings, and this change did not touch it', () => {
  // The skills changed what they TEACH, never what the parser ACCEPTS. One
  // branch in `plot-plan-meta.sh` handles all three, and its own comment says
  // the heading word no longer picks the layout.
  const parser = read('skills/plot/scripts/plot-plan-meta.sh');
  for (const spelling of ['## Branches', '## Waves', '## Slices']) {
    assert.ok(
      parser.includes(spelling),
      `the parser no longer mentions ${spelling} — a spelling was dropped`,
    );
  }

  // THE PARSER'S OWN RECORDED MEASUREMENT MUST KEEP THE WORD TO STAY TRUE.
  // This is the sentence a blanket `grep → 0` gate would have falsified.
  assert.ok(
    parser.includes('`## Branches` to `## Slices`'),
    "the parser's recorded measurement was rewritten — it must keep both words to stay true",
  );
});

/** Step 6 of plot-idea, from its heading to the next `### ` step heading. */
const plotIdeaStep6 = () => {
  const lines = read('skills/plot-idea/SKILL.md').split('\n');
  const start = lines.findIndex((l) => /^### 6\. /.test(l));
  assert.ok(start >= 0, 'skills/plot-idea/SKILL.md has no step 6');
  const end = lines.findIndex((l, i) => i > start && /^### \d+\. /.test(l));
  return lines.slice(start, end < 0 ? lines.length : end);
};

test('plot-idea step 6 tells the agent to write a `### ` heading for every slice', () => {
  const prose = plotIdeaStep6().join(' ').replace(/\s+/g, ' ');
  assert.match(
    prose,
    /every slice under a `### <Name>` heading, including a plan with only one/i,
    'step 6 does not tell the agent to write a heading above each branch line',
  );
});

test('plot-idea step 6 shows every branch line under a `### ` heading', () => {
  // An indented example block is the shape the agent copies. A branch line
  // with no heading above it in the same block teaches the unnamed slice that
  // the approval refuses.
  const step = plotIdeaStep6();
  const branchLines = step.map((l, i) => ({ l, i })).filter(({ l }) => /^\s+- `feature\/<slug>`/.test(l));
  assert.ok(branchLines.length > 0, 'step 6 shows no branch-line example');
  for (const { l, i } of branchLines) {
    const above = step.slice(0, i).reverse();
    const blockEnd = above.findIndex((x) => x.trim() !== '' && !/^\s{4}/.test(x));
    const block = blockEnd < 0 ? above : above.slice(0, blockEnd);
    assert.ok(
      block.some((x) => /^\s{4}### \S/.test(x)),
      `step 6 shows a branch line with no \`### \` heading above it:\n${l}`,
    );
  }
});
