import { LIST_CLAIM, REFERENCE, type CrossRepoReference } from './cross-repo-reference.js';
import { hostAndPathOfRemote } from './remote-url.js';

/** `<owner>/<repo>:` at the start of a claim line's description, after its separator. */
const PREFIX = /^\s*(?:[—–-]|:)?\s*([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+):/;

/** HTML comments on a claim line: `<!-- deferred: … -->`, `<!-- waits: … -->` and the rest. */
const COMMENT = /<!--[\s\S]*?-->/g;

/** A code span on one line: a backtick run to the next backtick run of the same length. */
const CODE_SPAN = /(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g;

/**
 * A claim line's text with its HTML comments and code spans removed: the text a
 * reference is read from.
 *
 * Comments go first, so a backtick inside a comment never opens a span past it.
 * An unterminated backtick run opens no span, and the text after it stays.
 *
 * @param line - one claim line of a plan, verbatim.
 * @returns the line with every `<!-- … -->` and every terminated code span
 *   replaced by a space.
 */
export const unquoted = (line: string): string => line.replace(COMMENT, ' ').replace(CODE_SPAN, ' ');

const same = (a: string, b: string | null): boolean => b !== null && a.toLowerCase() === b.toLowerCase();

/**
 * The `<owner>/<repo>` a remote URL names: the last two segments of its path.
 *
 * @param url - a remote URL as git reports it.
 * @returns `owner/repo` with `.git` and trailing slashes removed, or `null` for a
 *   local path, an empty string, or a URL naming fewer than two segments.
 */
export const repoOfRemote = (url: string): string | null => {
  const parsed = hostAndPathOfRemote(url.trim().replace(/\/+$/, '').replace(/\.git$/, ''));
  if (parsed === null) return null;
  const segments = parsed.path.split('/').filter((s) => s !== '');
  return segments.length < 2 ? null : `${segments[segments.length - 2]}/${segments[segments.length - 1]}`;
};

/**
 * The PR in another repository that a claim line's arrow names.
 *
 * Reads `→ owner/repo#N` and `PR: owner/repo#N` outside the line's HTML
 * comments and code spans; a quoted reference is not one. A line that also names a PR of
 * this repository — `→ #N`, or `→ <thisRepo>#N` — is claimed here, and answers `null`.
 *
 * @param line - one claim line of a plan, verbatim.
 * @param thisRepo - this repository as `owner/repo`, or `null` where it is unread.
 * @param homeRepo - the repository the plan file lives in, where that is not
 *   this one (a `Plan source`); a short `#N` then names a PR of it. Absent, a
 *   short `#N` names a PR of this repository.
 * @returns the first foreign reference, or `null`.
 */
export const sliceForeignReference = (
  line: string,
  thisRepo: string | null,
  homeRepo?: string,
): CrossRepoReference | null => {
  const refs = [...unquoted(line).matchAll(REFERENCE)].map((m) => ({ repo: m[1] ?? homeRepo ?? '', number: Number(m[2]) }));
  if (refs.some((r) => r.repo === '' || same(r.repo, thisRepo))) return null;
  return refs[0] ?? null;
};

/**
 * The repository a slice line places its branch in, where that is not this one.
 *
 * Two forms count. The description starts `<owner>/<repo>:` — read at the start
 * of the description only, after the backticked branch, its comments and its
 * separator; a repository named later in prose is not a placement. Or the line
 * carries `→ owner/repo#N` (see {@link sliceForeignReference}). A line that names
 * a PR of this repository is claimed here and answers `null`.
 *
 * Where `thisRepo` is `null`, every `<owner>/<repo>:` prefix and every
 * `→ owner/repo#N` reads foreign: a missed claim costs one dispatch by a person,
 * and a false claim churns a ref in a repository that does not hold the work.
 * Repository names compare without case.
 *
 * Where `homeRepo` is given, the plan was read from that repository (a `Plan
 * source`), and a line is native only where it names this repository: by its
 * `<owner>/<repo>:` prefix or by an `owner/repo#N` reference. A line that
 * places no repository, or carries a short `#N`, reads as `homeRepo`.
 *
 * @param line - one claim line of a plan, verbatim.
 * @param thisRepo - this repository as `owner/repo`, or `null` where it is unread.
 * @param homeRepo - the repository the plan file lives in, where that is not
 *   this one. Absent, an unplaced line is native.
 * @returns the foreign repository as the line spells it, or `null`.
 */
export const sliceForeignRepo = (line: string, thisRepo: string | null, homeRepo?: string): string | null => {
  const refs = [...unquoted(line).matchAll(REFERENCE)].map((m) => m[1] ?? homeRepo ?? '');
  if (refs.some((repo) => repo === '' || same(repo, thisRepo))) return null;
  const claim = LIST_CLAIM.exec(line);
  const prefixed = claim === null ? undefined : PREFIX.exec(line.slice(claim[0].length).replace(COMMENT, ''))?.[1];
  if (prefixed !== undefined && !same(prefixed, thisRepo)) return prefixed;
  const reference = sliceForeignReference(line, thisRepo, homeRepo)?.repo ?? null;
  if (reference !== null || homeRepo === undefined) return reference;
  // A PLAN READ FROM ANOTHER REPOSITORY places an unplaced line in that repository.
  return prefixed !== undefined || same(homeRepo, thisRepo) ? null : homeRepo;
};

/**
 * Why a foreign slice's branch cannot be started here.
 *
 * @param foreignRepo - the `owner/repo` the pulse reads for the branch
 *   (`foreign_repo`); absent or empty where the pulse names none.
 * @returns `not startable here: it lives in <repo>`, or `… in another repository`.
 */
export const foreignStartReason = (foreignRepo?: string | null): string =>
  `not startable here: it lives in ${foreignRepo !== undefined && foreignRepo !== null && foreignRepo !== '' ? foreignRepo : 'another repository'}`;

/**
 * Why a pulse branch cannot be started here, where it is foreign.
 *
 * @param branch - the pulse's branch row: its `state`, and `foreign_repo` where the pulse names one.
 * @returns {@link foreignStartReason} for a branch whose state is `foreign` or
 *   that names a repository, otherwise `null`: the branch is native here.
 */
export const branchForeignReason = (branch: { state: string; foreign_repo?: string | undefined }): string | null =>
  branch.state === 'foreign' || branch.foreign_repo !== undefined ? foreignStartReason(branch.foreign_repo) : null;
