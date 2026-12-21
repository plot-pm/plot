// Contract test for the `description` line of each skills/*/SKILL.md.
//
// The description is the source and docs/reference/commands.md copies it: the
// "What it does" cell of each row equals the part of its skill's description
// before a `Use when` clause. A companion keeps its trigger phrases in that
// clause, and the row never carries them.
//
// It fails on a description it cannot read as one plain YAML scalar line, on a
// description longer than MAX_DESCRIPTION, on a `/<word>` or `plot-<word>` that
// names no skill directory, on a skill with no row or a row with no skill, on a
// row that differs from its description, and on plugin metadata whose three
// descriptions differ. The set of shipped commands comes from the tree.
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

const COMMANDS = 'docs/reference/commands.md';
// Measured 2026-12-21: the longest description kept is challenge-the-plan's, at
// 407 characters, its 190-character row and its trigger clause. Before the
// rewrite the same description ran 475 characters.
const MAX_DESCRIPTION = 407;
const TRIGGER = ' Use when ';
const PLUGIN_FILES = ['.claude-plugin/plugin.json', 'package.json'] as const;
const MARKETPLACE = '.claude-plugin/marketplace.json';

const isDir = (abs: string) => existsSync(abs) && statSync(abs).isDirectory();

/** The skill directories under `root`: each directory under skills/ that holds a SKILL.md. */
const skillSet = (root: string): string[] =>
  isDir(path.join(root, 'skills'))
    ? readdirSync(path.join(root, 'skills'))
        .filter((name) => existsSync(path.join(root, 'skills', name, 'SKILL.md')))
        .sort()
    : [];

type Description = { text: string; error?: string } | { text?: undefined; error: string };

/**
 * The `description` of a SKILL.md, read as a single-line `key: value` scalar, the way
 * role-agent-definitions.test.ts reads front matter. A quoted, folded or multi-line value,
 * and a plain value that YAML would cut at `: ` or ` #`, is an error; the text of a quoted
 * or folded value is still returned, so its content is checked too.
 */
const descriptionOf = (markdown: string): Description => {
  const front = /^---\n([\s\S]*?)\n---/.exec(markdown);
  if (!front) return { error: 'no front matter' };
  const lines = front[1].split('\n');
  const at = lines.findIndex((l) => l.startsWith('description:'));
  if (at < 0) return { error: 'no description' };
  const value = lines[at].slice('description:'.length).trim();
  const next = lines.slice(at + 1);
  const end = next.findIndex((l) => !/^\s/.test(l));
  const more = (end < 0 ? next : next.slice(0, end)).map((l) => l.trim());
  if (/^[>|]/.test(value)) return { text: more.join(' '), error: `a folded description (${value[0]})` };
  if (/^["']/.test(value)) return { text: value.slice(1, -1).replace(/\\"/g, '"'), error: `a quoted description (${value[0]})` };
  if (value === '') return { error: 'an empty description' };
  if (more.length > 0) return { text: [value, ...more].join(' '), error: 'a description that continues on the next line' };
  if (value.includes(': ') || value.includes(' #')) return { text: value, error: 'a plain description that holds ": " or " #"' };
  return { text: value };
};

const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());

/** Each command row of the commands page as `[skill, what it does]`; `absent` where the page is missing. */
const commandRows = (root: string): [string, string][] | 'absent' => {
  const abs = path.join(root, COMMANDS);
  if (!existsSync(abs)) return 'absent';
  const lines = readFileSync(abs, 'utf8').split('\n');
  const rows: [string, string][] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const header = cellsOf(lines[i]);
    if (header[0] !== 'Command' || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) continue;
    const at = header.indexOf('What it does');
    for (let j = i + 2; j < lines.length && lines[j].trimStart().startsWith('|'); j++) {
      const cells = cellsOf(lines[j]);
      const skill = /^`\/([a-z][a-z0-9-]*)/.exec(cells[0] ?? '')?.[1] ?? `(no command in: ${cells[0] ?? ''})`;
      rows.push([skill, cells[at] ?? '']);
    }
  }
  return rows;
};

/** The names a description gives for a command or a skill: each `/<word>` and each `plot-<word>`. */
const namesIn = (text: string): string[] => [
  ...[...text.matchAll(/(?<![\w./-])\/([a-z][a-z0-9-]*)/g)].map((m) => m[1]),
  ...[...text.matchAll(/(?<![\w/-])(plot-[a-z0-9-]+)/g)].map((m) => m[1]),
];

/** Every way the descriptions under `root` break the contract; empty where they hold it. */
const descriptionViolations = (root: string): string[] => {
  const skills = skillSet(root);
  const rows = commandRows(root);
  const out: string[] = [];
  if (skills.length === 0) out.push('the walk found no skill, so it proves nothing');
  if (rows === 'absent') out.push(`absent: ${COMMANDS}`);
  for (const skill of skills) {
    const read = descriptionOf(readFileSync(path.join(root, 'skills', skill, 'SKILL.md'), 'utf8'));
    if (read.error) out.push(`${skill}: ${read.error}`);
    const { text } = read;
    if (text === undefined) continue;
    if (text.length > MAX_DESCRIPTION) out.push(`${skill}: ${text.length} characters, over ${MAX_DESCRIPTION}`);
    for (const name of namesIn(text)) if (!skills.includes(name)) out.push(`${skill}: names ${name}, which is no skill directory`);
    if (rows === 'absent') continue;
    const row = rows.find(([s]) => s === skill);
    const own = text.includes(TRIGGER) ? text.slice(0, text.indexOf(TRIGGER)) : text;
    if (!row) out.push(`${skill}: no row in ${COMMANDS}`);
    else if (row[1] !== own) out.push(`${skill}: the row in ${COMMANDS} differs from the description\n  row:         ${row[1]}\n  description: ${own}`);
  }
  if (rows !== 'absent') for (const [s] of rows) if (!skills.includes(s)) out.push(`a row in ${COMMANDS} names no skill directory: ${s}`);
  return out;
};

/** The descriptions of the plugin metadata, by file; the marketplace header is not one of them. */
const pluginDescriptions = (root: string): Record<string, unknown> => {
  const json = (rel: string) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
  const market = json(MARKETPLACE);
  return {
    ...Object.fromEntries(PLUGIN_FILES.map((rel) => [rel, json(rel).description])),
    [`${MARKETPLACE} plugins[plot]`]: market.plugins.find((p: { name: string }) => p.name === 'plot')?.description,
  };
};

describe('the skill descriptions', () => {
  test('the walk finds the 17 skills measured on 2026-12-21', () => {
    assert.ok(skillSet(repoRoot).length >= 17, `skills: ${skillSet(repoRoot).join(', ')}`);
  });

  test(`each description is one plain line within the bound, names only shipped commands and equals its row in ${COMMANDS}`, () => {
    assert.deepEqual(descriptionViolations(repoRoot), []);
  });

  test('the plugin, package and marketplace entry carry one description', () => {
    const found = pluginDescriptions(repoRoot);
    const texts = new Set(Object.values(found));
    assert.equal(texts.size, 1, JSON.stringify(found, null, 2));
    assert.equal(typeof [...texts][0], 'string');
  });

  describe('fixtures', () => {
    const roots: string[] = [];
    after(() => {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    const tree = (files: Record<string, string>) => {
      const root = mkdtempSync(path.join(tmpdir(), 'plot-skill-descriptions-'));
      roots.push(root);
      for (const [rel, text] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        writeFileSync(path.join(root, rel), text);
      }
      return root;
    };
    const skill = (name: string, description: string) => [`skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`] as const;
    const commands = (...rows: [string, string][]) =>
      ['# Commands', '', '| Command | What it does | Arguments and flags |', '|---|---|---|', ...rows.map(([s, d]) => `| \`/${s}\` | ${d} | None. |`), ''].join('\n');
    const plugin = (a: string, b: string, c: string) => ({
      '.claude-plugin/plugin.json': JSON.stringify({ name: 'plot', description: a }),
      'package.json': JSON.stringify({ name: 'plot', description: b }),
      [MARKETPLACE]: JSON.stringify({ description: 'A header.', plugins: [{ name: 'plot', description: c }] }),
    });

    test('a tree that holds the contract passes, and a trigger clause stays out of the row', () => {
      const root = tree(Object.fromEntries([
        skill('a', 'Does a thing. Then it stops.'),
        skill('b', 'Questions a plan. Use when the user says "quiz me".'),
        [COMMANDS, commands(['a', 'Does a thing. Then it stops.'], ['b', 'Questions a plan.'])],
      ]));
      assert.deepEqual(descriptionViolations(root), []);
    });

    test('a description that names /plot-wave fails', () => {
      const root = tree(Object.fromEntries([skill('a', 'Starts /plot-wave.'), [COMMANDS, commands(['a', 'Starts /plot-wave.'])]]));
      assert.deepEqual(descriptionViolations(root), ['a: names plot-wave, which is no skill directory']);
    });

    test('a description over the bound fails', () => {
      const long = `${'Does a thing. '.repeat(40)}Done.`;
      const root = tree(Object.fromEntries([skill('a', long), [COMMANDS, commands(['a', long])]]));
      assert.deepEqual(descriptionViolations(root), [`a: ${long.length} characters, over ${MAX_DESCRIPTION}`]);
    });

    test('a row that differs from its description by one word fails', () => {
      const root = tree(Object.fromEntries([skill('a', 'Moves a plan back to Approved.'), [COMMANDS, commands(['a', 'Moves the plan back to Approved.'])]]));
      assert.deepEqual(descriptionViolations(root), [`a: the row in ${COMMANDS} differs from the description\n  row:         Moves the plan back to Approved.\n  description: Moves a plan back to Approved.`]);
    });

    test('a description the reader cannot parse fails, and so does a skill with no row', () => {
      const root = tree({
        'skills/a/SKILL.md': '---\nname: a\ndescription: >-\n  Folded.\n---\n',
        'skills/b/SKILL.md': '---\nname: b\ndescription: "Quoted."\n---\n',
        'skills/c/SKILL.md': '---\nname: c\ndescription: Breaks here: at a colon.\n---\n',
        'skills/d/SKILL.md': '---\nname: d\n---\n',
        ...Object.fromEntries([skill('e', 'Has no row.')]),
        [COMMANDS]: commands(['a', 'Folded.'], ['b', 'Quoted.'], ['c', 'Breaks here: at a colon.'], ['d', 'None.']),
      });
      assert.deepEqual(descriptionViolations(root), [
        'a: a folded description (>)',
        'b: a quoted description (")',
        'c: a plain description that holds ": " or " #"',
        'd: no description',
        `e: no row in ${COMMANDS}`,
      ]);
    });

    test('plugin descriptions that differ are all named, and the marketplace header is not compared', () => {
      assert.equal(new Set(Object.values(pluginDescriptions(tree(plugin('X', 'X', 'X'))))).size, 1);
      assert.deepEqual(pluginDescriptions(tree(plugin('X', 'Y', 'X'))), {
        '.claude-plugin/plugin.json': 'X',
        'package.json': 'Y',
        [`${MARKETPLACE} plugins[plot]`]: 'X',
      });
    });
  });
});
