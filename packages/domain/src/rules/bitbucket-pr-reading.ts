import type { PrConversationReading } from '../ports/host.ts';
/** A Bitbucket pull request payload, reduced to the fields `pr-state` reads. */
export interface BitbucketPr {
  id: number;
  state: string;
  draft?: boolean;
  links: { html: { href: string } };
  merge_commit?: { hash?: string | null } | null;
  destination?: { branch?: { name?: string } };
  source?: { branch?: { name?: string }; commit?: { hash?: string } };
  /** Bitbucket names no merge time; `pr-list` already reads this as the #2202 stand-in. */
  updated_on?: string;
}

/** A check word for a branch; `checksSha` is present only where it was read by sha. */
export interface Reading {
  checks: string;
  checksSha?: string;
  job?: string;
}

/** What `plot-host.sh pr-state` prints for a Bitbucket pull request. */
export interface PrStateRow {
  number: number;
  state: string;
  draft: boolean;
  url: string;
  mergeCommit: string;
  head?: string;
  headSha?: string;
  base?: string;
  checks?: string;
  checksSha?: string;
  mergeable?: string;
  checksLookup?: string;
  mergedAt?: string;
}

/**
 * The `pr-state` row of a Bitbucket pull request, with its check.
 *
 * `checks` is absent, never guessed: `unknown` where no Jenkins reading exists
 * (`colours` is `null`, because `CI: jenkins` is not set, the caller did not
 * ask for checks, or Jenkins could not answer), and `none` where Jenkins
 * answered and has no job for the branch. A `bound` entry, read for the head
 * commit by sha, outranks the branch colour, which carries no commit. A
 * branch colour stands unbound with `checksSha: ''` UNLESS `wasNamed` is true
 * and no `bound` entry exists for the branch — that combination means the row
 * was picked for a sha lookup this pass and the lookup then broke early, so
 * the colour may belong to a commit this PR no longer carries. That case
 * reads `unknown` with `checksLookup` set, rather than the stale colour.
 *
 * `mergeable` is always `unknown` here: Bitbucket Cloud's REST API has no
 * field or endpoint that reports merge-conflict status for a pull request
 * (measured 2026-10-20 against the PR object, its diffstat, and its
 * statuses). `plot-host.sh` overlays a real reading from a local
 * `git merge-tree` check afterward, via `foldBitbucketMergeable`.
 *
 * `mergedAt` is `updated_on` for a `MERGED` pull request, `''` otherwise —
 * the same stand-in `pr-list`'s Bitbucket arm already reads (#2238), because
 * the endpoint names no real merge timestamp (#2202). `updated_on` can move
 * after the merge (a later comment or label), so a caller ordering several
 * hops by this field gets whatever order that implies; see the release-chain
 * rule's own note on the same ceiling.
 *
 * @param pr - the payload, or `null` where the branch has no pull request.
 * @param colours - the branch-colour map, or `null` where it was not read.
 * @param bound - the sha-bound readings keyed by branch, or `null`.
 * @param wasNamed - true where this row's branch was picked for a sha lookup
 *   this pass (ambiguous colour, known head). Ignored unless `bound` has no
 *   entry for the branch.
 * @returns the row; a missing pull request reads `NONE` with no check.
 */
export const bitbucketPrState = (
  pr: BitbucketPr | null,
  colours: Readonly<Record<string, Reading>> | null,
  bound: Readonly<Record<string, Reading>> | null,
  wasNamed = false,
): PrStateRow => {
  if (pr === null) return { number: 0, state: 'NONE', draft: false, url: '', mergeCommit: '' };
  const branch = pr.source?.branch?.name ?? '';
  const boundEntry = bound?.[branch] ?? null;
  const colourEntry = colours?.[branch] ?? null;
  const ambiguous = colourEntry?.checks === 'green' || colourEntry?.checks === 'failing';
  const brokenAsk = wasNamed && boundEntry === null && ambiguous;
  const entry = boundEntry ?? colourEntry;
  const checks = colours === null ? 'unknown' : brokenAsk ? 'unknown' : (entry?.checks ?? 'none');
  return {
    number: pr.id,
    state: pr.state === 'DECLINED' ? 'CLOSED' : pr.state,
    draft: pr.draft ?? false,
    url: pr.links.html.href,
    mergeCommit: pr.merge_commit?.hash ?? '',
    head: branch,
    headSha: pr.source?.commit?.hash ?? '',
    base: pr.destination?.branch?.name ?? '',
    checks,
    checksSha: brokenAsk ? '' : (entry?.checksSha ?? ''),
    mergeable: 'unknown',
    mergedAt: pr.state === 'MERGED' ? (pr.updated_on ?? '') : '',
    ...(brokenAsk ? { checksLookup: 'broken' } : {}),
  };
};

/**
 * The suffix `plot-bitbucket-commit-status.mjs` appends to a status's
 * description where it wrote as the operator's credential, not a dedicated
 * review account.
 */
export const BITBUCKET_OPERATOR_MARKER = ' (operator account)';

/** The writer a Bitbucket `plot/review` status claims where its description carries the operator marker. */
export const BITBUCKET_OPERATOR_WRITER = 'operator account';

/** The writer a Bitbucket `plot/review` status claims where it carries no marker; what `Review identity: separate` trusts. */
export const BITBUCKET_REVIEW_ACCOUNT_WRITER = 'review account';

const REVIEW_STATE: Readonly<Record<string, string>> = {
  SUCCESSFUL: 'success',
  FAILED: 'failure',
  INPROGRESS: 'pending',
  STOPPED: 'error',
};

/**
 * The `pr-review` reading of a Bitbucket pull request.
 *
 * Bitbucket keeps one build status per `key` on a commit, and a later write
 * with the same key replaces it. `plot-bitbucket-commit-status.mjs` writes
 * `plot/review` with the caller's description, so `description` carries the
 * `run <run id>` text a review run wrote, and `time` carries the status's
 * `updated_on` (its `created_on` where `updated_on` is missing).
 *
 * BITBUCKET IS A NAMED LIMIT OF THE WRITER CHECK. A status object carries no
 * writer, and a later write with the same key replaces the earlier one, so no
 * reading tells a forged `plot/review` from Plot's own. The writer is what the
 * status CLAIMS: a description ending in {@link BITBUCKET_OPERATOR_MARKER} was
 * written as the operator, and reads `writer:` {@link BITBUCKET_OPERATOR_WRITER}
 * with the marker stripped from `description`; any other reads
 * {@link BITBUCKET_REVIEW_ACCOUNT_WRITER}. `Host.reviewWriter` answers `''` on
 * this backend unless the default branch declares `Review identity: separate`,
 * so `checkedReview` reads `unchecked` and both count; under `separate` it
 * answers the review account, and a status carrying the operator marker is
 * foreign.
 *
 * @param sha - the pull request's head commit.
 * @param statuses - the commit's build statuses, newest first.
 * @param comments - the pull request's comments.
 * @returns the newest `plot/review` status in GitHub's words (`absent` where
 *   none exists or its state has no mapping), its description and time (`''`
 *   where the state is `absent`), whether a comment starts `review-bypass:`,
 *   and `statuses`: that status alone with the writer it claims, or none
 *   where the state is `absent`.
 */
export const bitbucketReview = (
  sha: string,
  statuses: ReadonlyArray<{ key?: string; state?: string; description?: string; updated_on?: string; created_on?: string }>,
  comments: ReadonlyArray<{ content?: { raw?: string } }>,
): {
  sha: string;
  state: string;
  description: string;
  time: string;
  bypass: boolean;
  statuses: Array<{ state: string; description: string; time: string; writer: string }>;
} => {
  const newest = statuses.find((s) => s.key === 'plot/review');
  const state = REVIEW_STATE[newest?.state ?? ''] ?? 'absent';
  const named = state === 'absent' ? undefined : newest;
  const written = named?.description ?? '';
  const operator = written.endsWith(BITBUCKET_OPERATOR_MARKER);
  const description = operator ? written.slice(0, -BITBUCKET_OPERATOR_MARKER.length) : written;
  const writer = operator ? BITBUCKET_OPERATOR_WRITER : BITBUCKET_REVIEW_ACCOUNT_WRITER;
  const time = named?.updated_on ?? named?.created_on ?? '';
  return {
    sha,
    state,
    description,
    time,
    bypass: comments.some((c) => (c.content?.raw ?? '').startsWith('review-bypass:')),
    statuses: named === undefined ? [] : [{ state, description, time, writer }],
  };
};

/** A Bitbucket user as a comment or participant carries it. */
interface BitbucketUser {
  nickname?: string;
  type?: string;
}

const ACCOUNT_TYPE: Readonly<Record<string, string>> = { user: 'User', app_user: 'Bot' };

const accountType = (user: BitbucketUser | null | undefined): string => ACCOUNT_TYPE[user?.type ?? ''] ?? '';

/**
 * The `pr-conversation` reading of a Bitbucket pull request.
 *
 * A comment on the diff (one with an `inline` anchor) reads `inline`, any other
 * comment `issue`; a participant whose `approved` flag is set reads one `review`
 * row with state `APPROVED`, id `0` (Bitbucket gives an approval none) and the
 * participant's `participated_on` as its time. A comment's time is `created_on`,
 * so an edit never moves it. Nothing is filtered, and a missing user reads `''`.
 *
 * @param pr - the pull request payload, for its author.
 * @param comments - every comment of the pull request, all pages.
 * @returns the author's nickname (`''` where none) and the rows.
 */
export const bitbucketConversation = (
  pr: { author?: BitbucketUser | null; participants?: ReadonlyArray<{ user?: BitbucketUser | null; approved?: boolean; participated_on?: string | null }> },
  comments: ReadonlyArray<{ id?: number; user?: BitbucketUser | null; created_on?: string; content?: { raw?: string }; inline?: unknown }>,
): PrConversationReading => ({
  prAuthor: pr.author?.nickname ?? '',
  rows: [
    ...comments.map((c) => ({
      kind: c.inline ? ('inline' as const) : ('issue' as const),
      id: c.id ?? 0,
      login: c.user?.nickname ?? '',
      type: accountType(c.user),
      time: c.created_on ?? '',
      body: c.content?.raw ?? '',
    })),
    ...(pr.participants ?? [])
      .filter((p) => p.approved === true)
      .map((p) => ({
        kind: 'review' as const,
        id: 0,
        login: p.user?.nickname ?? '',
        type: accountType(p.user),
        time: p.participated_on ?? '',
        body: '',
        state: 'APPROVED',
      })),
  ],
});
