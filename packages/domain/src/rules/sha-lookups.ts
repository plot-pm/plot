/**
 * A PR row of the host's list, reduced to what a per-sha lookup needs.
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
 * The rows one pass reads by sha, rows not bound to their current head first.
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
