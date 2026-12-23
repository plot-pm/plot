// Contract test for the README's five-step path and the reader docs.
//
// The README's `## Prerequisites` and `## The five-step path` sections name
// commands and scripts a person or an agent follows cold. This test extracts
// every `/plot…` command and every script path from those two sections and
// resolves each: a command to `skills/<name>/SKILL.md`, a script to a tracked
// file. A renamed skill or script fails here. It also holds the Node floor the
// prerequisites state to `plot_node_min` in `plot-tmp.sh`, and the person-only
// markers on the plugin install and the approval.
//
// The second half reads the skill, script and bundle names of the manifest's
// `runtime` group (`scripts/planning-core-removals.txt`, through `groupNames`)
// and refuses each one in every reader doc that `docs/internal/docs-map.md`
// lists with the audience `reader`, link titles included. A name added to the
// manifest later is caught without an edit here.
//
// It reads the repository and writes nothing, so it creates no temp entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { groupNames, parseManifest } from '../../scripts/planning-core.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), 'utf8');
const readme = read('README.md');

const section = (text: string, title: string): string => {
  const start = text.indexOf(`\n## ${title}\n`);
  assert.notEqual(start, -1, `README.md has no section "## ${title}"`);
  const rest = text.slice(start + title.length + 5);
  const end = rest.search(/^## /m);
  return end === -1 ? rest : rest.slice(0, end);
};

/** The code a section holds: each inline code span and each fenced line. */
const codeOf = (text: string): string[] => {
  const fenced = [...text.matchAll(/^```[^\n]*\n([\s\S]*?)^```$/gm)].flatMap((m) => m[1].split('\n'));
  const spans = [...text.replace(/^```[^\n]*\n[\s\S]*?^```$/gm, '').matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
  return [...fenced, ...spans];
};

/** The `/plot` and `/plot-*` commands named in the code of a text. */
const commandsOf = (text: string): string[] =>
  [...new Set(codeOf(text).flatMap((c) => [...c.matchAll(/(?<![\w/-])\/(plot(?:-[a-z]+)*)(?![\w-])/g)].map((m) => m[1])))];

/** The script paths named in a text, in its code or as a link target. */
const scriptsOf = (text: string): string[] => {
  const links = [...text.matchAll(/\]\(<?([^)\s>]+)>?\)/g)].map((m) => m[1]);
  return [...new Set([...codeOf(text), ...links].flatMap((c) => [...c.matchAll(/[\w./-]*[\w-]\.(?:sh|mjs|ts)(?![\w.])/g)].map((m) => m[0])))];
};

const SCRIPT_HOMES = ['', 'skills/plot/scripts/', 'skills/plot/scripts/board/'];

/** The commands and scripts of a text that resolve to nothing in the repository. */
const unresolved = (text: string, root = repoRoot): string[] => [
  ...commandsOf(text).filter((name) => !existsSync(path.join(root, 'skills', name, 'SKILL.md'))).map((n) => `/${n}`),
  ...scriptsOf(text).filter((s) => !SCRIPT_HOMES.some((h) => existsSync(path.join(root, h + s.replace(/^\.\//, ''))))),
];

const prerequisites = section(readme, 'Prerequisites');
const path5 = section(readme, 'The five-step path');
const steps = path5.split(/^### /m).slice(1);

test('the path names five numbered steps, and each names a command', () => {
  assert.deepEqual(steps.map((s) => Number.parseInt(s, 10)), [1, 2, 3, 4, 5]);
  for (const s of steps) assert.ok(commandsOf(s).length > 0, `step "${s.split('\n')[0]}" names no /plot command`);
});

test('the path names the five commands it was measured with', () => {
  const named = commandsOf(path5);
  for (const c of ['plot-init', 'plot-idea', 'plot-approve', 'plot-implement', 'plot-board']) assert.ok(named.includes(c), `the path does not name /${c}`);
});

test('every command and script the prerequisites and the path name resolves', () => {
  assert.ok(scriptsOf(prerequisites).length > 0, 'the prerequisites name no script, so the floor check has no source');
  assert.deepEqual(unresolved(prerequisites + path5), []);
});

test('a renamed command or script is named as unresolved', () => {
  const text = '```\n/plot-init\n/plot-ideate <x>\n```\nThe floor is in [`plot-tmpx.sh`](skills/plot/scripts/plot-tmpx.sh), and `plot-tmp.sh` holds it.\n';
  assert.deepEqual(unresolved(text), ['/plot-ideate', 'plot-tmpx.sh', 'skills/plot/scripts/plot-tmpx.sh']);
});

test('the Node floor the prerequisites state is plot_node_min in plot-tmp.sh', () => {
  const tmp = read('skills/plot/scripts/plot-tmp.sh');
  const min = /^plot_node_min=(\d+\.\d+)\.0$/m.exec(tmp);
  assert.ok(min, 'plot-tmp.sh holds no plot_node_min=<major>.<minor>.0 line');
  assert.match(tmp, /^plot_node_floor\(\)/m);
  assert.ok(prerequisites.includes(`Node ${min[1]} or newer`), `the prerequisites do not say "Node ${min[1]} or newer"`);
  assert.ok(prerequisites.includes('`plot_node_floor`'), 'the prerequisites do not name plot_node_floor');
});

test('the plugin install and the approval are marked for a person', () => {
  const plugin = prerequisites.split('\n').find((l) => l.startsWith('|') && l.includes('/plugin'));
  assert.ok(plugin?.includes('**Person only**'), 'the plugin row carries no **Person only** mark');
  const approve = steps.find((s) => commandsOf(s).includes('plot-approve'));
  assert.ok(approve?.split('\n')[0].includes('**Person only**'), 'the approval step heading carries no **Person only** mark');
});

// ---------------------------------------------------------------------------
// Runtime names in the reader docs
// ---------------------------------------------------------------------------

const manifest = parseManifest(read('scripts/planning-core-removals.txt'));
const runtime = manifest.groups.find((g) => g.name === 'runtime');

/** The reader docs: the files of the docs map's rows whose audience is `reader`. */
const readerDocs = (): string[] =>
  read('docs/internal/docs-map.md')
    .split('\n')
    .filter((l) => /^\|\s*\[/.test(l))
    .map((l) => l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
    .filter((cells) => cells[1] === 'reader')
    .map((cells) => /\[([^\]]+)\]/.exec(cells[0])![1])
    .filter((p) => p.endsWith('.md'));

test('the reader docs are the README, the intro and at least three more', () => {
  const docs = readerDocs();
  assert.ok(docs.includes('README.md') && docs.includes('skills/plot/intro-to-using-plot.md'), `reader docs: ${docs.join(', ')}`);
  assert.ok(docs.length >= 5, `the docs map lists ${docs.length} reader docs`);
});

test('the manifest names the runtime group and its skills', () => {
  assert.ok(runtime, 'scripts/planning-core-removals.txt has no runtime group');
  const sources = groupNames(runtime).map((r) => r.source);
  assert.ok(sources.some((s) => s.includes('plot-dispatch')), 'the runtime group names no plot-dispatch skill');
  assert.ok(sources.some((s) => s.includes('plot-worker-loop')), 'the runtime group names no plot-worker-loop script');
});

test('no reader doc names a skill, script or bundle of the runtime group', () => {
  const names = groupNames(runtime!);
  const hits: string[] = [];
  for (const doc of readerDocs()) {
    read(doc).split('\n').forEach((line, i) => {
      for (const re of names) for (const m of line.matchAll(re)) hits.push(`${doc}:${i + 1} ${m[0]}`);
    });
  }
  assert.deepEqual(hits, []);
});
