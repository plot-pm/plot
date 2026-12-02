/**
 * Which repository a slice's records go to: the `Started:` line, the brief and
 * the pull request reference.
 *
 * @concept record-home
 */

/** Where a fleet reads its plans, as the planning-clone reader answers. */
export type RecordHomeAnswer =
  | { readonly kind: 'own' }
  | {
      readonly kind: 'source';
      readonly root: string;
      readonly repo: string;
      readonly mainBranch: string;
      readonly planDir: string;
    }
  | { readonly kind: 'unknown'; readonly sentence: string };

/** The repository a record is written to. */
export type RecordHome =
  /** This repository: every writer behaves as with no `Plan source`. */
  | { readonly kind: 'own' }
  /** The planning clone at `root`, whose origin is `repo`. */
  | {
      readonly kind: 'source';
      readonly root: string;
      readonly repo: string;
      readonly mainBranch: string;
      readonly planDir: string;
    }
  /** Not known: the writer writes nothing and prints `sentence`. */
  | { readonly kind: 'refused'; readonly sentence: string };

/**
 * Decides which repository receives a slice's records.
 *
 * An `unknown` answer refuses with the reader's sentence. It never reads as
 * this repository, because a record written there lands in a repository that
 * holds no plan for the slice.
 *
 * @param answer - the planning-clone reader's answer.
 * @returns the record's repository, or the refusal.
 */
export const recordHome = (answer: RecordHomeAnswer): RecordHome => {
  if (answer.kind === 'own') return { kind: 'own' };
  if (answer.kind === 'unknown') return { kind: 'refused', sentence: answer.sentence };
  const { root, repo, mainBranch, planDir } = answer;
  return { kind: 'source', root, repo, mainBranch, planDir };
};

/** The repository part of a pull request reference written into a plan. */
export type RecordReference =
  /** `repo` is `''` for the short form `#N`, else `owner/repo` for `owner/repo#N`. */
  | { readonly kind: 'reference'; readonly repo: string }
  | { readonly kind: 'refused'; readonly sentence: string };

/**
 * The repository part of the reference a plan records for a slice's pull request.
 *
 * A plan in this repository takes the short form. A plan in a planning
 * repository takes the long form with the code repository's `owner/repo`,
 * because a short `#N` there names a pull request of the planning repository.
 * A code repository whose origin names no `owner/repo` refuses.
 *
 * @param home - the record's repository, `own` or `source`.
 * @param codeRepo - this repository as `owner/repo`, or `null` where its origin is unread.
 * @returns the repository part, or the refusal.
 */
export const recordReference = (
  home: Exclude<RecordHome, { kind: 'refused' }>,
  codeRepo: string | null,
): RecordReference => {
  if (home.kind === 'own') return { kind: 'reference', repo: '' };
  if (codeRepo === null || codeRepo === '') {
    return {
      kind: 'refused',
      sentence: `this repository's origin names no owner/repo, so a pull request reference in ${home.repo} cannot name it`,
    };
  }
  return { kind: 'reference', repo: codeRepo };
};
