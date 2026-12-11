import { ANCESTOR_ASKS_MAX, ANCESTOR_WALK_DEPTH } from './default-branch.js';
import type { UnsettledCommit, UnsettledReading } from './settled-past.js';
import { syncPathVerdict } from './state-sync.js';

/** How many counted commits may lie below a PR a merge stacks onto: at most 2 PR merges are unsettled after it lands. */
export const STACK_DEPTH = 1;

/** A reading of one PR that {@link stackVerdict} takes: the paths, or `'unread'` where the read failed or was not made. */
export type StackPaths = readonly string[] | 'unread';

/** What {@link stackVerdict} answers. */
export type StackVerdict =
  | { readonly verdict: 'settled' }
  | { readonly verdict: 'admit'; readonly commit: string }
  | { readonly verdict: 'stack-full'; readonly commits: number; readonly counted: number }
  | { readonly verdict: 'paths-overlap'; readonly paths: readonly string[]; readonly commit: string }
  | { readonly verdict: 'merge-in-flight'; readonly unread: 'line' | 'path-set' | 'diff' | 'pr-paths' | 'merge-tree' };

/** What the line alone answers, before a PR's paths are read. `needs-pr` names the one counted commit. */
export type StackLineVerdict =
  | Exclude<StackVerdict, { verdict: 'admit' } | { verdict: 'paths-overlap' }>
  | { readonly verdict: 'needs-pr'; readonly counted: UnsettledCommit & { readonly files: readonly string[] } };

const counts = (commit: UnsettledCommit, pathSet: readonly string[]): boolean => !syncPathVerdict(commit.files, pathSet).ok;

/**
 * What the unsettled line alone answers for a merge onto its head.
 *
 * A caller reads a PR's paths and merge-tree only where this answers
 * `needs-pr`, so a held line costs no git call per PR.
 *
 * @param unsettled - the first-parent line from the settled commit to the head.
 * @param pathSet - the entries from `syncPathSet` and the generated bundles.
 * @returns `settled` where every commit lies in the set (the answer
 *   `settledPast` gives); `merge-in-flight` for an unread line, an empty set, a
 *   line with no commit or not ending at its head, or a commit whose diff is unread;
 *   `stack-full` for more than {@link ANCESTOR_ASKS_MAX} commits or more than
 *   {@link STACK_DEPTH} counted commits; otherwise `needs-pr` with the one
 *   counted commit.
 */
export const stackLineVerdict = (unsettled: UnsettledReading, pathSet: readonly string[]): StackLineVerdict => {
  if (unsettled === 'unread') return { verdict: 'merge-in-flight', unread: 'line' };
  if (pathSet.length === 0) return { verdict: 'merge-in-flight', unread: 'path-set' };
  const { commits } = unsettled;
  if (commits.length > ANCESTOR_WALK_DEPTH || commits[0]?.sha !== unsettled.headSha) return { verdict: 'merge-in-flight', unread: 'line' };
  const counted = commits.filter((commit) => counts(commit, pathSet));
  if (counted.length === 0) return { verdict: 'settled' };
  if (commits.length > ANCESTOR_ASKS_MAX) return { verdict: 'stack-full', commits: commits.length, counted: counted.length };
  if (commits.some((commit) => commit.files === 'unknown')) return { verdict: 'merge-in-flight', unread: 'diff' };
  if (counted.length > STACK_DEPTH) return { verdict: 'stack-full', commits: commits.length, counted: counted.length };
  const [only] = counted;
  /* v8 ignore next -- the checks above leave exactly one counted commit, and its diff read */
  if (only === undefined || only.files === 'unknown') return { verdict: 'merge-in-flight', unread: 'diff' };
  return { verdict: 'needs-pr', counted: { sha: only.sha, files: only.files } };
};

/**
 * Whether a PR may merge onto a default-branch head whose settled commit trails it.
 *
 * A commit counts toward the depth when its first-parent diff has a path
 * outside the set, PR merge or not; bookkeeping, bundle and plan-only merge
 * commits do not count. The PR stacks onto at most {@link STACK_DEPTH} counted
 * commit, and only where its paths share none with it and the merge-tree of
 * the head with the PR is clean, so a revert of the lower PR applies over it.
 * Absent is not false: an unread line, PR diff or merge-tree never admits.
 *
 * @param unsettled - the first-parent line from the settled commit to the head.
 * @param prPaths - the paths the PR changes, from `Refs.headChanges`.
 * @param mergeTree - the paths `Refs.conflictPaths` of the head with the PR's head reports; empty where clean.
 * @param pathSet - the entries from `syncPathSet` and the generated bundles.
 * @returns the {@link stackLineVerdict} answer where it is not `needs-pr`;
 *   `merge-in-flight` for unread PR paths or merge-tree; `paths-overlap`
 *   naming the shared paths and the counted commit, or the conflicting paths
 *   of a merge-tree that is not clean; `admit` otherwise.
 */
export const stackVerdict = (unsettled: UnsettledReading, prPaths: StackPaths, mergeTree: StackPaths, pathSet: readonly string[]): StackVerdict => {
  const line = stackLineVerdict(unsettled, pathSet);
  if (line.verdict !== 'needs-pr') return line;
  const { counted } = line;
  if (prPaths === 'unread') return { verdict: 'merge-in-flight', unread: 'pr-paths' };
  const below = new Set(counted.files);
  const shared = [...new Set(prPaths)].filter((path) => below.has(path)).sort();
  if (shared.length > 0) return { verdict: 'paths-overlap', paths: shared, commit: counted.sha };
  if (mergeTree === 'unread') return { verdict: 'merge-in-flight', unread: 'merge-tree' };
  if (mergeTree.length > 0) return { verdict: 'paths-overlap', paths: [...mergeTree], commit: counted.sha };
  return { verdict: 'admit', commit: counted.sha };
};

/**
 * Describes a refusing {@link stackVerdict} answer in one sentence.
 *
 * @param verdict - a `stack-full` or `paths-overlap` answer.
 * @returns the sentence.
 */
export const stackDetail = (verdict: Extract<StackVerdict, { verdict: 'stack-full' | 'paths-overlap' }>): string =>
  verdict.verdict === 'stack-full'
    ? `the default branch holds ${verdict.commits} unsettled commits, ${verdict.counted} of them outside Plot's paths; a merge stacks onto at most ${STACK_DEPTH} such commit within ${ANCESTOR_ASKS_MAX}`
    : `the PR shares ${verdict.paths.join(', ')} with the unsettled commit ${verdict.commit.slice(0, 7)}; a stacked merge needs disjoint paths and a clean merge-tree`;
