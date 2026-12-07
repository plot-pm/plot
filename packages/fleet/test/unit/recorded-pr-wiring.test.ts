import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const entry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/server/entry');

/**
 * The text between the parenthesis or brace at `open` and the one that closes it.
 *
 * @param text - the source.
 * @param open - the index of an opening `(` or `{`.
 * @returns the enclosed text, or the rest of the source where nothing closes it.
 */
const enclosedAt = (text: string, open: number): string => {
  const [o, c] = text[open] === '{' ? ['{', '}'] : ['(', ')'];
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === o) depth += 1;
    else if (text[i] === c) {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return text.slice(open + 1);
};

const RECORDED = /\brecorded:\s*recordedPrWorld\(\s*recordedPrNumbersOf\([^)]*\),\s*\{\s*openSweep:\s*true\s*\}\s*\)/;

describe('both PR reader compositions pass the recorded-PR world with the open sweep enabled', () => {
  it('fleetd hands it to fleetPrs', () => {
    const text = fs.readFileSync(path.join(entry, 'registryd-main.ts'), 'utf8');
    const call = text.indexOf('fleetPrs(');
    expect(call).toBeGreaterThan(-1);
    expect(enclosedAt(text, call + 'fleetPrs'.length)).toMatch(RECORDED);
  });

  it('plot-pr-reader.mjs puts it in the world it hands to fleetPrs', () => {
    const text = fs.readFileSync(path.join(entry, 'pr-reader.ts'), 'utf8');
    expect(text).toMatch(/fleetPrs\(world,/);
    const decl = text.indexOf('const world: PrWorld = {');
    expect(decl).toBeGreaterThan(-1);
    expect(enclosedAt(text, text.indexOf('{', decl))).toMatch(RECORDED);
  });
});
