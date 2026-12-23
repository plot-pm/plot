import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { stripComments } from '../gate/needs-real-board.ts';

/**
 * Every address the board page requests or links goes through `boardUrl`, so a
 * board served under a path stays under it (`src/app/lib/board-path.ts`).
 *
 * Three shapes reach the network or the address bar: a `/api/…` literal, a JSX
 * `href={…}`, an `href="${…}"` written into an HTML string, and
 * `location.assign(…)`. Each must hand its address to `boardUrl` directly. A
 * `#` jump stays on the page and is exempt.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(here, '../../src/app');
const EXEMPT = new Set(['lib/board-path.ts']);

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
  );

const sources = walk(APP)
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .map((file) => ({ file: path.relative(APP, file), code: stripComments(fs.readFileSync(file, 'utf8')) }))
  .filter((source) => !EXEMPT.has(source.file));

const lineOf = (code: string, index: number): number => code.slice(0, index).split('\n').length;

/** Each match of `pattern`, with the code that follows the match. */
const sites = (pattern: RegExp) =>
  sources.flatMap(({ file, code }) =>
    [...code.matchAll(pattern)].map((match) => ({
      at: `${file}:${lineOf(code, match.index ?? 0)}`,
      before: code.slice(Math.max(0, (match.index ?? 0) - 40), match.index ?? 0),
      after: code.slice((match.index ?? 0) + match[0].length).trimStart(),
    })),
  );

const viaBoardUrl = (text: string): boolean => text.startsWith('boardUrl(');

describe('the page addresses the board through its base', () => {
  const apiLiterals = sites(/['"`]\/api\//g);
  const jsxHrefs = sites(/\bhref=\{/g);
  const htmlHrefs = sites(/href="\$\{/g);
  const assigns = sites(/\blocation\.assign\(/g);

  it('reads the population it gates, so an empty read cannot pass', () => {
    expect(sources.length).toBeGreaterThan(70);
    // 30 on 2026-12-19, after remove-the-autonomous-rules removed the page's /api/release-hold and /api/release-hold-lift calls.
    expect(apiLiterals.length).toBeGreaterThan(25);
    expect(jsxHrefs.length).toBeGreaterThan(10);
    expect(htmlHrefs.length).toBeGreaterThan(0);
    expect(assigns.length).toBeGreaterThan(0);
  });

  it('hands every /api/ literal to boardUrl', () => {
    const offences = apiLiterals.filter((site) => !/boardUrl\(\s*$/.test(site.before)).map((site) => site.at);
    expect(offences, 'pass the literal to boardUrl from src/app/lib/board-path.ts').toEqual([]);
  });

  it('renders every href through boardUrl, a # jump aside', () => {
    const offences = [...jsxHrefs, ...htmlHrefs]
      .filter((site) => !viaBoardUrl(site.after) && !site.after.startsWith('`#'))
      .map((site) => site.at);
    expect(offences, 'wrap the href in boardUrl from src/app/lib/board-path.ts').toEqual([]);
  });

  it('navigates through boardUrl', () => {
    const offences = assigns.filter((site) => !viaBoardUrl(site.after)).map((site) => site.at);
    expect(offences, 'pass the address to boardUrl from src/app/lib/board-path.ts').toEqual([]);
  });
});
