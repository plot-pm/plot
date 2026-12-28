// Names each path skill whose `SKILL.md` changed after the baseline row set of
// `evals/path-results.md`, so the person who runs a release knows to run
// `node evals/path/record.ts` first.
//
//   node evals/path/release-check.ts [--results <file>] [--repo <dir>]
//
// The baseline row set is the newest one with no `- Run: failed` line and at
// least one case measured (`lastBaseline` in `lib/results.ts`). It prints one
// line per newer row set it skips, with the reason, and reads every commit
// where no row set is a baseline. It prints one line per changed skill and
// nothing where no path skill changed. Where the baseline row set names the
// commit its first run measured, it reads the commits in `<commit>..HEAD`,
// whatever their dates. Where the row set names no commit, or names one the
// clone does not hold or `HEAD` does not reach, it prints one line with the
// reason and compares commit dates with the row set's timestamp. It reads no
// rate. It exits 0 in every such case, and 2 where the history cannot be read.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PATH_SKILLS, changeBasis, lastBaseline, noBaseline, readRowSets } from './lib/results.ts';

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
const last = lastBaseline(sets);
const readFrom = last === undefined ? 'read changes from the start of history' : `read changes after ${last.at}`;
for (const set of sets.slice(last === undefined ? 0 : sets.indexOf(last) + 1)) {
  console.log(`plot-path-release-check: the row set ${set.at} is no baseline (${noBaseline(set)}); ${readFrom}`);
}
const basis = last === undefined ? undefined : changeBasis(repo, last.at, last.commit);
if (basis !== undefined && 'error' in basis) {
  console.error(`plot-path-release-check: ${basis.error}`);
  process.exit(2);
}
if (basis !== undefined && 'dates' in basis) console.log(`plot-path-release-check: the baseline row set ${basis.dates} ${basis.reason}; compared commit dates`);
const range = basis !== undefined && 'range' in basis ? basis.range : undefined;
const lastMs = last === undefined ? Number.NEGATIVE_INFINITY : Date.parse(last.at);

for (const skill of PATH_SKILLS) {
  const file = `skills/${skill}/SKILL.md`;
  const log = spawnSync('git', ['-C', repo, 'log', '--format=%h %cI', range ?? 'HEAD', '--', file], { encoding: 'utf8' });
  if (log.status !== 0) {
    console.error(`plot-path-release-check: git log failed for ${file}: ${log.stderr.trim()}`);
    process.exit(2);
  }
  const lines = log.stdout.split('\n').filter(Boolean).map((l) => l.split(' '));
  const after = range === undefined ? lines.filter(([, date]) => Date.parse(date ?? '') > lastMs) : lines;
  if (after.length === 0) continue;
  const [hash, date] = after[0] ?? [];
  const since = last === undefined ? 'no row set' : `the baseline row set ${last.at}${range === undefined ? '' : ` (commit ${last.commit})`}`;
  console.log(`${skill}: ${file} changed in ${after.length} commit(s) after ${since}, newest ${hash} ${date}; run node evals/path/record.ts`);
}
