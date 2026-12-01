import { rotateLookups, SHA_LOOKUPS_PER_PASS, type PrRowHead } from './jenkins-pr-checks.js';

/** A Bitbucket commit build status, reduced to the fields the fold reads. */
export interface BuildStatus {
  /** The status's context; one current status per key. */
  key?: string;
  /** `SUCCESSFUL`, `FAILED`, `INPROGRESS` or `STOPPED`. */
  state?: string;
  /** ISO timestamp of the status's creation. */
  created_on?: string;
  /** ISO timestamp of the status's last write, or absent. */
  updated_on?: string;
}

/** The check fields a Bitbucket PR row takes from its head commit's build statuses. */
export interface StatusChecks {
  /** The PR row's `checks` word. */
  checks: 'green' | 'pending' | 'failing' | 'unknown';
  /** The head commit the statuses were read for, or `''` where the commit carries no build status. */
  checksSha: string;
  /** The keys of the failing build statuses. */
  failing_checks: string[];
  /** `skipped` for a row past the cap, `broken` for a row whose read failed. */
  checksLookup?: 'skipped' | 'broken';
}

/** The context `plot-bitbucket-commit-status.mjs` writes the review to; it is not a build. */
export const REVIEW_KEY = 'plot/review';

const stamp = (s: BuildStatus): string => s.updated_on ?? s.created_on ?? '';

/**
 * The check of a head commit, folded from its build statuses.
 *
 * The newest status of each key counts and older ones do not. The
 * `plot/review` key is excluded. Any `FAILED` is `failing`; else any
 * `INPROGRESS` is `pending`; else every status `SUCCESSFUL` is `green`. A
 * `STOPPED` status with no `FAILED` or `INPROGRESS` beside it is `unknown`,
 * because the row's `checks` has no `cancelled`. A commit with no build status
 * is `unknown` with `checksSha: ''`.
 *
 * @param statuses - the commit's build statuses, in any order.
 * @param sha - the head commit the statuses were read for.
 * @returns the row's check fields.
 */
export const foldStatuses = (statuses: readonly BuildStatus[], sha: string): StatusChecks => {
  const current = new Map<string, BuildStatus>();
  for (const s of statuses) {
    const key = s.key ?? '';
    if (key === REVIEW_KEY) continue;
    const held = current.get(key);
    if (held === undefined || stamp(s) > stamp(held)) current.set(key, s);
  }
  const states = [...current.values()];
  if (states.length === 0) return { checks: 'unknown', checksSha: '', failing_checks: [] };
  const failing = [...current].filter(([, s]) => s.state === 'FAILED').map(([key]) => key);
  const checks = failing.length > 0 ? 'failing'
    : states.some((s) => s.state === 'INPROGRESS') ? 'pending'
      : states.every((s) => s.state === 'SUCCESSFUL') ? 'green'
        : 'unknown';
  return { checks, checksSha: sha, failing_checks: failing };
};

/**
 * The OPEN rows one pass reads build statuses for.
 *
 * Every row with a head sha needs a lookup, so the cap applies to all of them,
 * in `rowsToBind`'s rotation order.
 *
 * @param rows - the host's OPEN PR rows.
 * @param bound - each branch's checksSha as the caller's index last stored it.
 * @param limit - the most rows to return.
 * @returns one entry per row to read.
 */
export const rowsToRead = (
  rows: readonly PrRowHead[],
  bound: Readonly<Record<string, string>> = {},
  limit: number = SHA_LOOKUPS_PER_PASS,
): Array<{ branch: string; sha: string }> =>
  rotateLookups(rows, () => true, limit, bound).map(({ branch, sha }) => ({ branch, sha }));

/**
 * The check fields of every OPEN row, from the statuses read this pass.
 *
 * A row `rowsToRead` named whose answer is an array reads `foldStatuses`. A
 * named row with no answer reads `unknown` with `checksLookup: 'broken'`. A
 * row with a head sha past the cap reads `unknown` with `checksLookup:
 * 'skipped'`. A row with no head sha reads `unknown` with no `checksLookup`.
 *
 * @param rows - the host's OPEN PR rows.
 * @param bound - each branch's checksSha as the caller's index last stored it.
 * @param answers - the statuses read, keyed by branch; a failed read is absent.
 * @returns the check fields keyed by branch.
 */
export const bindStatusRows = (
  rows: readonly PrRowHead[],
  bound: Readonly<Record<string, string>>,
  answers: Readonly<Record<string, readonly BuildStatus[]>>,
): Record<string, StatusChecks> => {
  const named = new Map(rowsToRead(rows, bound).map((r) => [r.branch, r.sha]));
  const unknown = (checksLookup?: 'skipped' | 'broken'): StatusChecks => ({
    checks: 'unknown', checksSha: '', failing_checks: [], ...(checksLookup ? { checksLookup } : {}),
  });
  return Object.fromEntries(rows.map((row) => {
    const sha = named.get(row.headRefName);
    const answer = answers[row.headRefName];
    if (sha === undefined) return [row.headRefName, unknown((row.headRefOid ?? '') === '' ? undefined : 'skipped')];
    return [row.headRefName, answer === undefined ? unknown('broken') : foldStatuses(answer, sha)];
  }));
};
