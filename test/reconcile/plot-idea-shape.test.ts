// Contract test for the author's half of the shape feature in `/plot-idea`:
// the shape question, the `### Kept behaviour` list, the light-plan rule, the
// `duplicate-builds` report and the unattended outcomes. The skill is prose, so
// each assertion reads the section that must carry the text rather than the
// whole file, and a sentence in the wrong place fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, type PathOrFileDescriptor } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const skillMd = path.join(repoRoot, 'skills', 'plot-idea', 'SKILL.md');
const templates = [
  path.join(repoRoot, '.plot', 'templates', 'plan.md'),
  path.join(repoRoot, 'skills', 'plot', 'templates', 'plan.md'),
];

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');

// The text of a section, from its heading to the next heading of the same or a higher level.
const section = (text: string, title: string) => {
  const lines = text.split('\n');
  const start = lines.findIndex((l: string) => /^#{2,6} /.test(l) && l.replace(/^#+ /, '').trim().startsWith(title));
  if (start < 0) return '';
  const level = lines[start].match(/^#+/)![0].length;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l: string) => {
    const m = l.match(/^(#+) /);
    return m && m[1].length <= level;
  });
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
};

// The paragraph or blockquote that opens with the unattended marker inside a section.
const unattended = (text: string) =>
  text
    .split(/\n\s*\n/)
    .filter((block: string) => /Unattended \(`PLOT_UNATTENDED=1`\)/.test(block))
    .join('\n\n');

const skill = () => read(skillMd);
const shapeSection = () => section(skill(), 'The shape question');
const keptSection = () => section(skill(), 'The kept-behaviour question');
const lightSection = () => section(skill(), 'Light plans');

test('step 4 names the shape question with its three parts', () => {
  const step4 = section(skill(), '4. Answer the Ceremony Questions');
  const text = shapeSection();
  assert.ok(text, 'no "The shape question" heading');
  assert.ok(step4.includes(text), 'the shape question is not part of step 4');
  assert.match(text, /\bV\b.*\bA\b.*\bH\b.*\bI\b.*\bO\b/s, 'the five letters are not named');
  assert.match(text, /layer that holds the complexity/);
  assert.match(text, /who resolves it/i);
  assert.match(text, /technology expert/);
  assert.match(text, /domain expert or user/);
  assert.match(text, /nobody special/);
  // The domain rule reads the first whitespace-separated word as the letter.
  assert.match(text, /- \*\*Shape:\*\* A — /, 'the example does not set the letter apart with spaces');
  assert.match(text, /first.*alone as a word|alone as a word/i);
});

test('the shape question changes nothing on approval', () => {
  assert.doesNotMatch(shapeSection(), /refuses? (the )?approv/i);
});

test('the kept-behaviour list names None: and Not derived:', () => {
  const text = keptSection();
  assert.ok(text, 'no "The kept-behaviour question" heading');
  assert.match(text, /### Kept behaviour/);
  assert.match(text, /`None: <reason>`/);
  assert.match(text, /`Not derived: <reason>`/);
  assert.match(text, /file and symbol, or command/);
  assert.match(text, /no parser reads/i);
});

test('a light plan gets no shape question and still writes its list', () => {
  const text = lightSection();
  assert.ok(text, 'no "Light plans" heading');
  assert.match(text, /Type `docs`/);
  assert.match(text, /one slice and `Impl: same branch`/);
  assert.match(text, /no shape question/);
  assert.match(text, /no `Shape:` line/);
  // The shortcut "light plan, so None:" is the defect this half refuses.
  assert.match(text, /touches existing behaviour[^.]*writes the list/);
  assert.match(text, /not `None:`/);
  assert.match(text, /`None: <reason>` only where it touches none/);
});

test('step 6 runs plot-plan-checks.mjs duplicate-builds over plot-plan-meta.sh as a report', () => {
  const step6 = section(skill(), '6. Create the Plan');
  assert.match(step6, /plot-plan-meta\.sh[^\n]*\n?[^\n]*node \.\.\/plot\/scripts\/board\/plot-plan-checks\.mjs duplicate-builds/);
  assert.match(step6, /exits? 0 whether or not/i);
  assert.match(step6, /### Kept behaviour/);
  assert.match(step6, /- \*\*Shape:\*\*/);
});

test('unattended, the agent writes its own three-part Shape line or names no Shape line', () => {
  const text = unattended(shapeSection());
  assert.ok(text, 'the shape question has no Unattended text');
  assert.match(text, /writes its own three-part `Shape:` line/);
  assert.match(text, /no Shape line/);
  assert.match(
    text,
    /PLOT-UNASKED: What shape is this plan\? — default — proceeded; no Shape line, <reason>/,
  );
  assert.doesNotMatch(text, /stop unless/i, 'the Type pattern was copied');
});

test('unattended, the agent drafts the list from code, names Not derived, never writes None: undrafted', () => {
  const text = unattended(keptSection());
  assert.ok(text, 'the kept-behaviour question has no Unattended text');
  assert.match(text, /drafts it from the code its slices touch/);
  assert.match(text, /callers of each symbol/);
  assert.match(
    text,
    /PLOT-UNASKED: What existing behaviour does this plan keep\? — default — proceeded; Not derived, <reason>/,
  );
  assert.match(text, /never writes `None:` for a list it did not derive/);
});

test('Model Guidance has rows for the shape proposal and the kept-list draft', () => {
  const guidance = section(skill(), 'Model Guidance');
  const rows = guidance.split('\n').filter((l: string) => l.startsWith('|'));
  const shape = rows.find((r: string) => /shape proposal/i.test(r));
  const kept = rows.find((r: string) => /kept-list draft/i.test(r));
  assert.ok(shape, 'no Model Guidance row for the shape proposal');
  assert.ok(kept, 'no Model Guidance row for the kept-list draft');
  assert.match(shape, /\| Mid \|/);
  assert.match(kept, /\| Frontier \|/);
});

test('both plan templates carry ### Kept behaviour under ## Design', () => {
  for (const file of templates) {
    const design = section(read(file), 'Design');
    assert.match(design, /^### Kept behaviour$/m, `${path.relative(repoRoot, file)} has no Kept behaviour under ## Design`);
  }
});

test('the skill script paths gate passes', () => {
  execFileSync(path.join(repoRoot, 'scripts', 'check-skill-script-paths.sh'), [repoRoot], { stdio: 'pipe' });
});
