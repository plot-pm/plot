/**
 * A Jenkins build as `plot-host.sh`'s sha-bound read reports it.
 */
export interface JenkinsShaRun {
  /** `in_progress` while the build runs, `completed` after. */
  status: string;
  /** Jenkins' raw `result` word, or `null` while the build runs. */
  conclusion: string | null;
  /** ISO timestamp of the build's start, or `''`. */
  startedAt: string;
}

/**
 * A PR row's check as bound to its head commit.
 */
export interface BoundChecks {
  /** The PR row's `checks` word. */
  checks: 'green' | 'pending' | 'failing' | 'unknown';
  /** The job path the word was read from. */
  job: string;
  /** The head commit of the build the word was read from, or `''` where no build ran it. */
  checksSha: string;
}

/**
 * A PR row of the host's list, reduced to what binding needs.
 */
export interface PrRowHead {
  /** The row's head branch. */
  headRefName: string;
  /** The row's head commit, or absent where the host reported none. */
  headRefOid?: string | null;
  /** The host's last-change stamp of the row, or absent. */
  updatedAt?: string | null;
}

/** How many rows one `pr-list` pass reads by sha, at most. */
export const SHA_LOOKUPS_PER_PASS = 5;

/**
 * The rows whose branch colour cannot settle the head's check.
 *
 * A branch colour carries no commit, so `green` and `failing` may belong to the
 * previous head. `none` and `pending` need no sha: nothing concluded, or a build
 * is already in flight. A row with no head sha cannot be bound.
 *
 * Each entry costs the caller one Jenkins lookup, so at most `limit` rows are
 * returned. A row past the limit is left out of the answer; the caller must
 * not read its branch colour as the head's check, because that is exactly the
 * ambiguity this rule exists to flag.
 *
 * **ROTATION.** `bound` is the caller's record of which branch already read
 * its CURRENT head — the PR index's stored `checksSha`, read-only. A row whose
 * branch is absent from `bound`, or whose head has moved past the sha `bound`
 * names, goes first; a row already bound to its current head goes last, since
 * asking it again would spend a lookup confirming what the caller already
 * knows. Within each group the most recently updated row goes first, so a
 * repository with no stale rows keeps today's order exactly. With more
 * ambiguous rows than `limit`, the never-bound and stale rows win the slots —
 * each pass clears some of them, so a repository with `n` such rows binds
 * every one within `ceil(n / limit)` passes rather than the same newest rows
 * every time.
 *
 * @param rows - the host's PR rows.
 * @param colours - the branch-colour map, keyed by branch, each entry carrying
 *   `checks` and `job`.
 * @param limit - the most rows to return.
 * @param bound - each branch's checksSha as the caller's index last stored it,
 *   or absent where the caller holds no index.
 * @returns one entry per row to read by sha, unbound and stale rows first.
 */
export const rowsToBind = (
  rows: readonly PrRowHead[],
  colours: Readonly<Record<string, { checks?: string; job?: string }>>,
  limit: number = SHA_LOOKUPS_PER_PASS,
  bound: Readonly<Record<string, string>> = {},
): Array<{ branch: string; sha: string; job: string }> =>
  rotateLookups(rows, (row) => {
    const entry = colours[row.headRefName];
    return entry?.checks === 'green' || entry?.checks === 'failing' ? entry.job ?? row.headRefName : null;
  }, limit, bound).map(({ branch, sha, pick }) => ({ branch, sha, job: pick }));

/**
 * The rows one pass reads by sha, in `rowsToBind`'s rotation order.
 *
 * A row with no head sha, or one `pick` answers `null` for, is left out. The
 * rest sort most recently updated first, then rows whose `bound` sha is not
 * their current head before rows already bound to it, and at most `limit` stay.
 *
 * @param rows - the host's PR rows.
 * @param pick - what the caller carries for a row that needs a lookup, or
 *   `null` for a row that needs none.
 * @param limit - the most rows to return.
 * @param bound - each branch's checksSha as the caller's index last stored it.
 * @returns one entry per row to read, with the branch, head sha and `pick`'s answer.
 */
export const rotateLookups = <T>(
  rows: readonly PrRowHead[],
  pick: (row: PrRowHead) => T | null,
  limit: number = SHA_LOOKUPS_PER_PASS,
  bound: Readonly<Record<string, string>> = {},
): Array<{ branch: string; sha: string; pick: T }> =>
  [...rows]
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
    .flatMap((row) => {
      const sha = row.headRefOid ?? '';
      const picked = sha === '' ? null : pick(row);
      return picked === null ? [] : [{ branch: row.headRefName, sha, pick: picked }];
    })
    .sort((a, b) => Number(bound[a.branch] === a.sha) - Number(bound[b.branch] === b.sha))
    .slice(0, limit);

/**
 * The check of a row's head commit, read from the builds Jenkins reported for it.
 *
 * `UNSTABLE` is failing. Every other word without a verdict — `ABORTED`,
 * `NOT_BUILT` — is `unknown`, because the PR row's `checks` has no `cancelled`.
 * An answer with no build of the commit is `unknown` and unbound: the colour
 * cannot bind to the head, and `pending` would hold the merge queue on a head
 * Jenkins may never report. A lookup that could not ask Jenkins is not an
 * answer, and returns `null`: the row gets no bound entry, and the caller
 * decides what it reads. GitHub's `pr-list` lets the branch colour stand;
 * Bitbucket's `pr-list` and `pr-state` read `checksLookup: 'broken'`.
 *
 * @param runs - builds of the commit, in any order, or `null` where the lookup
 *   could not ask.
 * @param job - the job path to report.
 * @param sha - the head commit the builds were read for.
 * @returns the bound check, or `null` where the lookup could not ask.
 */
export const bindChecks = (
  runs: readonly JenkinsShaRun[] | null,
  job: string,
  sha: string,
): BoundChecks | null => {
  if (runs === null) return null;
  const newest = [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (newest === undefined) return { checks: 'unknown', job, checksSha: '' };
  const word = newest.conclusion;
  const bound = (checks: BoundChecks['checks']): BoundChecks => ({ checks, job, checksSha: sha });
  if (newest.status === 'in_progress' || word === null) return bound('pending');
  if (word === 'SUCCESS') return bound('green');
  if (word === 'FAILURE' || word === 'UNSTABLE') return bound('failing');
  return bound('unknown');
};
