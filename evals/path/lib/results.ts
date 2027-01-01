// The path eval's cost ceiling per run, and its results file,
// `evals/path-results.md`: its fall rule, its path skills, the path skill each
// case runs, a reader of its row sets, each skill's baseline row set, and the
// basis on which to list the commits after a row set.
// `record.ts` writes the file and `release-check.ts` reads it.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** The cost ceiling per run of one case, in USD, that `evals/path/README.md` derives from the highest measured run. */
export const USD_PER_RUN = 1;

/** The default `--max-cost-usd` of `run.ts`: `USD_PER_RUN` per run of each selected case, counting at least one case. */
export const defaultCeiling = (runs: number, cases: number) => USD_PER_RUN * runs * Math.max(cases, 1);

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
 * The path skill each case under `evalDir` runs, by case name in name order:
 * the first `/plot-<name>` token of the `execution.prompt` value in
 * `<case>/case.yaml` where `PATH_SKILLS` names `plot-<name>`, or undefined
 * where the prompt names none. It reads only the `prompt:` key at the first
 * indent under `execution:`, its value bare or in double quotes, and ignores
 * every other key. A directory with no `case.yaml` is no case.
 */
export const caseSkills = (evalDir: string): Map<string, string | undefined> => {
  const map = new Map<string, string | undefined>();
  const names = fs.existsSync(evalDir) ? fs.readdirSync(evalDir).filter((d) => fs.existsSync(path.join(evalDir, d, 'case.yaml'))).sort() : [];
  for (const name of names) map.set(name, promptSkill(executionPrompt(fs.readFileSync(path.join(evalDir, name, 'case.yaml'), 'utf8'))));
  return map;
};

/** The `execution.prompt` value of a `case.yaml` text, unquoted, or undefined where it holds none. */
const executionPrompt = (text: string): string | undefined => {
  const lines = text.split('\n');
  const start = lines.indexOf('execution:');
  if (start < 0) return undefined;
  let indent: string | undefined;
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '') continue;
    const lead = /^ */.exec(line)?.[0] ?? '';
    if (lead === '') return undefined;
    indent ??= lead;
    if (lead !== indent) continue;
    const prompt = /^prompt:\s*(.*)$/.exec(line.slice(lead.length));
    if (prompt) {
      const value = (prompt[1] ?? '').trim();
      return /^"(.*)"$/.exec(value)?.[1] ?? value;
    }
  }
  return undefined;
};

/** The first `plot-<name>` in `PATH_SKILLS` that `prompt` names as `/plot-<name>`. */
const promptSkill = (prompt: string | undefined): string | undefined =>
  [...(prompt ?? '').matchAll(/(?:^|\s)\/(plot-[a-z0-9-]+)/g)].map((m) => m[1] ?? '').find((skill) => PATH_SKILLS.includes(skill));

/**
 * Why a row set cannot be a baseline: `run failed` where a `- Run: failed`
 * line holds a reason, `no case measured` where no row has runs, `no path
 * skill measured` where every row with runs names a case that `cases` maps to
 * no path skill, and undefined where the row set is a valid measurement,
 * whether or not a newer row set replaces it as a skill's baseline.
 */
export const noBaseline = (set: RowSet, cases: Map<string, string | undefined>): 'run failed' | 'no case measured' | 'no path skill measured' | undefined => {
  if (set.failed !== undefined) return 'run failed';
  const measured = set.rows.filter((r) => r.runs > 0);
  if (measured.length === 0) return 'no case measured';
  if (!measured.some((r) => cases.get(r.name) !== undefined)) return 'no path skill measured';
  return undefined;
};

/**
 * A path skill's baseline: the newest row set that has no `failed` reason and
 * a row with runs for one of `cases`, the cases that run the skill, or
 * undefined where no row set is one.
 */
export const skillBaseline = (sets: RowSet[], cases: string[]): RowSet | undefined =>
  [...sets].reverse().find((set) => set.failed === undefined && set.rows.some((r) => r.runs > 0 && cases.includes(r.name)));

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
