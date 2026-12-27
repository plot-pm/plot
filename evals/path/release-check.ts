// Names each path skill whose `SKILL.md` changed after the last row set of
// `evals/path-results.md`, so the person who runs a release knows to run
// `node evals/path/record.ts` first.
//
//   node evals/path/release-check.ts [--results <file>] [--repo <dir>]
//
// It prints one line per changed skill and nothing where no path skill
// changed. It reads the commit dates of `HEAD`'s history, and no rate. It
// exits 0 in both cases, and 2 where the history cannot be read.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PATH_SKILLS, readRowSets } from './lib/results.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const flag = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] ?? fallback : fallback;
};

if (process.argv.includes('--help')) {
  console.log('usage: node evals/path/release-check.ts [--results <file>] [--repo <dir>]');
  process.exit(0);
}

const repo = path.resolve(flag('--repo', path.resolve(here, '..', '..')));
const resultsFile = path.resolve(flag('--results', path.join(repo, 'evals', 'path-results.md')));
const sets = fs.existsSync(resultsFile) ? readRowSets(fs.readFileSync(resultsFile, 'utf8')) : [];
const last = sets.at(-1)?.at;
const lastMs = last === undefined ? Number.NEGATIVE_INFINITY : Date.parse(last);

for (const skill of PATH_SKILLS) {
  const file = `skills/${skill}/SKILL.md`;
  const log = spawnSync('git', ['-C', repo, 'log', '--format=%h %cI', 'HEAD', '--', file], { encoding: 'utf8' });
  if (log.status !== 0) {
    console.error(`plot-path-release-check: git log failed for ${file}: ${log.stderr.trim()}`);
    process.exit(2);
  }
  const after = log.stdout.split('\n').filter(Boolean).map((l) => l.split(' ')).filter(([, date]) => Date.parse(date ?? '') > lastMs);
  if (after.length === 0) continue;
  const [hash, date] = after[0] ?? [];
  console.log(`${skill}: ${file} changed in ${after.length} commit(s) after ${last === undefined ? 'no row set' : `the last row set ${last}`}, newest ${hash} ${date}; run node evals/path/record.ts`);
}
