// Contract test for the shape panel in `/challenge-the-plan`: a second
// `/plot-panel` call with one "Shape and slices" juror over a blind copy of the
// plan, run first on both engines. The skill is prose, so each assertion reads
// the section that must carry the text, and a sentence in the wrong place fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, type PathOrFileDescriptor } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const skillMd = path.join(repoRoot, 'skills', 'challenge-the-plan', 'SKILL.md');
const shapesMd = path.join(repoRoot, 'skills', 'feature-shapes', 'SKILL.md');

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');
const skill = () => read(skillMd);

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

// Line index of the first heading that starts with the title.
const headingAt = (text: string, title: string) =>
  text.split('\n').findIndex((l: string) => /^#{2,6} /.test(l) && l.replace(/^#+ /, '').trim().startsWith(title));

const shapePanel = () => section(skill(), 'The shape panel');

test('the shape panel section names the lens, the prefix and the round number', () => {
  const text = shapePanel();
  assert.ok(text, 'no "The shape panel" heading');
  assert.match(text, /Shape and slices/);
  assert.match(text, /`shape-and-slices`/);
  assert.match(text, /`shape-r<N>-`/);
  assert.match(text, /one more than the highest/i);
  assert.match(text, /`\.plot\/panels\/<subject>\/`/);
  assert.match(text, /`shape-r<N>-shape-and-slices\.md`/);
  assert.match(text, /`shape-r<N>-panel\.md`/);
});

test('the caller makes the blind copy and runs duplicate-builds on it', () => {
  const text = shapePanel();
  assert.match(text, /\.\.\/plot\/scripts\/board\/plot-plan-checks\.mjs blind/);
  assert.match(text, /plot-plan-meta\.sh "?\$[A-Z_]+"? \| node \.\.\/plot\/scripts\/board\/plot-plan-checks\.mjs duplicate-builds/);
  assert.match(text, /mktemp -d/);
  assert.match(text, /no shared name/);
});

test('the commitment names Position and Shape: V|A|H|I|O, and the seven checks', () => {
  const text = shapePanel();
  assert.match(text, /Position: proceed \| amend \| reject/);
  assert.match(text, /Shape: V\|A\|H\|I\|O/);
  for (const check of ['Feature Overlap', 'Kept behaviour', 'Behaviour-slicing symmetry', 'Scattered Slices', 'Feature Gap', 'Obfuscated Slices', 'Groundwork first', 'Tracer first']) {
    assert.ok(text.includes(check), `the shape panel does not name ${check}`);
  }
  assert.match(text, /the seven checks below, and only those/);
  assert.doesNotMatch(text, /five checks/);
});

test('the slicing checks read the juror letter, cite Slicing by Shape and reject', () => {
  const text = shapePanel();
  const six = text.split('\n').find((l: string) => l.startsWith('6. ')) ?? '';
  const seven = text.split('\n').find((l: string) => l.startsWith('7. ')) ?? '';
  assert.match(six, /Groundwork first/);
  assert.match(six, /`Shape: V`/);
  assert.match(six, /groundwork slice/);
  assert.match(seven, /Tracer first/);
  assert.match(seven, /`Shape: A`/);
  assert.match(seven, /tracer/);
  for (const line of [six, seven]) {
    assert.match(line, /`Position: reject`/);
    assert.match(line, /Slicing by Shape/);
    assert.doesNotMatch(line, /author/);
  }
});

test('the commitment letters equal the letters planShape accepts', async () => {
  const { planShape } = await import(path.join(repoRoot, 'packages', 'domain', 'src', 'rules', 'plan-shape.ts'));
  const accepted = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
    .filter((l) => planShape(`# P\n\n## Status\n\n- **Shape:** ${l}\n`).shape === l)
    .sort();
  const m = shapePanel().match(/Shape: ((?:[A-Z]\|)+[A-Z])/);
  assert.ok(m, 'no Shape: commitment with letters');
  assert.deepEqual(m[1].split('|').sort(), accepted);
});

test('the shape panel runs before Phase 3 and before the four-lens call of Phase 3P', () => {
  const text = skill();
  const at = headingAt(text, 'The shape panel');
  assert.ok(at >= 0);
  assert.ok(at < headingAt(text, 'Phase 3: '), 'the shape panel section sits after Phase 3');
  assert.match(shapePanel(), /before Phase 3/);
  assert.match(shapePanel(), /before the four-lens call/);
  assert.match(section(text, 'Phase 3P'), /\[The shape panel\]\(#the-shape-panel\)/);
  assert.match(section(text, 'Phase 3: '), /\[The shape panel\]\(#the-shape-panel\)/);
  assert.equal((text.match(/^#{2,6} The shape panel/gm) ?? []).length, 1, 'the shape panel section exists more than once');
});

test('the juror brief names the three places the juror must not read', () => {
  const text = shapePanel();
  assert.match(text, /original plan (file|path)/);
  assert.match(text, /idea branch/);
  assert.match(text, /git log/);
  assert.match(text, /`\.plot\/panels\/<subject>\/`/);
  assert.match(text, /a rule, not a gate/);
});

test('the caller writes Cited original: and Cost: in the moderation', () => {
  const text = shapePanel();
  assert.match(text, /`Cited original: yes`/);
  assert.match(text, /`Cited original: no`/);
  assert.match(text, /`Cost: <seconds> s, <tokens> tokens`/);
  assert.match(text, /tokens unread/);
});

test('the shape- call records no round, in the section and in Phase 5b', () => {
  assert.match(shapePanel(), /records no round in `Rounds:`/);
  assert.match(section(skill(), 'Phase 5b'), /`shape-` panel call records no round/);
});

test('a refused shape panel is recorded and the round continues', () => {
  const text = shapePanel();
  assert.match(text, /`refused`/);
  assert.match(text, /exits? `3`/);
  assert.match(text, /`2`/);
  assert.match(text, /round continues/);
});

test('the shape panel names the gates that read the two letters', () => {
  const text = shapePanel();
  assert.doesNotMatch(skill(), /Nothing acts on the two letters/);
  assert.match(text, /`shape-h`/);
  assert.match(text, /`disagree`/);
  assert.match(text, /person/);
  assert.match(text, /author V, juror O on <sha>/);
});

test('the one-rubric sentence names the shape lens as its exception', () => {
  assert.match(section(skill(), 'Running it'), /second rubric for a second lens[\s\S]*shape lens[\s\S]*exception/);
});

test('Model Guidance has a row for the shape panel', () => {
  assert.match(section(skill(), 'Model Guidance'), /^\| The shape panel .*\| Frontier \|/m);
});

test('feature-shapes names the lens as the hook that records the juror letter', () => {
  assert.match(read(shapesMd), /Shape and slices.*\/challenge-the-plan/);
});
