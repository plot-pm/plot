// The path eval's results file, `evals/path-results.md`: its fall rule, its
// path skills, a reader of its row sets, the row set a release check reads
// after, and the basis on which to list the commits after a row set.
// `record.ts` writes the file and `release-check.ts` reads it.
import { spawnSync } from 'node:child_process';

/** The rule `record.ts` applies, quoted verbatim in the results file's header. */
export const FALL_RULE =
  'Each case runs three times. A case falls when its pass count is two runs or more below the previous row\'s rate times three. A falling case runs five times more, and the fall is confirmed when that pass count is also two runs or more below the previous rate times five. A confirmed fall opens one issue with the `ai-generated` label; a fall that the rerun does not confirm opens nothing. The script exits 0 in both cases, and no release reads a rate.';

/** The skills of the measured path, by directory under `skills/`. */
export const PATH_SKILLS = ['plot-init', 'plot-idea', 'plot-approve', 'plot-implement', 'plot-board'];

/** The results file's text up to its first row set. */
export const HEADER = `# Path eval pass rates

The committed record of \`node evals/path/record.ts\`, which runs every case in \`evals/path/\` and appends one row set per run. \`evals/path/README.md\` lists the cases and their readings.

**Fall rule:** ${FALL_RULE}

`;

/** One row: a case's pass count over its run count. A row with no runs reads 0 of 0. */
export type Row = { name: string; passed: number; runs: number };

/**
 * One row set: its ISO timestamp heading, its rows in file order, the commit
 * its first run measured where a `- Commit:` line names one, and the reason
 * where a `- Run: failed` line holds one.
 */
export type RowSet = { at: string; rows: Row[]; commit?: string; failed?: string };

const ROW_SET = /^## (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/;
const ROW = /^\| `([^`]+)` \| (?:(\d+)\/(\d+)|—) \|/;
const COMMIT = /^- Commit: ([0-9a-f]{7,40})\b/;
const FAILED = /^- Run: failed — (.+)$/;

/** The row sets of a results file's text, oldest first. */
export const readRowSets = (text: string): RowSet[] => {
  const sets: RowSet[] = [];
  for (const line of text.split('\n')) {
    const heading = ROW_SET.exec(line);
    if (heading) {
      sets.push({ at: heading[1] ?? '', rows: [] });
      continue;
    }
    const set = sets.at(-1);
    if (set === undefined) continue;
    const commit = COMMIT.exec(line);
    if (commit) set.commit = commit[1];
    const failed = FAILED.exec(line);
    if (failed) set.failed = failed[1];
    const row = ROW.exec(line);
    if (row) set.rows.push({ name: row[1] ?? '', passed: Number(row[2] ?? 0), runs: Number(row[3] ?? 0) });
  }
  return sets;
};

/**
 * The newest row that names `name` and can be a baseline, with the timestamp
 * and commit of its row set. It skips a row with no runs and every row of a
 * row set whose run failed.
 */
export const previousRow = (sets: RowSet[], name: string) => {
  for (const set of [...sets].reverse()) {
    if (set.failed !== undefined) continue;
    const row = set.rows.find((r) => r.name === name && r.runs > 0);
    if (row) return { ...row, at: set.at, commit: set.commit };
  }
  return undefined;
};

/**
 * Why a row set is no baseline for the changes after it: `run failed` where a
 * `- Run: failed` line holds a reason, `no case measured` where no row has
 * runs, and undefined where it is a baseline.
 */
export const noBaseline = (set: RowSet): 'run failed' | 'no case measured' | undefined => {
  if (set.failed !== undefined) return 'run failed';
  if (!set.rows.some((r) => r.runs > 0)) return 'no case measured';
  return undefined;
};

/**
 * The newest row set that has no `failed` reason and at least one row with
 * runs, or undefined where no row set is one. The rule is per row set: a row
 * set where one case ran is a baseline for every path skill.
 */
export const lastBaseline = (sets: RowSet[]): RowSet | undefined => [...sets].reverse().find((set) => noBaseline(set) === undefined);

/** How a reader lists the changes after a row set: a commit range, or commit dates with the reason. */
export type ChangeBasis = { range: string } | { dates: string; reason: string } | { error: string };

/**
 * The basis on which to list the commits after a row set taken at `at` that
 * names `commit`. It answers `range` where the clone holds the commit and
 * `HEAD` reaches it, `dates` with the reason where not, and `error` where a git
 * call fails for another reason.
 */
export const changeBasis = (repo: string, at: string, commit: string | undefined): ChangeBasis => {
  if (commit === undefined) return { dates: at, reason: 'names no commit' };
  const held = spawnSync('git', ['-C', repo, 'cat-file', '-e', `${commit}^{commit}`], { encoding: 'utf8' });
  if (held.status !== 0) return { dates: at, reason: `names commit ${commit}, which is not in this clone` };
  // plot-ancestry: evidence — the answer only chooses the reading: a range from
  //   the commit named by hash, or the date read where HEAD does not reach it.
  //   The listed commits decide, and a squashed branch falls back to dates.
  const reached = spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', commit, 'HEAD'], { encoding: 'utf8' });
  if (reached.status === 0) return { range: `${commit}..HEAD` };
  if (reached.status === 1) return { dates: at, reason: `names commit ${commit}, which is not reached from HEAD` };
  return { error: `git merge-base failed for ${commit}: ${reached.stderr.trim()}` };
};

/** True where `passed` of `runs` is two runs or more below `rate` times `runs`. */
export const fell = (passed: number, runs: number, rate: number) => runs * rate - passed >= 2 - 1e-9;
