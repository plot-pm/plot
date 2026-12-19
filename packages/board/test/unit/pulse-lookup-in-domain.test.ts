import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The walk "plan → slice → branch" over a fleet reading and `ContinueRefusal`
// belong to the domain, which no longer holds them. A copy in a board source shows here.

const PACKAGES = path.resolve(__dirname, '../../..');

/** Every `.ts`/`.tsx` file under `dir`, recursively. */
const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });

/** A file's source with block and line comments removed, so prose naming a symbol is not a use of it. */
const read = (file: string): string =>
  fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const rel = (file: string): string => path.relative(PACKAGES, file);

describe('the pulse lookup is not declared in the board', () => {
  it('no board source declares or re-exports lookupBranch or ContinueRefusal', () => {
    const declares = /\b(const|function|type|interface)\s+(lookupBranch|branchFromPulse|ContinueRefusal|PulseBranch|BranchLookup)\b|^export\s+(type\s+)?\{[^}]*\b(lookupBranch|branchFromPulse|ContinueRefusal|PulseBranch|BranchLookup)\b/m;
    const withoutImports = (source: string): string => source.replace(/^import\s[^;]*;/gms, '');
    const offenders = sources(path.join(PACKAGES, 'board/src')).filter((file) => declares.test(withoutImports(read(file))));
    assert.deepEqual(offenders.map(rel), []);
  });
});
