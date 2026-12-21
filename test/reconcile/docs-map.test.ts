// Contract test for the docs map, docs/internal/docs-map.md.
//
// The test owns which files are reader-facing (READER_SET below) and computes
// that set from the tree. The map is the one list of those files: the test reads
// the first column of the map's table and compares it with the computed set, so
// the test carries no second copy of the file list. It fails on a reader-facing
// file the map does not name, on a map row whose path is absent, on raw HTML or
// front matter in a reader-facing file, and on an absolute link in one.
//
// It also holds the one home of the path: docs/guide.md. The three files that
// held the path before it (POINTERS) keep their title and a link to the guide and
// nothing else, and the lifecycle and install headings (GUIDE_HOME) exist in the
// guide and in no other reader-facing file. The three pages that held how Plot
// fits beside CI, review and a release (FITS_POINTERS) are pointers to
// docs/how-plot-fits.md in the same shape.
//
// The fixture tests build trees in mkdtempSync directories and remove each by
// the exact name mkdtempSync returned.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');

const MAP = 'docs/internal/docs-map.md';
const AUDIENCES = ['reader', 'operator', 'contributor'];

// The reader-facing set. Each entry is a directory and the markdown files
// directly in it that count; a directory entry is one map row for the whole
// directory. Records (docs/internal/, docs/plans/, docs/sprints/, docs/stories/,
// .plot/) are not walked, and neither is any skills/*/README.md except the hub's.
type SetRule = { dir: string; only?: string[]; except?: Record<string, string> } | { directory: string; reason: string };
const READER_SET: SetRule[] = [
  { dir: '', only: ['README.md'] },
  { dir: 'docs' },
  { dir: 'docs/domain' },
  { dir: 'docs/domain/model', only: ['README.md'] },
  { dir: 'docs/reference' },
  {
    dir: 'skills/plot',
    except: {
      'SKILL.md': 'an agent file whose front matter the skill loader reads; intro-to-using-plot.md is the human tutorial it loads',
      'changelog.md': 'a dated record of the skill',
    },
  },
  { dir: 'skills/plot/docs' },
  { directory: 'docs/releases/', reason: '/plot-release writes one checklist per release, so the map names the directory once' },
];

// Raw HTML the test allows, by file and exact tag. Each tag allows one use; a
// second use fails, and so does an entry whose tag the file no longer holds.
type HtmlException = { file: string; tags: string[]; since: string; reason: string; removedBy: string };
const HTML_EXCEPTIONS: HtmlException[] = [];

// Code is not prose: fenced blocks and inline code spans are removed first, as
// in docs-links.test.ts, with two CommonMark cases that rule does not read: a
// fence indented under a list item, and a code span that wraps onto the next
// line of its paragraph.
const prose = (text: string) =>
  text.replace(/^([ \t]*)(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\2[^\n]*$/gm, '').replace(/`(?:[^`\n]|\n(?![ \t]*\n))*`/g, '');

const targetsOf = (text: string) => {
  const body = prose(text);
  const inline = [...body.matchAll(/\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g)].map((m) => m[1]);
  const reference = [...body.matchAll(/^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm)].map((m) => m[1]);
  return [...inline, ...reference];
};

const htmlOf = (text: string) => [...prose(text).matchAll(/<!--|<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/g)].map((m) => m[0]);

const hasFrontMatter = (text: string) => /^﻿?---\r?\n/.test(text);

const isAbsolute = (target: string) =>
  target.startsWith('/') || /^https?:\/\/(?:www\.)?github\.com\/plot-pm\/plot\/(?:blob|tree|raw)\//i.test(target) || /^https?:\/\/raw\.githubusercontent\.com\/plot-pm\/plot\//i.test(target);

const isDir = (abs: string) => existsSync(abs) && statSync(abs).isDirectory();

/** The reader-facing files and directory entries under `root`, as repo-relative paths. */
const readerFacing = (root: string): string[] =>
  READER_SET.flatMap((rule) => {
    if ('directory' in rule) return isDir(path.join(root, rule.directory)) ? [rule.directory] : [];
    const abs = path.join(root, rule.dir);
    if (!isDir(abs)) return [];
    return readdirSync(abs)
      .filter((name) => name.endsWith('.md') && !isDir(path.join(abs, name)))
      .filter((name) => (rule.only ? rule.only.includes(name) : true))
      .filter((name) => !(rule.except && name in rule.except))
      .map((name) => (rule.dir ? `${rule.dir}/${name}` : name));
  }).sort();

type Row = { path: string; audience: string; topic: string; line: string };

/** The rows of the first table in the map, or `absent` where the map file does not exist. */
const mapRows = (root: string): Row[] | 'absent' => {
  const abs = path.join(root, MAP);
  if (!existsSync(abs)) return 'absent';
  const lines = readFileSync(abs, 'utf8').split('\n');
  const start = lines.findIndex((l) => l.trimStart().startsWith('|'));
  if (start < 0) return [];
  const table: string[] = [];
  for (const l of lines.slice(start + 2)) {
    if (!l.trimStart().startsWith('|')) break;
    table.push(l);
  }
  return table.map((line) => {
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    const link = /\]\(([^)\s]+)\)/.exec(cells[0] ?? '');
    const target = link ? link[1] : '';
    const resolved = target ? path.posix.normalize(path.posix.join(path.posix.dirname(MAP), target)) : '';
    const isDirRow = target.endsWith('/');
    return { path: isDirRow ? `${resolved.replace(/\/$/, '')}/` : resolved, audience: cells[1] ?? '', topic: cells[2] ?? '', line };
  });
};

/** Every violation of the docs-map contract under `root`, one line each; empty where the tree holds it. */
const violations = (root: string, exceptions: HtmlException[] = []): string[] => {
  const out: string[] = [];
  const set = readerFacing(root);
  if (set.length === 0) out.push('the walk found no reader-facing file, so it proves nothing');

  const rows = mapRows(root);
  if (rows === 'absent') out.push(`absent: ${MAP}`);
  else {
    if (rows.length === 0) out.push(`${MAP} holds no table row`);
    const named = new Set(rows.map((r) => r.path));
    for (const file of set) if (!named.has(file)) out.push(`missing from the map: ${file}`);
    for (const row of rows) {
      if (!row.path) out.push(`a map row has no relative link in its first column: ${row.line}`);
      else if (!existsSync(path.join(root, row.path))) out.push(`the map names a path that does not exist: ${row.path}`);
      else if (!set.includes(row.path)) out.push(`the map names a file outside the reader-facing set: ${row.path}`);
      if (!AUDIENCES.includes(row.audience)) out.push(`the map gives ${row.path || row.line} the audience "${row.audience}", not one of ${AUDIENCES.join(', ')}`);
      if (!row.topic) out.push(`the map gives ${row.path || row.line} no topic`);
    }
  }

  for (const file of set.filter((f) => !f.endsWith('/'))) {
    const text = readFileSync(path.join(root, file), 'utf8');
    if (hasFrontMatter(text)) out.push(`front matter in ${file}`);
    const allowed = [...(exceptions.find((e) => e.file === file)?.tags ?? [])];
    for (const tag of htmlOf(text)) {
      const at = allowed.indexOf(tag);
      if (at >= 0) allowed.splice(at, 1);
      else out.push(`raw HTML in ${file}: ${tag}`);
    }
    for (const tag of allowed) out.push(`stale HTML exception for ${file}: ${tag} is gone, so delete the entry`);
    for (const target of targetsOf(text).filter(isAbsolute)) out.push(`absolute link in ${file}: ${target}`);
  }
  for (const e of exceptions) if (!set.includes(e.file)) out.push(`HTML exception for a file outside the reader-facing set: ${e.file}`);
  return out;
};

// The one home of the lifecycle and of the install, and the files that point to it.
const GUIDE = 'docs/guide.md';
const POINTERS = ['docs/adoption-guide.md', 'skills/plot/intro-to-using-plot.md', 'skills/plot/docs/quickstart.md'];
// The one home of how Plot fits beside CI, review and a release, and the files that point to it.
const FITS = 'docs/how-plot-fits.md';
const FITS_POINTERS = ['docs/automation-spectrum.md', 'docs/plot-in-the-pipeline.md', 'docs/review-status-rollout.md'];
// A pointer holds its title and one line of text, and that line is short.
const POINTER_MAX_LINES = 2;
const POINTER_MAX_CHARS = 200;
// The headings that make the guide the one home, by topic.
const GUIDE_HOME: Record<string, string[]> = {
  lifecycle: ['Plans and their states', 'The five steps', 'Working several branches at once', 'Finish the plan'],
  install: ['Prepare the machine', 'Install from a clone'],
};

const headingRe = /^#{1,6}[ \t]+(.+?)[ \t#]*$/;

/** The heading texts of a markdown text outside code, with a leading step number and code marks removed. */
const headingsOf = (text: string) =>
  text
    .replace(/^([ \t]*)(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\2[^\n]*$/gm, '')
    .split('\n')
    .map((line) => headingRe.exec(line)?.[1])
    .filter((h): h is string => h !== undefined)
    .map((h) => h.replace(/^\d+\.\s+/, '').replace(/`/g, '').trim().toLowerCase());

/** The GitHub anchor of a heading text: lower case, punctuation removed, spaces as hyphens. */
const anchorOf = (heading: string) => heading.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');

/** Every way the pointer files under `root` hold more than a title and a link to their home (the guide by default); empty where each is a pointer. */
const pointerViolations = (root: string, pointers = POINTERS, guide = GUIDE): string[] =>
  pointers.flatMap((file) => {
    const abs = path.join(root, file);
    if (!existsSync(abs)) return [`absent pointer: ${file}`];
    const lines = readFileSync(abs, 'utf8').split('\n').filter((l) => l.trim() !== '');
    const out: string[] = [];
    if (!/^# \S/.test(lines[0] ?? '')) out.push(`${file} does not open with its title`);
    if (lines.length > POINTER_MAX_LINES) out.push(`${file} holds ${lines.length} lines, more than a pointer's ${POINTER_MAX_LINES}`);
    for (const l of lines.slice(1)) {
      if (headingRe.test(l)) out.push(`${file} keeps a section: ${l}`);
      else if (l.length > POINTER_MAX_CHARS) out.push(`${file} holds a line of ${l.length} characters, more than a pointer's ${POINTER_MAX_CHARS}`);
    }
    const targets = targetsOf(lines.join('\n'));
    if (targets.length === 0) out.push(`${file} links nothing`);
    for (const target of targets) {
      const [rel, anchor] = target.split('#');
      const t = path.posix.normalize(path.posix.join(path.posix.dirname(file), rel));
      if (t !== guide) out.push(`${file} links ${t}, not ${guide}`);
      else if (!existsSync(path.join(root, t))) out.push(`${file} links ${t}, which does not exist`);
      else if (anchor !== undefined && !headingsOf(readFileSync(path.join(root, t), 'utf8')).map(anchorOf).includes(anchor)) {
        out.push(`${file} links ${t}#${anchor}, and ${t} has no such heading`);
      }
    }
    return out;
  });

/** Every GUIDE_HOME heading the guide lacks or another reader-facing file holds; empty where the guide is the one home. */
const homeViolations = (root: string, home = GUIDE_HOME, guide = GUIDE): string[] => {
  const abs = path.join(root, guide);
  if (!existsSync(abs)) return [`absent: ${guide}`];
  const own = headingsOf(readFileSync(abs, 'utf8'));
  const others = readerFacing(root)
    .filter((f) => f !== guide && !f.endsWith('/'))
    .map((f) => ({ file: f, headings: headingsOf(readFileSync(path.join(root, f), 'utf8')) }));
  const out: string[] = [];
  for (const [topic, headings] of Object.entries(home)) {
    for (const h of headings) {
      if (!own.includes(h.toLowerCase())) out.push(`${guide} lacks the ${topic} heading "${h}"`);
      for (const o of others) if (o.headings.includes(h.toLowerCase())) out.push(`${o.file} holds the ${topic} heading "${h}"`);
    }
  }
  return out;
};

describe('the docs map', () => {
  test('the reader-facing set holds at least the 19 files measured on 2026-12-20', () => {
    const files = readerFacing(repoRoot).filter((f) => !f.endsWith('/'));
    assert.ok(files.length >= 19, `the walk found ${files.length} reader-facing files: ${files.join(', ')}`);
  });

  test('the map names every reader-facing file, and the files hold plain CommonMark with relative links', () => {
    assert.deepEqual(violations(repoRoot, HTML_EXCEPTIONS), []);
  });

  test(`${GUIDE} is the one home of the lifecycle and of the install`, () => {
    assert.deepEqual(homeViolations(repoRoot), []);
  });

  test('each file that held the path before the guide is a pointer to it', () => {
    assert.deepEqual(pointerViolations(repoRoot), []);
  });

  test(`each file that held how Plot fits before ${FITS} is a pointer to it`, () => {
    assert.deepEqual(pointerViolations(repoRoot, FITS_POINTERS, FITS), []);
  });

  test('the map names the guide as the one home and each pointer as a pointer', () => {
    const rows = mapRows(repoRoot);
    assert.ok(rows !== 'absent');
    const guide = rows.find((r) => r.path === GUIDE);
    assert.ok(guide, `the map has no row for ${GUIDE}`);
    assert.match(guide.topic, /one home of the lifecycle and of the install/);
    for (const p of [...POINTERS, ...FITS_POINTERS]) assert.match(rows.find((r) => r.path === p)?.topic ?? '', /^A pointer to/, `the map does not mark ${p} as a pointer`);
  });

  test('each HTML exception is dated and names the slice that removes it', () => {
    for (const e of HTML_EXCEPTIONS) {
      assert.match(e.since, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(e.reason && e.removedBy && e.tags.length > 0, `incomplete exception for ${e.file}`);
    }
  });

  describe('fixtures', () => {
    const roots: string[] = [];
    after(() => {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    const tree = (files: Record<string, string>) => {
      const root = mkdtempSync(path.join(tmpdir(), 'plot-docs-map-'));
      roots.push(root);
      for (const [rel, text] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        writeFileSync(path.join(root, rel), text);
      }
      return root;
    };

    const map = (...paths: string[]) =>
      ['# Map', '', '| Path | Audience | Topic |', '|---|---|---|', ...paths.map((p) => `| [${p}](../../${p}) | reader | a topic |`), ''].join('\n');

    test('a tree that holds the contract passes', () => {
      const root = tree({ 'README.md': '# R\n\nSee [a](docs/a.md).\n', 'docs/a.md': '# A\n', [MAP]: map('README.md', 'docs/a.md') });
      assert.deepEqual(violations(root), []);
    });

    test('a reader-facing file the map omits is named', () => {
      const root = tree({ 'README.md': '# R\n', 'docs/omitted.md': '# O\n', [MAP]: map('README.md') });
      assert.deepEqual(violations(root), ['missing from the map: docs/omitted.md']);
    });

    test('an absent map reads absent', () => {
      const root = tree({ 'README.md': '# R\n' });
      assert.deepEqual(violations(root), [`absent: ${MAP}`]);
    });

    test('a map row whose file is gone is named', () => {
      const root = tree({ 'README.md': '# R\n', [MAP]: map('README.md', 'docs/renamed.md') });
      assert.deepEqual(violations(root), ['the map names a path that does not exist: docs/renamed.md']);
    });

    test('a <div> outside code is named', () => {
      const root = tree({ 'README.md': '# R\n', 'docs/a.md': '# A\n\n<div>x</div>\n', [MAP]: map('README.md', 'docs/a.md') });
      assert.deepEqual(violations(root), ['raw HTML in docs/a.md: <div>', 'raw HTML in docs/a.md: </div>']);
    });

    test('front matter is named', () => {
      const root = tree({ 'README.md': '# R\n', 'docs/a.md': '---\ntitle: A\n---\n# A\n', [MAP]: map('README.md', 'docs/a.md') });
      assert.deepEqual(violations(root), ['front matter in docs/a.md']);
    });

    test('a root-absolute link and a link into this repository on GitHub are named; another site is not', () => {
      const text = '# A\n\n[x](/docs/x.md), [y](https://github.com/plot-pm/plot/blob/main/docs/y.md), [z](https://example.com/z.md)\n';
      const root = tree({ 'README.md': '# R\n', 'docs/a.md': text, [MAP]: map('README.md', 'docs/a.md') });
      assert.deepEqual(violations(root), [
        'absolute link in docs/a.md: /docs/x.md',
        'absolute link in docs/a.md: https://github.com/plot-pm/plot/blob/main/docs/y.md',
      ]);
    });

    test('a placeholder in a code span passes and the same placeholder bare fails', () => {
      const root = tree({
        'README.md': '# R\n',
        'docs/span.md': '# S\n\nPush `<branch>` first.\n',
        'docs/bare.md': '# B\n\nPush <branch> first.\n',
        [MAP]: map('README.md', 'docs/span.md', 'docs/bare.md'),
      });
      assert.deepEqual(violations(root), ['raw HTML in docs/bare.md: <branch>']);
    });

    test('a placeholder in a fence indented under a list item or in a wrapped code span passes', () => {
      const root = tree({
        'README.md': '# R\n',
        'docs/a.md': '# A\n\n1. Set it:\n\n   ```\n   - **Review app:** <app id>\n   ```\n\n   Read it with `gh api\n   repos/<owner>/<repo>`.\n',
        [MAP]: map('README.md', 'docs/a.md'),
      });
      assert.deepEqual(violations(root), []);
    });

    test('an HTML exception allows each listed tag once and fails on a second use and on a stale entry', () => {
      const exception: HtmlException = { file: 'README.md', tags: ['<br>'], since: '2026-12-20', reason: 'r', removedBy: 's' };
      const once = tree({ 'README.md': '# R\n\na<br>b\n', [MAP]: map('README.md') });
      assert.deepEqual(violations(once, [exception]), []);
      const twice = tree({ 'README.md': '# R\n\na<br>b<br>c\n', [MAP]: map('README.md') });
      assert.deepEqual(violations(twice, [exception]), ['raw HTML in README.md: <br>']);
      const gone = tree({ 'README.md': '# R\n', [MAP]: map('README.md') });
      assert.deepEqual(violations(gone, [exception]), ['stale HTML exception for README.md: <br> is gone, so delete the entry']);
    });

    const pointer = (title: string, target: string) => `# ${title}\n\n[The guide](${target}) holds this.\n`;

    test('a pointer that holds its title and a link to the guide passes', () => {
      const root = tree({ 'docs/guide.md': '# G\n\n## A heading\n', 'docs/old.md': pointer('Old', 'guide.md#a-heading') });
      assert.deepEqual(pointerViolations(root, ['docs/old.md']), []);
    });

    test('a pointer that keeps a section is named', () => {
      const root = tree({ 'docs/guide.md': '# G\n', 'docs/old.md': `${pointer('Old', 'guide.md')}\n## Kept\n\nText.\n` });
      assert.deepEqual(pointerViolations(root, ['docs/old.md']), ['docs/old.md holds 4 lines, more than a pointer\'s 2', 'docs/old.md keeps a section: ## Kept']);
    });

    test('a pointer that keeps a paragraph with no heading is named, and so is one long line', () => {
      const root = tree({
        'docs/guide.md': '# G\n',
        'docs/para.md': `${pointer('Old', 'guide.md')}\nA kept paragraph.\n`,
        'docs/long.md': `# Old\n\n[The guide](guide.md) holds this. ${'Kept text. '.repeat(30)}\n`,
      });
      assert.deepEqual(pointerViolations(root, ['docs/para.md', 'docs/long.md']), [
        'docs/para.md holds 3 lines, more than a pointer\'s 2',
        `docs/long.md holds a line of 364 characters, more than a pointer's 200`,
      ]);
    });

    test('a pointer whose anchor names no heading of the guide is named', () => {
      const root = tree({ 'docs/guide.md': '# G\n\n## Working several branches at once\n', 'docs/old.md': pointer('Old', 'guide.md#gone') });
      assert.deepEqual(pointerViolations(root, ['docs/old.md']), ['docs/old.md links docs/guide.md#gone, and docs/guide.md has no such heading']);
    });

    test('a pointer to a guide that does not exist is named, and so is an absent pointer', () => {
      const root = tree({ 'docs/old.md': pointer('Old', 'guide.md') });
      assert.deepEqual(pointerViolations(root, ['docs/old.md', 'docs/gone.md']), ['docs/old.md links docs/guide.md, which does not exist', 'absent pointer: docs/gone.md']);
    });

    test('a pointer checks its own home: a link to that home passes, and a link to the guide is named', () => {
      const root = tree({ 'docs/guide.md': '# G\n', 'docs/home.md': '# H\n\n## The stations\n', 'docs/a.md': pointer('A', 'home.md#the-stations'), 'docs/b.md': pointer('B', 'guide.md') });
      assert.deepEqual(pointerViolations(root, ['docs/a.md', 'docs/b.md'], 'docs/home.md'), ['docs/b.md links docs/guide.md, not docs/home.md']);
    });

    test('a pointer that links elsewhere or links nothing is named', () => {
      const root = tree({ 'docs/guide.md': '# G\n', 'docs/a.md': pointer('A', 'other.md'), 'docs/b.md': '# B\n\nSee the guide.\n' });
      assert.deepEqual(pointerViolations(root, ['docs/a.md', 'docs/b.md']), ['docs/a.md links docs/other.md, not docs/guide.md', 'docs/b.md links nothing']);
    });

    test('a home heading in another reader-facing file is named, and so is one the guide lacks', () => {
      const home = { install: ['Prepare the machine'], lifecycle: ['The five steps'] };
      const root = tree({ 'README.md': '# R\n\n### Prepare the machine\n', 'docs/guide.md': '# G\n\n## Prepare the machine\n\n```\n## The five steps\n```\n' });
      assert.deepEqual(homeViolations(root, home), ['README.md holds the install heading "Prepare the machine"', 'docs/guide.md lacks the lifecycle heading "The five steps"']);
    });

    test('a walk that finds nothing fails', () => {
      const root = tree({ 'other/a.md': '# A\n' });
      assert.deepEqual(violations(root), ['the walk found no reader-facing file, so it proves nothing', `absent: ${MAP}`]);
    });
  });
});
