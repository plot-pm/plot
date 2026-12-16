// The domain's two barrels, packages/domain/src/index.ts and
// packages/domain/src/workflows/index.ts, export no name from a file in the
// move set of scripts/planning-core-removals.txt. A barrel that re-exports a
// sub-barrel is followed into it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { matcher, parseManifest } from '../../scripts/planning-core.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const manifest = parseManifest(readFileSync(path.join(root, 'scripts/planning-core-removals.txt'), 'utf8'));

const inMoveSet = (file: string): boolean => {
  if (manifest.groups.some((g) => g.adds.includes(file))) return true;
  if (manifest.keeps.some((k) => matcher(k)(file))) return false;
  return manifest.groups.some((g) => g.rows.some((r) => r.globs.some((glob) => matcher(glob)(file))));
};

const reExports = (file: string): string[] =>
  [...readFileSync(path.join(root, file), 'utf8').matchAll(/^export\b[^;]*?\bfrom\s+'(\.[^']+)'/gms)].map((m) =>
    path.posix.join(path.posix.dirname(file), m[1]),
  );

const removedExports = (barrel: string, seen = new Set<string>()): string[] => {
  if (seen.has(barrel)) return [];
  seen.add(barrel);
  return reExports(barrel).flatMap((target) => [
    ...(inMoveSet(target) ? [`${barrel} -> ${target}`] : []),
    ...(path.posix.basename(target) === 'index.ts' ? removedExports(target, seen) : []),
  ]);
};

for (const barrel of ['packages/domain/src/index.ts', 'packages/domain/src/workflows/index.ts']) {
  test(`${barrel} exports no name from a file in the move set`, () => {
    assert.ok(reExports(barrel).length > 0, `${barrel} re-exports nothing; the reader is broken`);
    assert.deepEqual(removedExports(barrel), []);
  });
}

test('the move-set reader places a removed domain file in the set and a kept one outside it', () => {
  assert.equal(inMoveSet('packages/domain/src/workflows/reconcile-estate.ts'), true);
  assert.equal(inMoveSet('packages/domain/src/workflows/reconcile.ts'), false);
});
