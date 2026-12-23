// Contract test for the repository's markdown links and for the docs index.
//
// It resolves every relative markdown link in README.md, CLAUDE.md, AGENTS.md
// and the markdown files under docs/, skills/ and test/ against the linking
// file's directory, so a file moved with no reference update fails here and not
// in a reader's browser. It also holds docs/README.md to the docs/ root: every
// page directly under docs/ has an entry, and the root holds nothing else than
// what the index names.
//
// It reads the repository and writes nothing, so it creates no temp entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), 'utf8');

const ROOT_FILES = ['README.md', 'CLAUDE.md', 'AGENTS.md'];
const SCOPE_DIRS = ['docs', 'skills', 'test'];

// Dated records: each carries links that were right on its date, and a moved
// target does not make the record wrong.
const SKIPPED_DIRS = ['docs/plans', 'docs/stories', 'docs/sprints', '.plot'];
// CHANGELOG.md is a dated record; a `fixtures` directory holds test input whose
// links point into a sandbox repository, not into this one.
const SKIPPED_NAMES = ['CHANGELOG.md', 'fixtures', 'node_modules', 'dist'];
// A template's links are placeholders the user fills in, such as `[#123](url)`.
const SKIPPED_FILES = ['skills/story-tracking/STORY-template.md'];

const skipped = (rel: string) =>
  SKIPPED_NAMES.includes(path.basename(rel)) ||
  SKIPPED_FILES.includes(rel) ||
  SKIPPED_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`));

const walk = (rel: string, out: string[] = []): string[] => {
  for (const name of readdirSync(path.join(repoRoot, rel))) {
    const child = `${rel}/${name}`;
    if (skipped(child)) continue;
    if (statSync(path.join(repoRoot, child)).isDirectory()) walk(child, out);
    else if (name.endsWith('.md')) out.push(child);
  }
  return out;
};

// Code is not a link: fenced blocks and inline code spans are removed first.
const prose = (text: string) => text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '');

const linksOf = (text: string) =>
  [...prose(text).matchAll(/\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g)]
    .map((m) => m[1])
    .filter((target) => !target.startsWith('#') && !/^[a-z][a-z0-9+.-]*:/i.test(target));

const resolves = (rel: string, target: string) => {
  const file = target.replace(/#.*$/, '');
  return existsSync(path.resolve(repoRoot, path.dirname(rel), decodeURI(file)));
};

const scopes = [...ROOT_FILES.map((f) => ({ name: f, files: [f] })), ...SCOPE_DIRS.map((d) => ({ name: `${d}/`, files: walk(d) }))];

// Every markdown file under test/ is a fixture today, so test/ is walked for the
// page someone adds there later and is the one scope allowed to read no link.
const MAY_BE_EMPTY = ['test/'];

for (const scope of scopes) {
  test(`every relative link in ${scope.name} resolves`, () => {
    const links = scope.files.flatMap((rel) => linksOf(read(rel)).map((target) => ({ rel, target })));
    if (!MAY_BE_EMPTY.includes(scope.name)) {
      assert.ok(links.length > 0, `${scope.name}: the check read no relative link, so it proves nothing`);
    }
    const broken = links.filter(({ rel, target }) => !resolves(rel, target)).map(({ rel, target }) => `${rel} -> ${target}`);
    assert.deepEqual(broken, []);
  });
}

// ---------------------------------------------------------------------------
// The docs index
// ---------------------------------------------------------------------------

const INDEX = 'docs/README.md';

// Directories under docs/ that the index does not enter page by page.
const INDEXED_DIRS = ['domain', 'internal', 'plans', 'reference', 'releases', 'sprints', 'stories'];

const indexTargets = () =>
  new Set(linksOf(read(INDEX)).map((target) => path.posix.normalize(target.replace(/#.*$/, '')).replace(/\/$/, '')));

test('docs/README.md links every page directly under docs/', () => {
  const targets = indexTargets();
  assert.ok(targets.size > 0, `${INDEX} links nothing`);
  const pages = readdirSync(path.join(repoRoot, 'docs')).filter((n) => n.endsWith('.md') && n !== 'README.md');
  assert.ok(pages.length > 0, 'docs/ holds no page, so the check proves nothing');
  assert.deepEqual(pages.filter((p) => !targets.has(p)), []);
});

test('docs/ root holds only what the index names', () => {
  const targets = indexTargets();
  const named = (entry: string) => entry === 'README.md' || targets.has(entry) || INDEXED_DIRS.includes(entry);
  const stray = readdirSync(path.join(repoRoot, 'docs')).filter((entry) => !named(entry));
  assert.deepEqual(stray, []);
  for (const dir of INDEXED_DIRS) {
    assert.ok(read(INDEX).includes(`${dir}/`), `${INDEX} does not name docs/${dir}/`);
  }
});
