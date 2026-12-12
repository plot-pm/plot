import { bitbucketReview } from '../../rules/bitbucket-pr-reading.ts';
import { MAIN_HOLD_STATUS_CONTEXT } from '../../rules/main-hold-status.ts';
import { rotateLookups, SHA_LOOKUPS_PER_PASS, type PrRowHead } from '../../rules/sha-lookups.ts';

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

/** The `plot/review` fields of a PR row, in the words the GitHub rollup arm of `pr-list` uses. */
export interface ReviewFields {
  /** The head's `plot/review` state; `absent` where the head carries none. */
  plotReview: 'success' | 'failure' | 'pending' | 'error' | 'absent';
  /** The commit the status sits on: the head the statuses were read for. Absent where `plotReview` is `absent`. */
  plotReviewSha?: string;
  /** The status's last write. Absent where `plotReview` is `absent`. */
  plotReviewAt?: string;
}

/** The fields a PR row takes from a head commit's statuses read in full. */
export type StatusRowFields = StatusChecks & ReviewFields & {
  /** The CI colour: `checks` without the `plot/review` and `plot/main` statuses, as GitHub's `ci_checks_of`. */
  ciChecks: StatusChecks['checks'];
};

/** The context `plot-bitbucket-commit-status.mjs` writes the review to; it is not a build. */
export const REVIEW_KEY = 'plot/review';

const stamp = (s: BuildStatus): string => s.updated_on ?? s.created_on ?? '';

/** The check of a head commit from its build statuses, the `excluded` keys left out; see `foldStatuses`. */
const foldExcluding = (statuses: readonly BuildStatus[], sha: string, excluded: readonly string[]): StatusChecks => {
  const current = new Map<string, BuildStatus>();
  for (const s of statuses) {
    const key = s.key ?? '';
    if (excluded.includes(key)) continue;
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
export const foldStatuses = (statuses: readonly BuildStatus[], sha: string): StatusChecks =>
  foldExcluding(statuses, sha, [REVIEW_KEY]);

/**
 * The `plot/review` fields of a head commit, from its build statuses.
 *
 * The newest `plot/review` status counts, in the words `pr-review` maps it to
 * (`bitbucketReview`): `SUCCESSFUL` is `success`, `FAILED` `failure`,
 * `INPROGRESS` `pending`, `STOPPED` `error`. A head with none, or with a state
 * that has no mapping, reads `absent`. The statuses are read for the head, so a
 * review on an older commit is never the head's.
 *
 * @param statuses - the head commit's build statuses, in any order.
 * @param sha - the head commit the statuses were read for.
 * @returns `plotReview`, with `plotReviewSha` and `plotReviewAt` where it is not `absent`.
 */
export const reviewOfStatuses = (statuses: readonly BuildStatus[], sha: string): ReviewFields => {
  const newestFirst = statuses.filter((s) => s.key === REVIEW_KEY).sort((a, b) => stamp(b).localeCompare(stamp(a)));
  const review = bitbucketReview(sha, newestFirst, []);
  if (review.state === 'absent') return { plotReview: 'absent' };
  return { plotReview: review.state as ReviewFields['plotReview'], plotReviewSha: sha, plotReviewAt: review.time };
};

/**
 * Every field a PR row takes from its head commit's statuses: `foldStatuses`,
 * `ciChecks` and `reviewOfStatuses`, from the one read.
 *
 * @param statuses - the head commit's build statuses, in any order.
 * @param sha - the head commit the statuses were read for.
 * @returns the row's check, CI and review fields.
 */
export const statusRowFields = (statuses: readonly BuildStatus[], sha: string): StatusRowFields => ({
  ...foldStatuses(statuses, sha),
  ciChecks: foldExcluding(statuses, sha, [REVIEW_KEY, MAIN_HOLD_STATUS_CONTEXT]).checks,
  ...reviewOfStatuses(statuses, sha),
});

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
 * A row `rowsToRead` named whose answer is an array reads `statusRowFields`. A
 * named row with no answer reads `unknown` with `checksLookup: 'broken'`. A
 * row with a head sha past the cap reads `unknown` with `checksLookup:
 * 'skipped'`. A row with no head sha reads `unknown` with no `checksLookup`.
 * Only a row read in full carries `ciChecks` and `plotReview`: a row with
 * neither was not asked.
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
): Record<string, StatusChecks | StatusRowFields> => {
  const named = new Map(rowsToRead(rows, bound).map((r) => [r.branch, r.sha]));
  const unknown = (checksLookup?: 'skipped' | 'broken'): StatusChecks => ({
    checks: 'unknown', checksSha: '', failing_checks: [], ...(checksLookup ? { checksLookup } : {}),
  });
  return Object.fromEntries(rows.map((row) => {
    const sha = named.get(row.headRefName);
    const answer = answers[row.headRefName];
    if (sha === undefined) return [row.headRefName, unknown((row.headRefOid ?? '') === '' ? undefined : 'skipped')];
    return [row.headRefName, answer === undefined ? unknown('broken') : statusRowFields(answer, sha)];
  }));
};

/** An OPEN row with the CI system's checks already bound, as the Jenkins arm answers it. */
export interface CheckedRowHead extends PrRowHead {
  /** The row's `checks` word. */
  checks?: string;
  /** The commit `checks` was bound to, or `''`. */
  checksSha?: string;
}

/**
 * The OPEN rows one Jenkins-arm pass reads statuses for, `plot/review` only.
 *
 * Where Jenkins answers the checks, no build status is read for them, so the
 * review costs a read of its own. Only a row whose `checks` is `green` and
 * bound to its head is named: a review starts on a green head and a merge
 * waits for one, so no other row's review is acted on. At most `limit`, in
 * `rowsToRead`'s rotation order.
 *
 * @param rows - the host's OPEN PR rows, with their bound checks.
 * @param bound - each branch's checksSha as the caller's index last stored it.
 * @param limit - the most rows to return.
 * @returns one entry per row to read.
 */
export const reviewRowsToRead = (
  rows: readonly CheckedRowHead[],
  bound: Readonly<Record<string, string>> = {},
  limit: number = SHA_LOOKUPS_PER_PASS,
): Array<{ branch: string; sha: string }> =>
  rowsToRead(rows.filter((row) => row.checks === 'green' && (row.checksSha ?? '') !== '' && row.checksSha === row.headRefOid), bound, limit);

/**
 * The `plot/review` fields of the rows `reviewRowsToRead` named, from the
 * statuses read this pass. A row not named, or whose read failed, is left out:
 * it was not asked, and carries no `plotReview`.
 *
 * @param rows - the host's OPEN PR rows, with their bound checks.
 * @param bound - each branch's checksSha as the caller's index last stored it.
 * @param answers - the statuses read, keyed by branch; a failed read is absent.
 * @returns the review fields keyed by branch.
 */
export const bindReviewRows = (
  rows: readonly CheckedRowHead[],
  bound: Readonly<Record<string, string>>,
  answers: Readonly<Record<string, readonly BuildStatus[]>>,
): Record<string, ReviewFields> =>
  Object.fromEntries(reviewRowsToRead(rows, bound).flatMap(({ branch, sha }) => {
    const answer = answers[branch];
    return answer === undefined ? [] : [[branch, reviewOfStatuses(answer, sha)]];
  }));
