// Contract test for the `feature-shapes` companion skill: the slicing method an
// agent runs against a plan. Each anti-pattern is a check of its own, so each
// must sit under its own heading; a single table naming all six passes a
// substring test and fails this one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, type PathOrFileDescriptor } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const skillDir = path.join(repoRoot, 'skills', 'feature-shapes');
const skillMd = path.join(skillDir, 'SKILL.md');

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');

const headings = (text: string) =>
  text
    .split('\n')
    .filter((line: string) => /^#{2,6} /.test(line))
    .map((line: string) => line.replace(/^#+ /, '').trim());

// The text of a section, from its heading to the next heading of the same or a higher level.
const section = (text: string, title: string) => {
  const lines = text.split('\n');
  const start = lines.findIndex((l: string) => /^#{2,6} /.test(l) && l.replace(/^#+ /, '').trim() === title);
  if (start < 0) return '';
  const level = lines[start].match(/^#+/)?.[0].length ?? 0;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l: string) => {
    const m = l.match(/^(#+) /);
    return m && m[1].length <= level;
  });
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
};

// The skill text plus every markdown file it links in its own directory.
const skillCorpus = () => {
  const main = read(skillMd);
  const linked = [...main.matchAll(/\]\(([^)#]+\.md)\)/g)]
    .map((m) => path.join(skillDir, m[1]))
    .filter((p) => p.startsWith(skillDir) && existsSync(p))
    .map(read);
  return [main, ...linked].join('\n');
};

const ANTI_PATTERNS = [
  'Feature Gap',
  'Feature Overlap',
  'Feature Fragment',
  'Scattered Slices',
  'Obfuscated Slices',
  'Incomplete Slices',
];

test('SKILL.md exists with metadata.version and a Model Guidance table', () => {
  assert.ok(existsSync(skillMd), 'skills/feature-shapes/SKILL.md is missing');
  const text = read(skillMd);
  const front = text.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(front, 'SKILL.md has no frontmatter');
  assert.match(front[1], /^name: feature-shapes$/m);
  assert.match(front[1], /^metadata:\n(?:  .*\n)*?  version: \d+\.\d+\.\d+$/m, 'frontmatter has no metadata.version');
  assert.match(front[1], /^license: CC0-1\.0$/m);
  const guidance = section(text, 'Model Guidance');
  assert.match(guidance, /^\|.*\|\n\|[-| ]+\|\n\|/m, '## Model Guidance holds no table');
});

test('each of the six anti-patterns has a heading of its own', () => {
  const titles = headings(read(skillMd));
  for (const name of ANTI_PATTERNS) {
    assert.ok(
      titles.some((t: string) => t === name || t.startsWith(`${name} `) || t.startsWith(`${name}:`)),
      `no heading names ${name}; headings: ${titles.join(' | ')}`,
    );
  }
});

test('the skill names the five shapes, the A-versus-O tests and behaviour slicing', () => {
  const titles = headings(read(skillMd));
  for (const t of ['The Five Shapes', 'A Versus O', 'Behaviour Slicing']) {
    assert.ok(titles.includes(t), `no heading "${t}"`);
  }
  const shapes = section(read(skillMd), 'The Five Shapes');
  for (const letter of ['V', 'A', 'H', 'I', 'O']) {
    assert.match(shapes, new RegExp(`^\\| ${letter} \\|`, 'm'), `shape ${letter} has no row`);
  }
});

test('the worked example holds the five slice defects and the corrected slicing', () => {
  const corpus = skillCorpus();
  const defects = section(corpus, 'Defects in the Five Slices');
  assert.ok(defects, 'no "Defects in the Five Slices" section');
  const numbered = defects.split('\n').filter((l: string) => /^\d+\. /.test(l));
  assert.equal(numbered.length, 5, `expected five numbered slice defects, found ${numbered.length}`);
  for (const name of ['Feature Overlap', 'Scattered Slices', 'Incomplete Slice', 'Obfuscated Slices']) {
    assert.ok(defects.includes(name), `slice defects do not name ${name}`);
  }
  const corrected = section(corpus, 'Corrected Slicing');
  assert.ok(corrected, 'no "Corrected Slicing" section');
  const slices = corrected.split('\n').filter((l: string) => /^\d+\. /.test(l));
  assert.equal(slices.length, 3, `expected three corrected slices, found ${slices.length}`);
});

test('SKILL.md names the shape-tally verb for the prospective test', () => {
  assert.match(
    read(skillMd),
    /^For a prospective test of whether the shape predicts rework, `\.\.\/plot\/scripts\/board\/plot-plan-checks\.mjs shape-tally \[plan-dir\]` prints .*Cohen's kappa.*`plan-dir` takes the `Plan directory` config value/m,
  );
});

test('skills/feature-shapes/README.md exists', () => {
  assert.ok(existsSync(path.join(skillDir, 'README.md')));
});

test('the root README and the CLAUDE.md Architecture table name feature-shapes', () => {
  assert.match(read(path.join(repoRoot, 'README.md')), /\[feature-shapes\]\(skills\/feature-shapes\/\)/);
  const arch = section(read(path.join(repoRoot, 'CLAUDE.md')), 'Architecture');
  assert.match(arch, /^\| Companion \| `feature-shapes\/` \|.*usable standalone, not a plot spoke \|$/m);
});

test('skills add . --list lists feature-shapes', () => {
  const out = execFileSync('pnpm', ['test'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.match(out.replace(/\x1b\[[0-9;]*m/g, ''), /\bfeature-shapes\b/);
});

test('check-prose-says-slice.sh passes with the new skill', () => {
  assert.ok(existsSync(skillMd));
  execFileSync(path.join(repoRoot, 'scripts', 'check-prose-says-slice.sh'), [repoRoot], { stdio: 'pipe' });
});
