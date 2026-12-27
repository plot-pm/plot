// The path eval's results file, `evals/path-results.md`: its fall rule, its
// path skills, and a reader of its row sets. `record.ts` writes the file and
// `release-check.ts` reads it.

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

/** One row: a case's pass count over its run count. */
export type Row = { name: string; passed: number; runs: number };

/** One row set: its ISO timestamp heading and its rows, in file order. */
export type RowSet = { at: string; rows: Row[] };

const ROW_SET = /^## (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/;
const ROW = /^\| `([^`]+)` \| (\d+)\/(\d+) \|/;

/** The row sets of a results file's text, oldest first. */
export const readRowSets = (text: string): RowSet[] => {
  const sets: RowSet[] = [];
  for (const line of text.split('\n')) {
    const heading = ROW_SET.exec(line);
    if (heading) {
      sets.push({ at: heading[1] ?? '', rows: [] });
      continue;
    }
    const row = ROW.exec(line);
    if (row && sets.length > 0) sets.at(-1)?.rows.push({ name: row[1] ?? '', passed: Number(row[2]), runs: Number(row[3]) });
  }
  return sets;
};

/** The newest row that names `name`, with the timestamp of its row set. */
export const previousRow = (sets: RowSet[], name: string) => {
  for (const set of [...sets].reverse()) {
    const row = set.rows.find((r) => r.name === name);
    if (row) return { ...row, at: set.at };
  }
  return undefined;
};

/** True where `passed` of `runs` is two runs or more below `rate` times `runs`. */
export const fell = (passed: number, runs: number, rate: number) => runs * rate - passed >= 2 - 1e-9;
