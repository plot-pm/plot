// Measures coverage for the changed pure-side files of this package only, so a
// local check fails where CI's 100% threshold fails.
//
// Usage, from the package directory: node scripts/coverage-of-changed.ts <path>...
// Each path is a changed file, absolute or relative to the package directory.
// The helper keeps the existing `.ts` files under `src/`, drops `src/index.ts`
// and every `src/adapters/` file, and runs `vitest related --run --coverage`
// with one `--coverage.include=<path>` per kept file. It exits with vitest's
// exit code, or 0 where it measures no file.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Why a changed path is not measured, or `null` where it is. */
export const skipReason = (rel: string, exists: boolean): string | null => {
  if (!rel.startsWith('src/')) return 'outside src/';
  if (!rel.endsWith('.ts')) return 'not a .ts file';
  if (rel === 'src/index.ts') return 'the barrel CI excludes';
  if (rel.startsWith('src/adapters/')) return 'an adapter, whose floors CI measures';
  if (!exists) return 'deleted';
  return null;
};

/** The vitest arguments for the measured files. */
export const vitestArgs = (files: readonly string[]): string[] => [
  'related',
  '--run',
  '--passWithNoTests',
  '--coverage',
  ...files.map((file) => `--coverage.include=${file}`),
  ...files,
];

const main = (): number => {
  const root = process.cwd();
  const kept: string[] = [];
  const skipped: string[] = [];
  for (const arg of process.argv.slice(2)) {
    const rel = relative(root, isAbsolute(arg) ? arg : resolve(root, arg)).split(sep).join('/');
    const path = join(root, rel);
    const reason = skipReason(rel, existsSync(path) && statSync(path).isFile());
    if (reason) skipped.push(`${rel} (${reason})`);
    else if (!kept.includes(rel)) kept.push(rel);
  }
  if (kept.length === 0) {
    console.log(`coverage-of-changed: measures no file: ${skipped.length ? skipped.join(', ') : 'no path given'}`);
    return 0;
  }
  console.log(`coverage-of-changed: measures ${kept.join(' ')}`);
  const vitest = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'vitest', 'vitest.mjs');
  const run = spawnSync(process.execPath, [vitest, ...vitestArgs(kept)], { cwd: root, stdio: 'inherit' });
  if (run.error) {
    console.error(`coverage-of-changed: vitest did not start: ${run.error.message}`);
    return 1;
  }
  return run.status ?? 1;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
