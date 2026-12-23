import type { Pr } from '../entities/pr.ts';

/**
 * What the host answered for the PR of `idea/<slug>`.
 */
export interface NamedPr {
  /** The PR's number. */
  number: number;
  /** The state as the host reports it. */
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  /** Whether it is still a draft. */
  draft: boolean;
  /** The head commit the host reported, where it named one. */
  headSha?: string;
}

/**
 * An open PR the host listed, with the files its head changes.
 */
export interface OpenPr {
  /** The PR's number. */
  number: number;
  /** The branch the PR belongs to. */
  head: string;
  /** Whether it is still a draft. */
  draft: boolean;
  /** The head commit the host reported. */
  headSha: string;
  /**
   * The paths the head changes against its merge base with the default
   * branch: what merging the PR would bring, not how it differs from the
   * default branch's tip.
   */
  changed: readonly string[];
}

/**
 * The commit on the default branch's first-parent line that added the plan
 * file.
 */
export interface PlanAddition {
  /** The commit's sha; `''` where no commit on that line added the file. */
  sha: string;
  /** The commit's second parent; `''` for a commit that is not a merge. */
  secondParent: string;
}

/** A merged PR the host listed. */
export interface MergedPr {
  /** The PR's number. */
  number: number;
  /** The head commit the host reported for it; `''` where it named none. */
  headSha: string;
  /** The PR's branch; `''` where the host named none. */
  head: string;
}

/** What the host answered when asked for one merged PR by number. */
export interface MergeConfirmation {
  /** The state as the host reports it. */
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  /** The merge commit the host names; `''` where it names none. */
  mergeCommit: string;
}

/**
 * What has been read about the plan PR so far. An absent field has not been
 * read; {@link planPrOf} names the next one it needs.
 */
export interface PlanPrReadings {
  /** The plan's slug. */
  slug: string;
  /** The plan directory, as the configuration spells it, such as `docs/plans/`. */
  planDir: string;
  /** Whether the default branch, as fetched, holds the plan file. */
  onMain: boolean;
  /** The PR of `idea/<slug>`; null where the host holds none. */
  named?: NamedPr | null;
  /**
   * The named PR's head, resolved to a full sha, with the files it changes.
   * Read only where `named` is OPEN; null where git does not hold the head.
   */
  namedHead?: { sha: string; changed: readonly string[] } | null;
  /** The open PRs, each with the paths its head changes. */
  open?: readonly OpenPr[];
  /** The commit that brought the plan file onto the default branch. */
  addition?: PlanAddition;
  /**
   * The PRs the host associates with the adding merge's second parent, or
   * `'unaskable'` where the host has no answer by commit.
   */
  byCommit?: readonly Pr[] | 'unaskable';
  /**
   * Why the host had no answer by commit, in the host's words, where
   * `byCommit` is `'unaskable'` and the host stated a reason; absent where it
   * stated none.
   */
  byCommitReason?: string;
  /** The merged PRs, newest first. */
  merged?: readonly MergedPr[];
  /** The host's answer for the merged PR the listing matched; null where it holds none. */
  confirmed?: MergeConfirmation | null;
}

/** The plan PR, as approval reads it. */
export interface PlanPrFound {
  outcome: 'found';
  /** The PR's number. */
  number: number;
  /** The state as the host reports it. */
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  /** Whether it is still a draft. */
  draft: boolean;
  /** The head commit a merge is pinned to; `''` where the host named none. */
  headSha: string;
  /** The PR's branch; `''` where the answer did not name it. */
  branch: string;
  /** The other open PRs that also change the plan file, with their head sha and the plan file they carry it at. */
  rivals: readonly { number: number; sha: string; file: string }[];
  /** The other plan files the PR changes, which its merge lands unapproved. */
  carried: readonly string[];
  /** Which routing rule answered. */
  route: 'named' | 'open' | 'merged';
  /** Where the plan file was read: at the PR's own head, or at the default branch's tip. */
  read: { at: 'head'; sha: string; file: string } | { at: 'default' };
}

/** The reading {@link planPrOf} needs next. */
export type PlanPrAsk =
  | { outcome: 'ask'; ask: 'named' | 'named-head' | 'open' | 'addition' | 'commit' | 'merged' }
  | { outcome: 'ask'; ask: 'confirm'; number: number };

/** Why {@link planPrOf} refused, naming the PR it refused about. */
export type PlanPrRefusal = { outcome: 'refused'; reason: 'pr-head-unheld' | 'pr-carries-no-plan'; number: number };

/**
 * Why the merged listing named no PR, after the host had no answer by commit.
 *
 * - `host-unaskable`: the host stated why it had no answer by commit, and the
 *   listing does not hold the PR. `reason` is the host's words.
 * - `not-in-listing`: the host stated no reason, and the listing does not hold
 *   the PR.
 * - `confirm-disagreed`: the listing holds PR `number`, and the host's answer
 *   for it is not MERGED at the adding merge. `confirmed` is that answer; null
 *   where the host holds no such PR.
 */
export type PlanPrUnnamedCause =
  | { cause: 'host-unaskable'; reason: string }
  | { cause: 'not-in-listing' }
  | { cause: 'confirm-disagreed'; number: number; confirmed: MergeConfirmation | null };

/**
 * A merge added the plan file to the default branch, and the host named no PR
 * for it: by commit (`via: 'commit'`), or in the merged PRs it listed
 * (`via: 'list'`, with the cause).
 */
export type PlanPrUnnamed =
  | {
      outcome: 'unnamed';
      /** The merge commit that added the plan file. */
      mergeCommit: string;
      /** The answer by commit held no matching PR. */
      via: 'commit';
    }
  | {
      outcome: 'unnamed';
      /** The merge commit that added the plan file. */
      mergeCommit: string;
      /** The merged listing named no PR. */
      via: 'list';
      /** Why the listing named none. */
      cause: PlanPrUnnamedCause;
    };

/** The answer of {@link planPrOf}. */
export type PlanPrAnswer = PlanPrFound | PlanPrAsk | PlanPrRefusal | PlanPrUnnamed | { outcome: 'none' };

/** One open PR that changes the plan a slug names. */
export interface PlanPrMatch {
  /** The PR, as the caller listed it. */
  pr: OpenPr;
  /** The plan file the slug names. */
  file: string;
  /** Every other plan file the PR changes, in path order. */
  carried: readonly string[];
}

/**
 * The slug a plan file's name carries: the name without `.md` and without a
 * leading `YYYY-MM-DD-` date.
 *
 * @param file - a path, relative to the repository root.
 * @returns the slug.
 */
export const planSlugOf = (file: string): string =>
  file
    .slice(file.lastIndexOf('/') + 1)
    .replace(/\.md$/, '')
    .replace(/^\d{4}-\d{2}-\d{2}-/, '');

/**
 * Whether a plan file's name is the one a slug names: `<slug>.md`, or a
 * date-prefixed `YYYY-MM-DD-<slug>.md`.
 *
 * A bare suffix match is not enough: slug `declared` would otherwise name
 * `2026-10-12-the-phases-are-declared.md`.
 *
 * @param slug - the plan's slug.
 * @param file - a path, relative to the repository root.
 * @returns true where the file's name is the slug's.
 */
export const namesPlan = (slug: string, file: string): boolean => planSlugOf(file) === slug;

/**
 * Whether a path is a plan file: a `.md` file directly in the plan directory,
 * not an index entry beneath it.
 *
 * @param planDir - the plan directory, such as `docs/plans/`.
 * @param file - a path, relative to the repository root.
 * @returns true for a plan file.
 */
export const isPlanFile = (planDir: string, file: string): boolean => {
  const dir = planDir.endsWith('/') ? planDir : `${planDir}/`;
  return file.startsWith(dir) && file.endsWith('.md') && !file.slice(dir.length).includes('/');
};

/**
 * The open PRs that change the plan a slug names, against their merge base
 * with the default branch.
 *
 * The branch name plays no part, so a batch PR on `idea/batch-<first-slug>`
 * carries every plan it adds. A PR that only branched after the default
 * branch changed a plan does not change that plan.
 *
 * @param slug - the plan's slug.
 * @param planDir - the plan directory.
 * @param open - the open PRs, each with the paths its head changes.
 * @returns one match per PR that changes the plan file, in the order given.
 */
export const planPrsCarrying = (
  slug: string,
  planDir: string,
  open: readonly OpenPr[],
): PlanPrMatch[] =>
  open.flatMap((pr) => {
    const plans = pr.changed.filter((path) => isPlanFile(planDir, path)).sort();
    const file = plans.find((path) => namesPlan(slug, path));
    return file === undefined ? [] : [{ pr, file, carried: plans.filter((path) => path !== file) }];
  });

/**
 * Whether a sha the host reported names a commit git resolved: equal, or a
 * case-insensitive prefix of it with at least 7 hex characters.
 *
 * Bitbucket reports every hash abbreviated to 12 characters, a merged PR's
 * head and its merge commit alike. A squash-merged head may not be held
 * locally, so this stays a string comparison rather than resolving either sha
 * through git.
 *
 * @param reported - the sha the host reported; `''` where it named none.
 * @param resolved - the full sha git resolved.
 * @returns true where `reported` names the same commit as `resolved`.
 */
const shaMatches = (reported: string, resolved: string): boolean => {
  if (reported === '' || resolved === '') return false;
  if (reported === resolved) return true;
  if (reported.length < 7) return false;
  return resolved.toLowerCase().startsWith(reported.toLowerCase());
};

/**
 * Finds the plan PR: the PR that adds or changes the plan file, and the one
 * copy of it that reading, writing and merging must all agree on.
 *
 * The order is the reading order, and the answer names the next reading where
 * it needs one:
 *
 * 1. The PR of `idea/<slug>`, the single-plan shape, wins where the host holds
 *    one, in any state. A MERGED or CLOSED one reads the default branch, as
 *    before. An OPEN one is read at its own head: the next reading is that
 *    head's full sha and the files it changes (`named-head`), which refuses
 *    `pr-head-unheld` where git does not hold the commit, and
 *    `pr-carries-no-plan` where the head's changed files name no plan this
 *    slug matches. Only once the named PR's own copy is settled does it ask
 *    for the open PRs, to name any other PR carrying the same file as a
 *    rival — a rival is named with its own head sha and the plan file it
 *    carries there, so a caller can tell an identical copy from a differing
 *    one without a second round of reading.
 * 2. Where no named PR exists and the default branch does not hold the plan
 *    file, the open PRs that change it against their merge base: the first
 *    is the plan PR, read at its own head; the others are rivals.
 * 3. Where the default branch holds it, an open PR is never the plan PR. The
 *    plan PR is the merged PR whose head is the second parent of the merge
 *    that added the file and whose merge commit is that merge. The host is
 *    asked by commit first (`commit`): a MERGED row with that head and that
 *    merge commit is the plan PR, with no further reading. Where the host has
 *    no answer by commit, the merged listing is read (`merged`) and the host
 *    confirms the matched PR MERGED at that merge commit (`confirm`). Where
 *    neither names a PR the answer is `unnamed`, never `none`: absence from an
 *    answer does not prove there is no PR. A file that arrived by squash or by
 *    a direct push has no such merge and answers `none`. Read at the default
 *    branch's tip, as before.
 *
 * @param readings - what has been read so far.
 * @returns the plan PR with its route and where it was read, the reading
 *   needed next, a refusal naming the PR it is about, `unnamed` for a merge
 *   whose PR the host did not name, or `none`.
 */
export const planPrOf = (readings: PlanPrReadings): PlanPrAnswer => {
  const { named } = readings;
  if (named === undefined) return { outcome: 'ask', ask: 'named' };
  if (named !== null && named.state !== 'OPEN') {
    return {
      outcome: 'found',
      number: named.number,
      state: named.state,
      draft: named.draft,
      headSha: named.headSha ?? '',
      branch: '',
      rivals: [],
      carried: [],
      route: 'named',
      read: { at: 'default' },
    };
  }
  if (named !== null) {
    const { namedHead } = readings;
    if (namedHead === undefined) return { outcome: 'ask', ask: 'named-head' };
    if (namedHead === null) return { outcome: 'refused', reason: 'pr-head-unheld', number: named.number };
    const plans = namedHead.changed.filter((path) => isPlanFile(readings.planDir, path)).sort();
    const file = plans.find((path) => namesPlan(readings.slug, path));
    if (file === undefined) return { outcome: 'refused', reason: 'pr-carries-no-plan', number: named.number };
    if (readings.open === undefined) return { outcome: 'ask', ask: 'open' };
    const rivals = planPrsCarrying(readings.slug, readings.planDir, readings.open)
      .filter((match) => match.pr.number !== named.number)
      .map((match) => ({ number: match.pr.number, sha: match.pr.headSha, file: match.file }));
    return {
      outcome: 'found',
      number: named.number,
      state: 'OPEN',
      draft: named.draft,
      headSha: namedHead.sha,
      branch: `idea/${readings.slug}`,
      rivals,
      carried: plans.filter((path) => path !== file),
      route: 'named',
      read: { at: 'head', sha: namedHead.sha, file },
    };
  }

  if (!readings.onMain) {
    if (readings.open === undefined) return { outcome: 'ask', ask: 'open' };
    const [first, ...others] = planPrsCarrying(readings.slug, readings.planDir, readings.open);
    if (first === undefined) return { outcome: 'none' };
    return {
      outcome: 'found',
      number: first.pr.number,
      state: 'OPEN',
      draft: first.pr.draft,
      headSha: first.pr.headSha,
      branch: first.pr.head,
      rivals: others.map((match) => ({ number: match.pr.number, sha: match.pr.headSha, file: match.file })),
      carried: first.carried,
      route: 'open',
      read: { at: 'head', sha: first.pr.headSha, file: first.file },
    };
  }

  const { addition } = readings;
  if (addition === undefined) return { outcome: 'ask', ask: 'addition' };
  if (addition.sha === '' || addition.secondParent === '') return { outcome: 'none' };
  const { byCommit } = readings;
  if (byCommit === undefined) return { outcome: 'ask', ask: 'commit' };
  if (byCommit !== 'unaskable') {
    const row = byCommit.find((pr): pr is Pr & { headSha: string } =>
      pr.state === 'MERGED' && pr.headSha !== undefined && shaMatches(pr.headSha, addition.secondParent)
      && shaMatches(pr.mergeCommit, addition.sha));
    if (row === undefined) return { outcome: 'unnamed', mergeCommit: addition.sha, via: 'commit' };
    return {
      outcome: 'found',
      number: row.number,
      state: 'MERGED',
      draft: false,
      headSha: row.headSha,
      branch: row.head,
      rivals: [],
      carried: [],
      route: 'merged',
      read: { at: 'default' },
    };
  }
  const unnamed = (cause: PlanPrUnnamedCause): PlanPrUnnamed =>
    ({ outcome: 'unnamed', mergeCommit: addition.sha, via: 'list', cause });
  if (readings.merged === undefined) return { outcome: 'ask', ask: 'merged' };
  const candidate = readings.merged.find((pr) => shaMatches(pr.headSha, addition.secondParent));
  if (candidate === undefined) {
    const reason = readings.byCommitReason;
    return unnamed(reason === undefined ? { cause: 'not-in-listing' } : { cause: 'host-unaskable', reason });
  }
  const { confirmed } = readings;
  if (confirmed === undefined) return { outcome: 'ask', ask: 'confirm', number: candidate.number };
  const disagreed = unnamed({ cause: 'confirm-disagreed', number: candidate.number, confirmed });
  if (confirmed === null || confirmed.state !== 'MERGED') return disagreed;
  if (confirmed.mergeCommit !== '' && !shaMatches(confirmed.mergeCommit, addition.sha)) return disagreed;
  return {
    outcome: 'found',
    number: candidate.number,
    state: 'MERGED',
    draft: false,
    headSha: candidate.headSha,
    branch: candidate.head,
    rivals: [],
    carried: [],
    route: 'merged',
    read: { at: 'default' },
  };
};
