import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packages = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : sources(full);
    return /\.(ts|tsx|mjs)$/.test(e.name) ? [full] : [];
  });

/** Every source file of every package, as `<package>/<path>` with forward slashes. */
const allSources = (): { file: string; text: string }[] =>
  fs.readdirSync(packages)
    .filter((name) => fs.existsSync(path.join(packages, name, 'src')))
    .flatMap((name) => sources(path.join(packages, name, 'src')))
    .map((file) => ({
      file: path.relative(packages, file).split(path.sep).join('/'),
      text: fs.readFileSync(file, 'utf8'),
    }));

/**
 * The text between the parenthesis at `open` and the one that closes it.
 *
 * @param text - the source.
 * @param open - the index of an opening parenthesis.
 * @returns the argument text, or the rest of the source where nothing closes it.
 */
const argumentsAt = (text: string, open: number): string => {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return text.slice(open + 1);
};

/**
 * The names a source binds to the real foreign PR store itself.
 *
 * @param text - the file's source.
 * @returns the bound names.
 */
const boundStores = (text: string): string[] =>
  [...text.matchAll(/\b(?:const|let|var)\s+(\w+)\b[^=;]*=\s*(?:await\s+)?foreignPrIndexFile\s*\(/g)]
    .filter((m) => {
      const open = (m.index ?? 0) + m[0].length - 1;
      return !/^\s*\./.test(text.slice(open + argumentsAt(text, open).length + 2));
    })
    .map((m) => m[1]);

/**
 * Every way one source file writes the real foreign PR store: a `.write(` on a
 * `foreignPrIndexFile(...)` value, directly or through a bound name, and a
 * `.write(` on a `foreignStore` field, which is how a foreign PR world reaches it.
 *
 * @param text - the file's source.
 * @returns the findings; empty where the file writes no foreign PR store.
 */
const foreignStoreWrites = (text: string): string[] => {
  const found: string[] = [];
  for (const m of text.matchAll(/\bforeignPrIndexFile\s*\(/g)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    const after = text.slice(open + argumentsAt(text, open).length + 2);
    if (/^\s*\.write\s*\(/.test(after)) found.push('foreignPrIndexFile(...).write(');
  }
  for (const name of boundStores(text)) {
    if (new RegExp(`\\b${name}\\s*\\.write\\s*\\(`).test(text)) found.push(`${name}.write(`);
  }
  for (const m of text.matchAll(/\.foreignStore\s*\.write\s*\(/g)) found.push(m[0]);
  return found;
};

/**
 * Every place one source file hands the real foreign PR store to a writer: a
 * `foreignPrWorld(` call whose arguments build one.
 *
 * @param text - the file's source.
 * @returns the findings; empty where the file hands none.
 */
const foreignStoreHandoffs = (text: string): string[] =>
  [...text.matchAll(/\bforeignPrWorld\s*\(/g)]
    .filter((m) => /\bforeignPrIndexFile\s*\(/.test(argumentsAt(text, (m.index ?? 0) + m[0].length - 1)))
    .map((m) => m[0]);

describe('the foreign PR store has one writer', () => {
  it('serialises through encodeForeignPrIndex only in the file adapter', () => {
    const callers = allSources()
      .flatMap(({ file, text }) => (text.match(/\bencodeForeignPrIndex\s*\(/g) ?? []).map(() => file));
    expect(callers).toEqual(['domain/src/adapters/foreign-pr-index/foreign-pr-index-file.ts']);
  });

  it('writes the store only from fleet/src/shared/foreign-pr-refresh.ts', () => {
    const writers = allSources()
      .filter(({ file }) => !file.startsWith('domain/src/adapters/'))
      .filter(({ text }) => foreignStoreWrites(text).length > 0)
      .map(({ file }) => file);
    expect(writers).toEqual(['fleet/src/shared/foreign-pr-refresh.ts']);
  });

  it('hands the real store to the writer only in fleetd and the board\'s PR reader', () => {
    const handing = allSources()
      .filter(({ text }) => foreignStoreHandoffs(text).length > 0)
      .map(({ file }) => file)
      .sort();
    expect(handing).toEqual(['fleet/src/server/entry/pr-reader.ts', 'fleet/src/server/entry/registryd-main.ts']);
  });

  it('has no board source and no walk source that writes the store or hands it to a writer', () => {
    const findings = allSources()
      .filter(({ file }) => file.startsWith('board/src/') || /^domain\/src\/workflows\/plan-walk/.test(file))
      .flatMap(({ file, text }) => [...foreignStoreWrites(text), ...foreignStoreHandoffs(text)].map((finding) => `${file}: ${finding}`));
    expect(findings).toEqual([]);
  });

  it('builds no foreign PR store in the walk', () => {
    const walk = allSources().filter(({ file }) => /^domain\/src\/workflows\/plan-walk/.test(file));
    expect(walk.length).toBeGreaterThan(0);
    expect(walk.filter(({ text }) => /\bforeignPrIndexFile\b|\.write\s*\(/.test(text)).map(({ file }) => file)).toEqual([]);
  });
});

describe('what counts as a write of the real foreign PR store', () => {
  it.each([
    ['a direct write', 'await foreignPrIndexFile({ cwd }).write(index);'],
    ['a write through a bound name', 'const real = foreignPrIndexFile({ cwd });\nawait real.write(index);'],
    ['a write through a world field', 'await world.foreignStore.write(next);'],
  ])('finds %s', (_name, text) => {
    expect(foreignStoreWrites(text)).not.toEqual([]);
  });

  it.each([
    ['a read', 'const held = await foreignPrIndexFile({ cwd }).read();'],
    ['a read through a bound name', 'const s = foreignPrIndexFile();\nawait s.read();'],
  ])('passes %s', (_name, text) => {
    expect(foreignStoreWrites(text)).toEqual([]);
  });

  it('finds a handoff of a real store and passes an in-memory one', () => {
    expect(foreignStoreHandoffs('foreignPrWorld(foreignPrIndexFile({ cwd }), named)')).not.toEqual([]);
    expect(foreignStoreHandoffs('foreignPrWorld(memoryStore(), named)')).toEqual([]);
  });
});
