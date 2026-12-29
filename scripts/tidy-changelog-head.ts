// Tidies the newest release section of each changelog named on the command
// line, after `changeset version` wrote it with `"prettier": false`.
//
// Usage: node scripts/tidy-changelog-head.ts <CHANGELOG.md>...
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const isHeading = (line: string): boolean => /^#{2,3} /.test(line);
const isFence = (line: string): boolean => /^\s*(```|~~~)/.test(line);

/**
 * Tidies the section from the first `## ` heading up to the second `## `
 * heading, or to the end of the text where there is no second one.
 *
 * In that section it empties each line of only spaces, puts exactly one blank
 * line after each `## ` and `### ` heading, and turns each run of blank lines
 * into one. Lines from a fence marker to its closing marker stay as they are.
 * Non-blank lines keep their text and indent. A text with no `## ` heading is
 * returned unchanged.
 *
 * @param text - the whole changelog file
 * @returns the changelog with its first section tidied
 */
export const tidyChangelogHead = (text: string): string => {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.startsWith('## '));
  if (start === -1) return text;
  const next = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  const end = next === -1 ? lines.length : next;
  const trailing = next === -1 && lines[lines.length - 1] === '' ? 1 : 0;
  const section = lines.slice(start, end - trailing);

  const out: string[] = [];
  let inFence = false;
  for (const line of section) {
    if (inFence) {
      out.push(line);
      if (isFence(line)) inFence = false;
      continue;
    }
    if (isFence(line)) {
      inFence = true;
      out.push(line);
      continue;
    }
    if (line.trim() === '') {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('');
      continue;
    }
    if (out.length > 0 && isHeading(out[out.length - 1])) out.push('');
    out.push(line);
  }
  if (next === -1) {
    while (out.length > 0 && out[out.length - 1] === '' && !inFence) out.pop();
  } else if (out[out.length - 1] !== '') {
    out.push('');
  }

  return [...lines.slice(0, start), ...out, ...lines.slice(end - trailing)].join('\n');
};

const main = (files: string[]): number => {
  if (files.length === 0) {
    process.stderr.write('usage: node scripts/tidy-changelog-head.ts <CHANGELOG.md>...\n');
    return 2;
  }
  for (const file of files) {
    const before = readFileSync(file, 'utf8');
    const after = tidyChangelogHead(before);
    if (after !== before) writeFileSync(file, after);
  }
  return 0;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
