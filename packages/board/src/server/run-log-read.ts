import path from 'node:path';
import { RUN_LOG_HOME_ENV, runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog, RunLogLine } from '@plot-pm/domain/ports/run-log';
import { nobodyHolds } from '@plot-pm/domain/rules/nobody-holds';
import { commonGitDir } from '@plot-pm/fleet/shared/agent-log';
import type { AgentRow } from '../contract/schema.ts';
import { fileStatKey, statCache, type StatCache } from './stat-cache.ts';

/**
 * The path of a repository's `run-log.tsv`, as `runLogFile` places it: the
 * `PLOT_RUN_LOG_HOME` directory where set, else `.plot/state/` under the common git dir.
 *
 * @param repoRoot - the repository.
 * @param env - the environment; `process.env` when omitted.
 * @returns the path, or `null` where no common git dir is found.
 */
export const runLogPathOf = (repoRoot: string, env: Record<string, string | undefined> = process.env): string | null => {
  const home = env[RUN_LOG_HOME_ENV];
  if (home !== undefined && home !== '') return path.join(home, 'run-log.tsv');
  const common = commonGitDir(repoRoot);
  return common === undefined ? null : path.join(common, '.plot', 'state', 'run-log.tsv');
};

/**
 * The run log's lines, read through the port and again only where one stat of the file shows a new size or
 * modification time.
 *
 * @param statKey - one stat of the file.
 * @param log - the run log port.
 * @returns the cache; its value is `null` where the read failed, and a failed read is not held.
 */
export const runLogCache = (statKey: () => Promise<string | null>, log: RunLog): StatCache<readonly RunLogLine[] | null> =>
  statCache(statKey, async () => {
    const read = await log.read();
    return read.ok ? { ok: true, value: read.value } : { ok: false, value: null };
  });

const runLogs = new Map<string, StatCache<readonly RunLogLine[] | null>>();

/**
 * This board's run-log lines, from the process-wide cache keyed by `repoRoot`.
 *
 * @param repoRoot - the repository.
 * @returns the lines, or `null` where the log could not be read.
 */
export const runLogLinesFor = (repoRoot: string): Promise<readonly RunLogLine[] | null> => {
  let cache = runLogs.get(repoRoot);
  if (cache === undefined) {
    cache = runLogCache(async () => {
      const where = runLogPathOf(repoRoot);
      return where === null ? null : fileStatKey(where);
    }, runLogFile({ cwd: repoRoot }));
    runLogs.set(repoRoot, cache);
  }
  return cache.get();
};

/**
 * Marks each open-PR row with the `nobody` run-log line that holds on its head, as `nobodyHolds` answers.
 *
 * A row with no open PR, and every row where `lines` is `null`, is returned unchanged, so the field stays absent
 * where the log was not read.
 *
 * @param rows - the derived rows.
 * @param lines - the run log's lines; `null` where the read failed.
 * @returns the rows, with `nobody` set on each open-PR row whose head a `nobody` line holds.
 */
export const withNobody = (rows: readonly AgentRow[], lines: readonly RunLogLine[] | null): AgentRow[] =>
  rows.map((row) => {
    if (lines === null || row.pr === null || row.state === 'merged' || row.pr.state === 'closed' || row.pr.open === false) return row;
    const hold = nobodyHolds({ headSha: row.pr.headSha ?? '', open: true, branch: row.branch }, lines);
    return hold === undefined ? row : { ...row, nobody: hold };
  });
