import fs from 'node:fs';

import { reviewRoutes, reviewVerdict, type FindingRoute, type ReviewCounts } from '@plot-pm/domain/rules/review-verdict';
import { encodeRouteOutcome, routeOutcome, type Route, type RouteSeverity } from '@plot-pm/domain/rules/route-outcome';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { RunLogLine } from '@plot-pm/domain/ports/run-log';
import { prIndexFile } from '@plot-pm/domain/adapters';
import { reviewVerdictPath } from './auto-fixer.ts';
import { hostOf, planNameOf, runLogOf, type ActOptions } from './action-log.ts';

/** How long after its merge a MERGED row still gets its route lines: 24 hours. */
export const ROUTE_LINES_MERGED_MS = 24 * 60 * 60 * 1000;

/** What the route-line pass reads through; a test replaces it. */
export interface RouteLinesWorld {
  /** Reads a review verdict file; `null` for a file that is absent or cannot be read. */
  readonly readVerdictFile: (file: string) => string | null;
}

/** What one route-line pass came to. */
export interface RouteLinesResult {
  /** The lines appended. */
  readonly appended: number;
  /** The rows whose `Findings:` line `reviewVerdict` refused, as `<pr>:<head>`; they get no line. */
  readonly refused: readonly string[];
}

/** The index key of a reviewer line: `<pr>:<head>:<key>`, with `unrouted` for the key-free `unrouted` line. */
const lineKey = (pr: string, head: string, key: string): string => `${pr}:${head}:${key}`;

/** The run-log route word of a reviewer's route: the reviewer's `ticket` is written `same-sprint`. */
const routeWord = (route: FindingRoute): Route => (route === 'ticket' ? 'same-sprint' : route);

/** The highest severity the counts name, or `null` where they count no finding. */
const worstOf = (counts: ReviewCounts): RouteSeverity | null =>
  counts.high > 0 ? 'HIGH' : counts.medium > 0 ? 'MEDIUM' : counts.low > 0 ? 'LOW' : null;

/**
 * The rows that get route lines: every OPEN row, and every MERGED row whose
 * `mergedAt` lies no more than {@link ROUTE_LINES_MERGED_MS} before `now`;
 * each with a head, once per PR and head.
 *
 * @param rows - the PR index's rows.
 * @param now - epoch milliseconds of the pass.
 * @returns the rows, in index order.
 */
export const routeLineRows = (rows: readonly PrIndexRow[], now: number): PrIndexRow[] => {
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (row.headSha === undefined || row.headSha === '') return false;
    if (row.state === 'MERGED') {
      const at = row.mergedAt === undefined ? Number.NaN : Date.parse(row.mergedAt);
      if (!Number.isFinite(at) || now - at > ROUTE_LINES_MERGED_MS) return false;
    } else if (row.state !== 'OPEN') {
      return false;
    }
    const key = `${row.number}:${row.headSha}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * The reviewer `route` lines a run log already holds, as `<pr>:<head>:<key>`.
 *
 * A `by fixer` line is not the reviewer's and is not indexed. The key-free
 * `unrouted` line indexes as `<pr>:<head>:unrouted`.
 *
 * @param lines - the run log's lines.
 * @returns the index.
 */
export const reviewerRouteIndex = (lines: readonly RunLogLine[]): Set<string> => {
  const index = new Set<string>();
  for (const line of lines) {
    if (line.step !== 'route') continue;
    const decoded = routeOutcome(line.outcome);
    if (decoded.kind !== 'route' || decoded.source !== 'reviewer') continue;
    if (decoded.key !== undefined) index.add(lineKey(line.pr, line.head, decoded.key));
    else if (decoded.route === 'unrouted') index.add(lineKey(line.pr, line.head, 'unrouted'));
  }
  return index;
};

/**
 * The reviewer route outcomes one verdict owes, each with its index key.
 *
 * A routed verdict owes one line per finding key; a finding with no reason
 * reads `no reason given`. A verdict with no `Routes:` line owes one key-free
 * `unrouted <worst>: no-routes-line`, a refused one `unrouted <worst>:
 * routes-refused`. A verdict that counts no finding owes nothing.
 *
 * @param counts - the verdict's `Findings:` counts.
 * @param text - the verdict file's contents.
 * @returns the owed outcomes, in file order.
 */
const owedOf = (counts: ReviewCounts, text: string): { key: string; line: Parameters<typeof encodeRouteOutcome>[0] }[] => {
  const worst = worstOf(counts);
  if (worst === null) return [];
  const routes = reviewRoutes(text);
  if (routes.read !== 'routed') {
    const reason = routes.read === 'unrouted' ? 'no-routes-line' : 'routes-refused';
    return [{ key: 'unrouted', line: { route: 'unrouted', severity: worst, source: 'reviewer', reason } }];
  }
  return routes.findings.map((f) => ({
    key: f.key,
    line: { route: routeWord(f.route), severity: f.severity, key: f.key, source: 'reviewer', reason: f.reason === '' ? 'no reason given' : f.reason },
  }));
};

/**
 * Appends the reviewer `route` lines the rows' head verdicts owe.
 *
 * Takes the rows {@link routeLineRows} selects. For each one whose head has a
 * verdict file, reads the run log once per pass and appends one line per
 * finding key that has no reviewer line for that PR, head and key, and one
 * key-free `unrouted` line per PR and head where the verdict has no or a
 * refused `Routes:` line. Each line names the plan of the head branch, the
 * branch, the PR, the head and `now`. A verdict file that is absent or cannot
 * be read, and a verdict whose `Findings:` line `reviewVerdict` refuses, get no
 * line. A run log that cannot be read gets no line.
 *
 * @param rows - the PR index's rows.
 * @param opts - the repository, run log and plan lookup.
 * @param now - epoch milliseconds of the pass.
 * @param world - reads the verdict files.
 * @returns the count appended and the rows refused for their `Findings:` line.
 */
export const routeLinesTick = async (
  rows: readonly PrIndexRow[],
  opts: ActOptions,
  now: number,
  world: RouteLinesWorld = defaultRouteLinesWorld,
): Promise<RouteLinesResult> => {
  const log = runLogOf(opts);
  let index: Set<string> | null = null;
  let appended = 0;
  const refused: string[] = [];
  for (const row of routeLineRows(rows, now)) {
    const head = row.headSha!;
    const text = world.readVerdictFile(reviewVerdictPath(opts.repoRoot, row.number, head));
    if (text === null) continue;
    const verdict = reviewVerdict(text);
    if (verdict.read === 'refused') {
      refused.push(`${row.number}:${head}`);
      continue;
    }
    const owed = owedOf(verdict.counts, text);
    if (owed.length === 0) continue;
    if (index === null) {
      const read = await log.read();
      if (!read.ok) return { appended, refused };
      index = reviewerRouteIndex(read.value);
    }
    const pr = String(row.number);
    for (const { key, line } of owed) {
      const at = lineKey(pr, head, key);
      if (index.has(at)) continue;
      const outcome = encodeRouteOutcome(line);
      if (outcome.kind !== 'text') continue;
      const written = await log.append({
        plan: await planNameOf(opts, row.head),
        branch: row.head,
        pr,
        head,
        step: 'route',
        outcome: outcome.text,
        at: new Date(now).toISOString(),
      });
      if (!written.ok) return { appended, refused };
      index.add(at);
      appended += 1;
    }
  }
  return { appended, refused };
};

/**
 * Runs the route-line pass over the PR index's rows on the daemon's loop.
 *
 * @param opts - where the fleet acts.
 * @param now - epoch milliseconds.
 * @param world - reads the verdict files.
 * @returns the pass's result, or `null` where the host backend or the PR index cannot be read.
 */
export const runRouteLinesPass = async (
  opts: ActOptions,
  now: number = Date.now(),
  world: RouteLinesWorld = defaultRouteLinesWorld,
): Promise<RouteLinesResult | null> => {
  const backend = await hostOf(opts).backend();
  if (!backend.ok) return null;
  const store = await prIndexFile({ cwd: opts.repoRoot }).read(backend.value);
  if (!store.ok || store.value === null) return null;
  return routeLinesTick(store.value.rows, opts, now, world);
};

const readOrNull = (file: string): string | null => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

/** The real file reader. */
const defaultRouteLinesWorld: RouteLinesWorld = { readVerdictFile: readOrNull };
