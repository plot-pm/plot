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
 * Every way one source file writes the carried listing file: a `.write(` on a
 * `scanListingFile(...)` value, on a name bound to one, or on a `listingFile`
 * field.
 *
 * @param text - the file's source.
 * @returns the findings; empty where the file writes no listing file.
 */
const listingFileWrites = (text: string): string[] => {
  const found = [...text.matchAll(/\bscanListingFile\s*\([^)]*\)\s*\.write\s*\(/g)].map((m) => m[0]);
  for (const m of text.matchAll(/\b(?:const|let|var)\s+(\w+)\b[^=;]*=\s*scanListingFile\s*\(/g)) {
    if (new RegExp(`\\b${m[1]}\\s*\\.write\\s*\\(`).test(text)) found.push(`${m[1]}.write(`);
  }
  for (const m of text.matchAll(/\.listingFile\s*\??\.\s*write\s*\(/g)) found.push(m[0]);
  return found;
};

describe('the carried listing file has one writer', () => {
  it('serialises through encodeScanListingIndex only in the file adapter', () => {
    const callers = allSources()
      .flatMap(({ file, text }) => (text.match(/\bencodeScanListingIndex\s*\(/g) ?? []).map(() => file));
    expect(callers).toEqual(['domain/src/adapters/scan-listing-index/scan-listing-file.ts']);
  });

  it('writes the store only from fleet/src/shared/fleet-scan.ts', () => {
    const writers = allSources()
      .filter(({ file }) => !file.startsWith('domain/'))
      .filter(({ text }) => listingFileWrites(text).length > 0)
      .map(({ file }) => file);
    expect(writers).toEqual(['fleet/src/shared/fleet-scan.ts']);
  });

  it('asks scanOnce to record only from fleetd\'s fleet clock', () => {
    const recording = allSources()
      .filter(({ text }) => [...text.matchAll(/\bscanOnce\s*\(/g)]
        .some((m) => /\brecord\s*:\s*true\b/.test(text.slice(m.index ?? 0, (m.index ?? 0) + 400).split(';')[0] ?? '')))
      .map(({ file }) => file);
    expect(recording).toEqual(['fleet/src/shared/fleet-clock.ts']);
  });
});

describe('what counts as a write of the carried listing file', () => {
  it.each([
    ['a direct write', 'await scanListingFile({ cwd }).write(index);'],
    ['a write through a bound name', 'const real = scanListingFile({ cwd });\nawait real.write(index);'],
    ['a write through a world field', 'await world.listingFile?.write(next);'],
  ])('finds %s', (_name, text) => {
    expect(listingFileWrites(text)).not.toEqual([]);
  });

  it.each([
    ['a read', 'const held = await scanListingFile({ cwd }).read();'],
    ['a read through a world field', 'const read = await world.listingFile.read();'],
  ])('passes %s', (_name, text) => {
    expect(listingFileWrites(text)).toEqual([]);
  });
});
