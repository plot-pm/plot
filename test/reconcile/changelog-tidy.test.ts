// A release run adds a changelog section and changes no older line: changesets
// runs no prettier pass, scripts/tidy-changelog-head.ts tidies only the newest
// section, and no comment block sits deep enough to render as code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tidyChangelogHead } from '../../scripts/tidy-changelog-head.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');

const fence = [
  '  ```bash',
  '  run one',
  '',
  '',
  '### not a heading',
  '  ```',
];

const untidyEntries = [
  '### Patch Changes',
  '',
  '',
  '',
  '- [#1](https://example.test/1) An entry.',
  '  ',
  '  More about it.',
  '  ',
  '  <!--',
  '  plan: docs/plans/x.md',
  '  -->',
  '',
  '- [#2](https://example.test/2) An entry with code.',
  '  ',
  ...fence,
  '  ',
  '  After the code.',
];

const tidyEntries = [
  '### Patch Changes',
  '',
  '- [#1](https://example.test/1) An entry.',
  '',
  '  More about it.',
  '',
  '  <!--',
  '  plan: docs/plans/x.md',
  '  -->',
  '',
  '- [#2](https://example.test/2) An entry with code.',
  '',
  ...fence,
  '',
  '  After the code.',
];

const older = [
  '## 3.3.2',
  '',
  '',
  '### Patch Changes',
  '- old entry',
  '  ',
  '',
  '',
  '  <!--',
  '      bumps:',
  '  -->',
  '',
];

test('changesets runs no prettier pass over the changelogs', () => {
  const config = JSON.parse(readFileSync(path.join(repoRoot, '.changeset', 'config.json'), 'utf8')) as Record<string, unknown>;
  assert.ok('prettier' in config, '.changeset/config.json sets no prettier key, and changesets reads an absent key as true');
  assert.equal(config.prettier, false);
});

test('the tidy step tidies the newest section and leaves older sections as they are', () => {
  const input = ['# plot', '', '## 3.3.3', ...untidyEntries, '', ...older].join('\n');
  const expected = ['# plot', '', '## 3.3.3', '', ...tidyEntries, '', ...older].join('\n');
  const output = tidyChangelogHead(input);
  assert.equal(output, expected);
  assert.ok(output.includes(fence.join('\n')), 'the fenced block is byte for byte unchanged');
  assert.ok(output.endsWith(older.join('\n')), 'the lines after the second ## heading are unchanged');
  assert.equal(tidyChangelogHead(output), output, 'a second run changes nothing');
});

test('the tidy step tidies the one section of a first changelog', () => {
  const input = ['# @plot-pm/new', '## 0.1.0', ...untidyEntries, '  ', '', ''].join('\n');
  const expected = ['# @plot-pm/new', '## 0.1.0', '', ...tidyEntries, ''].join('\n');
  const output = tidyChangelogHead(input);
  assert.equal(output, expected);
  assert.equal(tidyChangelogHead(output), output, 'a second run changes nothing');
});

test('the tidy step leaves a text with no ## heading as it is', () => {
  const input = ['# plot', '', '', '  ', '### Patch Changes', '- x', ''].join('\n');
  assert.equal(tidyChangelogHead(input), input);
});

// The content indent of a list item is its marker's column plus 2. A comment
// opener past it, after a blank line, renders as code at 4 spaces past it.
const deepOpeners = (text: string): string[] => {
  const found: string[] = [];
  let contentIndent = 0;
  text.split('\n').forEach((line, i) => {
    const item = /^( *)- /.exec(line);
    if (item) contentIndent = item[1].length + 2;
    const opener = /^( *)<!--/.exec(line);
    if (opener && opener[1].length > contentIndent) {
      found.push(`line ${i + 1}: opener at ${opener[1].length}, item content at ${contentIndent}`);
    }
  });
  return found;
};

test('no changelog comment block sits past the content indent of its list item', () => {
  const packages = path.join(repoRoot, 'packages');
  const files = [
    path.join(repoRoot, 'CHANGELOG.md'),
    ...readdirSync(packages)
      .map((name) => path.join(packages, name, 'CHANGELOG.md'))
      .filter((file) => existsSync(file)),
  ];
  assert.ok(files.length >= 3, `expected the root and package changelogs, found ${files.length}`);
  const deep = files.flatMap((file) =>
    deepOpeners(readFileSync(file, 'utf8')).map((where) => `${path.relative(repoRoot, file)} ${where}`),
  );
  assert.deepEqual(deep, []);
});
