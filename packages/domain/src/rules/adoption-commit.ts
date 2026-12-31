import { ADOPTION_SNAPSHOT_PATH, type AdoptionSnapshot } from '../entities/adoption-snapshot.ts';

/** Why a path that changed stays out of the adoption commit. */
export type LeftReason = 'dirty-before';

/** A path that changed after the snapshot and stays out of the commit. */
export interface LeftPath {
  readonly path: string;
  readonly reason: LeftReason;
}

/** The paths an adoption commit takes, and the paths it leaves out. */
export interface AdoptionSort {
  /** The paths to commit, sorted. */
  readonly committed: readonly string[];
  /** The paths left out, sorted by path. */
  readonly left: readonly LeftPath[];
}

/** The names `plot-adopt.mjs commit` refuses by. */
export type AdoptionCommitRefusal =
  | 'unattended'
  | 'no-record'
  | 'head-moved'
  | 'nothing-to-commit'
  | 'list-changed'
  | 'commit-failed';

/**
 * Lists the paths a `git status --porcelain=v1 -z` reading names.
 *
 * A rename or copy entry names two paths, and both are listed.
 *
 * @param status - the porcelain text, NUL-separated.
 * @returns each path once, in the order the reading names it.
 */
export const porcelainPaths = (status: string): readonly string[] => {
  const fields = status.split('\0');
  const paths: string[] = [];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!;
    if (field.length < 4) continue;
    const code = field.slice(0, 2);
    paths.push(field.slice(3));
    if (/[RC]/.test(code) && i + 1 < fields.length && fields[i + 1] !== '') paths.push(fields[++i]!);
  }
  return [...new Set(paths)];
};

/**
 * Sorts the paths a tree lists now into the commit and the paths left out.
 *
 * A path the snapshot did not list goes to `committed`. A path the snapshot
 * listed goes to `left` where its hash now differs from the stored one, a
 * deletion included, and to neither list where the hash is equal. A path not
 * listed now is in neither list. The snapshot's own file is in neither list.
 *
 * @param snapshot - the tree before the adoption's first write.
 * @param now - the paths the tree lists now.
 * @param hashesNow - the hash now of each listed path the snapshot also listed:
 *   `null` where no file exists, `''` where git could not hash it.
 * @returns both lists, sorted.
 */
export const sortAdoption = (
  snapshot: Pick<AdoptionSnapshot, 'hashes'>,
  now: readonly string[],
  hashesNow: Readonly<Record<string, string | null>>,
): AdoptionSort => {
  const committed: string[] = [];
  const left: LeftPath[] = [];
  for (const path of [...new Set(now)].sort()) {
    if (path === ADOPTION_SNAPSHOT_PATH) continue;
    if (!Object.hasOwn(snapshot.hashes, path)) committed.push(path);
    else if ((hashesNow[path] ?? null) !== snapshot.hashes[path]) left.push({ path, reason: 'dirty-before' });
  }
  return { committed, left };
};

/**
 * The paths that differ between two lists.
 *
 * @param shown - the list a person was shown.
 * @param current - the list worked out now.
 * @returns each path in one list and not the other, sorted.
 */
export const listDifference = (shown: readonly string[], current: readonly string[]): readonly string[] => {
  const a = new Set(shown);
  const b = new Set(current);
  return [...new Set([...shown, ...current])].filter((p) => a.has(p) !== b.has(p)).sort();
};

/** What the commit decision reads, after the record was found. */
export interface AdoptionCommitReadings {
  /** The `head` the snapshot stored. */
  readonly recordedHead: string | null;
  /** The commit `HEAD` names now, `null` where it names none. */
  readonly head: string | null;
  /** The sort of the tree now. */
  readonly sort: AdoptionSort;
  /** The `listId` the caller expects, `null` where none was given. */
  readonly expect: string | null;
  /** The `listId` of `sort.committed`. */
  readonly listId: string;
}

/**
 * Decides whether an adoption commit may run.
 *
 * @param readings - the record's head, the tree now, and the expected list.
 * @returns the refusal's name, or `null` where the commit may run.
 */
export const adoptionCommitRefusal = (readings: AdoptionCommitReadings): AdoptionCommitRefusal | null => {
  if (readings.head !== readings.recordedHead) return 'head-moved';
  if (readings.sort.committed.length === 0) return 'nothing-to-commit';
  if (readings.expect !== null && readings.expect !== readings.listId) return 'list-changed';
  return null;
};
