// Contract test for the two reference pages, docs/reference/commands.md and
// docs/reference/configuration.md.
//
// Both sets come from the tree, never from a list in this file. The command set
// is every directory under skills/ that holds a SKILL.md. The key set is every
// literal `## Plot Config` key that public code asks for: a `plot-config.sh get`
// call or a `cfg` wrapper in a script under skills/ or scripts/, and a call of a
// config reader, a `'get', '<key>'` argument list or a `*_KEY` constant in
// packages/*/src. A test file and the generated bundles under
// skills/plot/scripts/board/ are not read.
//
// It fails on a skill with no row in commands.md, a row whose skill is gone, a
// key with no row in configuration.md, a plain row for a key that no public code
// reads, an extension row for a key that public code reads, and an extension row
// for a key the plot-config.sh header does not document. A missing page fails.
// The description text of a command row is not checked here.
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
const CONFIGURATION = 'docs/reference/configuration.md';
const CONFIG_SCRIPT = 'skills/plot/scripts/plot-config.sh';
const READ_BY_PLOT = 'Plot';
const READ_BY_EXTENSION = 'an installed extension';

const isDir = (abs: string) => existsSync(abs) && statSync(abs).isDirectory();

/** Every file under `rel` in `root`, repo-relative, without node_modules, dist and the generated bundles. */
const walk = (root: string, rel: string): string[] => {
  const abs = path.join(root, rel);
  if (!isDir(abs)) return [];
  return readdirSync(abs).flatMap((name) => {
    const child = `${rel}/${name}`;
    if (name === 'node_modules' || name === 'dist' || child === 'skills/plot/scripts/board') return [];
    return isDir(path.join(root, child)) ? walk(root, child) : [child];
  });
};

/** The skill directories under `root`: each directory under skills/ that holds a SKILL.md. */
const skillSet = (root: string): string[] =>
  isDir(path.join(root, 'skills'))
    ? readdirSync(path.join(root, 'skills'))
        .filter((name) => existsSync(path.join(root, 'skills', name, 'SKILL.md')))
        .sort()
    : [];

const KEY = String.raw`([A-Z][A-Za-z0-9-]*(?: [A-Za-z0-9-]+)*)`;
const WORD = String.raw`([A-Z][A-Za-z0-9-]*)`;
// A script under skills/ or scripts/ asks plot-config.sh directly or through a `cfg` wrapper.
const SCRIPT_CALLS = [
  new RegExp(String.raw`config\S*\s+get(?:-raw)?\s+(["'])${KEY}\1`, 'g'),
  new RegExp(String.raw`config\S*\s+get(?:-raw)?\s+${WORD}(?=[\s)]|$)`, 'gm'),
  new RegExp(String.raw`\bcfg\s+(["'])${KEY}\1`, 'g'),
];
// TypeScript asks through a config reader, an argument list for plot-config.sh, or a named key constant.
const CODE_CALLS = [
  new RegExp(String.raw`(?:\.config|\.configSync|readConfig|readConfigAsync|readCfg|configShell|resolveApp|configKey)\(\s*(?:[\w.]+,\s*)?(['"])${KEY}\1`, 'g'),
  new RegExp(String.raw`['"]get(?:-raw)?['"],\s*(['"])${KEY}\1`, 'g'),
  new RegExp(String.raw`\b[A-Z_]*KEY\s*(?::\s*\w+\s*)?=\s*(['"])${KEY}\1`, 'g'),
];

const isTest = (rel: string) => /\.test\.[a-z]+$/.test(rel);

/** The `## Plot Config` keys that public code under `root` asks for, sorted. */
const readKeys = (root: string): string[] => {
  const keys = new Set<string>();
  const scan = (files: string[], patterns: RegExp[]) => {
    for (const rel of files.filter((f) => !isTest(f))) {
      const text = readFileSync(path.join(root, rel), 'utf8');
      for (const re of patterns) for (const m of text.matchAll(re)) keys.add(m[m.length - 1]);
    }
  };
  scan([...walk(root, 'skills'), ...walk(root, 'scripts')], [...SCRIPT_CALLS, ...CODE_CALLS]);
  const packages = isDir(path.join(root, 'packages')) ? readdirSync(path.join(root, 'packages')) : [];
  scan(
    packages.flatMap((p) => walk(root, `packages/${p}/src`)).filter((f) => /\.tsx?$/.test(f)),
    CODE_CALLS,
  );
  return [...keys].sort();
};

/** The comment block at the top of plot-config.sh, or `''` where the script is absent. */
const headerOf = (root: string): string => {
  const abs = path.join(root, CONFIG_SCRIPT);
  if (!existsSync(abs)) return '';
  const lines = readFileSync(abs, 'utf8').split('\n');
  const end = lines.findIndex((l, i) => i > 0 && !l.startsWith('#') && l.trim() !== '');
  return lines.slice(0, end < 0 ? lines.length : end).join('\n');
};

/** Whether the plot-config.sh header documents `key`: as an entry, in the known-keys list, or in a code span. */
const documents = (header: string, key: string) => {
  const k = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(String.raw`^#\s+(?:${k}(?:\s|$)|.*\|\s*${k}\s*(?:\||$))|\`${k}\``, 'm').test(header);
};

type Table = { header: string[]; rows: string[][] };

const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());

/** Every pipe table of a markdown text, outside fenced code. */
const tablesOf = (text: string): Table[] => {
  const lines = text.replace(/^([ \t]*)(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\2[^\n]*$/gm, '').split('\n');
  const tables: Table[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].trimStart().startsWith('|') || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) continue;
    const rows: string[][] = [];
    let j = i + 2;
    for (; j < lines.length && lines[j].trimStart().startsWith('|'); j++) rows.push(cellsOf(lines[j]));
    tables.push({ header: cellsOf(lines[i]), rows });
    i = j;
  }
  return tables;
};

const firstSpan = (cell: string) => /`([^`]+)`/.exec(cell)?.[1] ?? '';

/** The skill each row of the commands page names, read from its first code span `/<skill> …`; `absent` where the page is missing. */
const commandRows = (root: string): string[] | 'absent' => {
  const abs = path.join(root, COMMANDS);
  if (!existsSync(abs)) return 'absent';
  return tablesOf(readFileSync(abs, 'utf8'))
    .filter((t) => t.header[0] === 'Command')
    .flatMap((t) => t.rows.map((r) => /^\/([a-z][a-z0-9-]*)/.exec(firstSpan(r[0] ?? ''))?.[1] ?? `(no command in: ${r[0] ?? ''})`));
};

type KeyRow = { key: string; readBy: string };

/** The key rows of the configuration page: tables with a `Read by` column; `absent` where the page is missing. */
const keyRows = (root: string): KeyRow[] | 'absent' => {
  const abs = path.join(root, CONFIGURATION);
  if (!existsSync(abs)) return 'absent';
  return tablesOf(readFileSync(abs, 'utf8'))
    .filter((t) => t.header[0] === 'Key' && t.header.includes('Read by'))
    .flatMap((t) => {
      const at = t.header.indexOf('Read by');
      return t.rows.map((r) => ({ key: firstSpan(r[0] ?? ''), readBy: r[at] ?? '' }));
    });
};

/** Every way the commands page misses the skill set under `root`; empty where it holds one row per skill. */
const commandViolations = (root: string): string[] => {
  const skills = skillSet(root);
  const rows = commandRows(root);
  if (rows === 'absent') return [`absent: ${COMMANDS}`];
  const out: string[] = [];
  if (skills.length === 0) out.push('the walk found no skill, so it proves nothing');
  for (const s of skills) if (!rows.includes(s)) out.push(`no row in ${COMMANDS}: ${s}`);
  for (const r of rows) if (!skills.includes(r)) out.push(`a row in ${COMMANDS} names no skill directory: ${r}`);
  for (const r of new Set(rows)) if (rows.filter((x) => x === r).length > 1) out.push(`two rows in ${COMMANDS} name ${r}`);
  return out;
};

/** Every way the configuration page misses the key set under `root`; empty where it holds the contract. */
const keyViolations = (root: string): string[] => {
  const read = readKeys(root);
  const rows = keyRows(root);
  if (rows === 'absent') return [`absent: ${CONFIGURATION}`];
  const header = headerOf(root);
  const lower = new Set(read.map((k) => k.toLowerCase()));
  const named = rows.map((r) => r.key.toLowerCase());
  const out: string[] = [];
  if (read.length === 0) out.push('the walk found no key that public code reads, so it proves nothing');
  for (const k of read) if (!named.includes(k.toLowerCase())) out.push(`no row in ${CONFIGURATION}: ${k}`);
  for (const r of rows) {
    const isRead = lower.has(r.key.toLowerCase());
    if (!r.key) out.push(`a row in ${CONFIGURATION} names no key in a code span`);
    else if (r.readBy === READ_BY_PLOT && !isRead) out.push(`a row in ${CONFIGURATION} names a key no public code reads: ${r.key}`);
    else if (r.readBy === READ_BY_EXTENSION && isRead) out.push(`public code reads ${r.key}, so its row reads "${READ_BY_PLOT}"`);
    else if (r.readBy === READ_BY_EXTENSION && !documents(header, r.key)) out.push(`${CONFIG_SCRIPT} does not document the extension key ${r.key}`);
    else if (r.readBy !== READ_BY_PLOT && r.readBy !== READ_BY_EXTENSION) out.push(`the row of ${r.key} reads "${r.readBy}", not "${READ_BY_PLOT}" or "${READ_BY_EXTENSION}"`);
  }
  for (const k of new Set(named)) if (named.filter((x) => x === k).length > 1) out.push(`two rows in ${CONFIGURATION} name ${k}`);
  return out;
};

/** The README section under `## <title>`, up to the next `## ` heading. */
const readmeSection = (text: string, title: string): string => {
  const start = text.indexOf(`\n## ${title}\n`);
  if (start < 0) return '';
  const rest = text.slice(start + title.length + 5);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
};

describe('the reference pages', () => {
  test('the walks find the 17 skills and at least the 57 keys measured on 2026-12-21', () => {
    assert.ok(skillSet(repoRoot).length >= 17, `skills: ${skillSet(repoRoot).join(', ')}`);
    assert.ok(readKeys(repoRoot).length >= 57, `keys: ${readKeys(repoRoot).join(', ')}`);
  });

  test(`${COMMANDS} has one row per skill directory`, () => {
    assert.deepEqual(commandViolations(repoRoot), []);
  });

  test(`${CONFIGURATION} has a row for each key public code reads, and marks each key only an extension reads`, () => {
    assert.deepEqual(keyViolations(repoRoot), []);
  });

  test('the README sections "Skills" and "Configuration" link the two pages, and the stack table stays', () => {
    const readme = readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
    const skills = readmeSection(readme, 'Skills');
    const configuration = readmeSection(readme, 'Configuration');
    assert.ok(skills.includes(`](${COMMANDS})`), 'the "Skills" section does not link the commands page');
    assert.ok(configuration.includes(`](${CONFIGURATION})`), 'the "Configuration" section does not link the configuration page');
    assert.ok(configuration.includes('### Which stacks Plot drives'), 'the "Configuration" section lost the stack table');
    assert.equal(tablesOf(skills).length, 0, 'the "Skills" section still holds a table');
  });

  describe('fixtures', () => {
    const roots: string[] = [];
    after(() => {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    });

    const tree = (files: Record<string, string>) => {
      const root = mkdtempSync(path.join(tmpdir(), 'plot-docs-reference-'));
      roots.push(root);
      for (const [rel, text] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        writeFileSync(path.join(root, rel), text);
      }
      return root;
    };

    const commands = (...skills: string[]) =>
      ['# Commands', '', '| Command | What it does | Key flags |', '|---|---|---|', ...skills.map((s) => `| \`/${s} <slug>\` | Does a thing. | — |`), ''].join('\n');
    const configuration = (...rows: [string, string][]) =>
      ['# Configuration', '', '| Key | Default | Meaning | Read by |', '|---|---|---|---|', ...rows.map(([k, by]) => `| \`${k}\` | none | A meaning. | ${by} |`), ''].join('\n');
    const header = '#!/usr/bin/env bash\n# Known keys:\n#   Plan directory | Story index\n#   Fleet label         a label.\n\nset -u\n';
    const caller = 'dir=$(bash "$here/plot-config.sh" get "Plan directory" "docs/plans/")\n';

    test('a tree that holds the contract passes', () => {
      const root = tree({
        'skills/a/SKILL.md': '# A\n',
        'skills/b/SKILL.md': '# B\n',
        [COMMANDS]: commands('a', 'b'),
        [CONFIG_SCRIPT]: header,
        'skills/a/run.sh': caller,
        'packages/p/src/read.ts': "const STORY_KEY = 'Story index';\n",
        [CONFIGURATION]: configuration(['Plan directory', 'Plot'], ['Story index', 'Plot'], ['Fleet label', 'an installed extension']),
      });
      assert.deepEqual(commandViolations(root), []);
      assert.deepEqual(keyViolations(root), []);
    });

    test('a skill with no row is named, and so is a row whose skill is gone', () => {
      const root = tree({ 'skills/a/SKILL.md': '# A\n', 'skills/new/SKILL.md': '# N\n', [COMMANDS]: commands('a', 'renamed') });
      assert.deepEqual(commandViolations(root), [`no row in ${COMMANDS}: new`, `a row in ${COMMANDS} names no skill directory: renamed`]);
    });

    test('a directory under skills/ without a SKILL.md needs no row', () => {
      const root = tree({ 'skills/a/SKILL.md': '# A\n', 'skills/notes/README.md': '# N\n', [COMMANDS]: commands('a') });
      assert.deepEqual(commandViolations(root), []);
    });

    test('a key that public code reads with no row is named', () => {
      const root = tree({
        [CONFIG_SCRIPT]: header,
        'skills/a/run.sh': caller,
        'packages/p/src/read.ts': "const v = readConfig(opts, 'Board port', '7777');\n",
        [CONFIGURATION]: configuration(['Plan directory', 'Plot']),
      });
      assert.deepEqual(keyViolations(root), [`no row in ${CONFIGURATION}: Board port`]);
    });

    test('a plain row for a key no public code reads is named, and a key a test reads does not count', () => {
      const root = tree({
        [CONFIG_SCRIPT]: header,
        'skills/a/run.sh': caller,
        'packages/p/src/read.test.ts': "readConfig(opts, 'Story index', '');\n",
        [CONFIGURATION]: configuration(['Plan directory', 'Plot'], ['Story index', 'Plot']),
      });
      assert.deepEqual(keyViolations(root), [`a row in ${CONFIGURATION} names a key no public code reads: Story index`]);
    });

    test('an extension row for a key public code reads is named, and so is one the header does not document', () => {
      const root = tree({
        [CONFIG_SCRIPT]: header,
        'skills/a/run.sh': caller,
        [CONFIGURATION]: configuration(['Plan directory', 'an installed extension'], ['Invented key', 'an installed extension']),
      });
      assert.deepEqual(keyViolations(root), [
        `public code reads Plan directory, so its row reads "${READ_BY_PLOT}"`,
        `${CONFIG_SCRIPT} does not document the extension key Invented key`,
      ]);
    });

    test('a key read through a cfg wrapper, an argument list or an unquoted word counts', () => {
      const root = tree({
        [CONFIG_SCRIPT]: header,
        'skills/a/scan.sh': 'X=$(cfg "Claim stale after" "24")\nT=$(bash "$d/plot-config.sh" get Tracker 2>/dev/null)\n',
        'skills/a/app.ts': "run('bash', [config, 'get', 'Review app', '']);\n",
        [CONFIGURATION]: configuration(),
      });
      assert.deepEqual(keyViolations(root), [
        `no row in ${CONFIGURATION}: Claim stale after`,
        `no row in ${CONFIGURATION}: Review app`,
        `no row in ${CONFIGURATION}: Tracker`,
      ]);
    });

    test('absent pages fail, and so does an absent docs/reference/ directory', () => {
      const root = tree({ 'skills/a/SKILL.md': '# A\n', 'skills/a/run.sh': caller });
      assert.deepEqual(commandViolations(root), [`absent: ${COMMANDS}`]);
      assert.deepEqual(keyViolations(root), [`absent: ${CONFIGURATION}`]);
    });

    test('empty tables fail where the tree holds skills and keys', () => {
      const root = tree({ 'skills/a/SKILL.md': '# A\n', 'skills/a/run.sh': caller, [CONFIG_SCRIPT]: header, [COMMANDS]: commands(), [CONFIGURATION]: configuration() });
      assert.deepEqual(commandViolations(root), [`no row in ${COMMANDS}: a`]);
      assert.deepEqual(keyViolations(root), [`no row in ${CONFIGURATION}: Plan directory`]);
    });
  });
});
