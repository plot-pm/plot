// Names each path skill whose `SKILL.md` changed after that skill's baseline
// row set in `evals/path-results.md`, so the person who runs a release knows to
// run `node evals/path/record.ts` first.
//
//   node evals/path/release-check.ts [--results <file>] [--repo <dir>]
//
// It reads the cases under `<repo>/evals/path` and maps each case to the path
// skill its `execution.prompt` names (`caseSkills` in `lib/results.ts`), and
// prints one line for a case whose prompt names no path skill. A skill's
// baseline row set is the newest one with no `- Run: failed` line and a row
// with runs for one of that skill's cases (`skillBaseline`). It prints one line
// with the reason for each row set that is no baseline because its run failed,
// it measured no case, or it measured no path skill (`noBaseline`): each such
// row set newer than the oldest skill baseline, or every such row set where a
// skill has no baseline. A valid row set that is no skill's baseline gets no
// line. It prints one line per changed skill, naming its baseline row
// set and the skill's cases that ran in it, and nothing where no path skill
// changed. A skill with no baseline reads every commit. Where a baseline row
// set names the commit its first run measured, it reads the commits in
// `<commit>..HEAD`, whatever their dates. Where the row set names no commit, or
// names one the clone does not hold or `HEAD` does not reach, it prints one
// line with the reason per baseline row set and compares commit dates with the
// row set's timestamp. It reads no rate. It exits 0 in every such case, and 2
// where the history cannot be read or `<repo>/evals/path` holds no `case.yaml`.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PATH_SKILLS, type RowSet, caseSkills, changeBasis, noBaseline, readRowSets, skillBaseline } from './lib/results.ts';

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
const evalDir = path.join(repo, 'evals', 'path');
const cases = caseSkills(evalDir);
if (cases.size === 0) {
  console.error(`plot-path-release-check: no case.yaml under ${evalDir}`);
  process.exit(2);
}
const sets = fs.existsSync(resultsFile) ? readRowSets(fs.readFileSync(resultsFile, 'utf8')) : [];

for (const [name, skill] of cases) {
  if (skill === undefined) console.log(`plot-path-release-check: the case ${name} names no path skill in its prompt; it measures no path skill`);
}

const skillCases = (skill: string) => [...cases].filter(([, s]) => s === skill).map(([name]) => name);
const baselines = new Map(PATH_SKILLS.map((skill) => [skill, skillBaseline(sets, skillCases(skill))]));
const found = [...baselines.values()].filter((set): set is RowSet => set !== undefined);
const skipFrom = found.length < PATH_SKILLS.length ? 0 : Math.min(...found.map((set) => sets.indexOf(set))) + 1;
for (const set of sets.slice(skipFrom)) {
  const reason = noBaseline(set, cases);
  if (reason !== undefined) console.log(`plot-path-release-check: the row set ${set.at} is no baseline (${reason})`);
}

const ranges = new Map<RowSet, string | undefined>();
for (const set of new Set(found)) {
  const basis = changeBasis(repo, set.at, set.commit);
  if ('error' in basis) {
    console.error(`plot-path-release-check: ${basis.error}`);
    process.exit(2);
  }
  if ('dates' in basis) console.log(`plot-path-release-check: the baseline row set ${basis.dates} ${basis.reason}; compared commit dates`);
  ranges.set(set, 'range' in basis ? basis.range : undefined);
}

for (const skill of PATH_SKILLS) {
  const file = `skills/${skill}/SKILL.md`;
  const base = baselines.get(skill);
  const range = base === undefined ? undefined : ranges.get(base);
  const log = spawnSync('git', ['-C', repo, 'log', '--format=%h %cI', range ?? 'HEAD', '--', file], { encoding: 'utf8' });
  if (log.status !== 0) {
    console.error(`plot-path-release-check: git log failed for ${file}: ${log.stderr.trim()}`);
    process.exit(2);
  }
  const lines = log.stdout.split('\n').filter(Boolean).map((l) => l.split(' '));
  const baseMs = base === undefined ? Number.NEGATIVE_INFINITY : Date.parse(base.at);
  const after = range === undefined ? lines.filter(([, date]) => Date.parse(date ?? '') > baseMs) : lines;
  if (after.length === 0) continue;
  const [hash, date] = after[0] ?? [];
  const ran = base === undefined ? [] : skillCases(skill).filter((name) => base.rows.some((r) => r.name === name && r.runs > 0));
  const since =
    base !== undefined
      ? `the baseline row set ${base.at}${range === undefined ? '' : ` (commit ${base.commit})`} for ${ran.join(', ')}`
      : sets.length > 0
        ? 'no baseline row set'
        : 'no row set';
  console.log(`${skill}: ${file} changed in ${after.length} commit(s) after ${since}, newest ${hash} ${date}; run node evals/path/record.ts`);
}
