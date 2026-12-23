import type { PortResult } from '../port-result.ts';
import type { Pr } from '../entities/pr.ts';
import type { LimitReading } from '../entities/limit.ts';

/**
 * Which host CLI answers — the backend `plot-host.sh` resolved, in its own word.
 *
 * Unvalidated, like {@link LimitReading.connector} and the `CI` backend beside
 * it. The domain holds no list of vendor names, so a host it has never heard of
 * reaches the adapter that might drive it rather than being refused by a type.
 *
 * The adapter still refuses what it cannot drive, and names it — the refusal is
 * the layer's, not the type's.
 */
export type HostBackend = string;

/**
 * A PR lookup's answer, where finding nothing is an answer.
 *
 * `null` means the host was asked and holds no PR for this branch, which is a
 * different fact from a lookup that failed — the latter is a `PortResult`
 * failure and never reaches this type.
 */
export type PrLookup = Pr | null;

/**
 * Whether the host merged any PR for a branch.
 *
 * Three values, because a host that cannot be asked must not answer
 * `not-merged`: every caller of this question is deciding whether to remove
 * something, and silence is never permission.
 */
export type MergedAnswer = 'merged' | 'not-merged' | 'unknown';

/** One merged PR as `prMergeDests` reads it. */
export interface MergeDest {
  /** The PR's number. */
  readonly number: number;
  /** The branch the PR merged into. */
  readonly base: string;
  /** The PR's merge commit sha. */
  readonly mergeCommit: string;
  /** When it merged, ISO-8601, or `''` where the host did not say. */
  readonly mergedAt: string;
}

/**
 * What a call observed about the host's willingness to answer.
 *
 * `throttled` is a SPENT QUOTA — the window's requests are gone. It is evidence
 * about the real ceiling, and the only evidence a connector with no limit API
 * ever gets.
 *
 * `secondary` is a burst refusal, and it is deliberately a THIRD word rather
 * than a second name for the first. A secondary limit bounds requests AT ONCE
 * and says nothing about the hourly ceiling, so lowering a per-hour prediction
 * on it would correct a number the refusal is not evidence about — see
 * {@link correctForRefusal}, which moves only on `throttled`.
 */
export type LimitObservation = 'ok' | 'throttled' | 'secondary';

/**
 * Why the last call did not answer, and in the connector's own words.
 *
 * `PortResult` says a call failed and stops there, which is right for every
 * caller that only needs to know whether it holds a value. A caller deciding
 * **how long to wait** needs more: the connector names its own reset —
 * *"Please wait 60 seconds"*, *"rate limit … reset 1756512000"* — and that
 * sentence is the only place the number appears.
 *
 * So the refusal travels beside the result rather than inside it. `throttled`
 * is a spent quota (exit 5), `secondary` a burst refusal (exit 6), `auth` a
 * credential the host refused with a `401`, and `failed` every other non-zero
 * exit, such as a DNS blip. A wait fixes neither `auth` nor `failed`.
 *
 * THE TWO LIMITS ARE KEPT APART BECAUSE THEY RECOVER DIFFERENTLY. A spent quota
 * returns at the reset the response carries, minutes away; a secondary limit
 * clears in seconds and carries no reset. A caller handed one word for both
 * waits minutes for a limit that cleared, or retries in seconds into an empty
 * bucket — and the banner that reports it prints a reset about a ceiling that
 * was never the one hit.
 *
 * `said` is verbatim. The board renders it to an operator, and a summarised
 * refusal names neither the script that broke nor the path it could not read.
 */
export interface HostRefusal {
  /**
   * `throttled` is a spent quota, `secondary` a burst, `auth` a credential the
   * host refused (a `401`); `failed` is everything else. A wait repairs none
   * of `auth` and `failed`.
   */
  kind: 'throttled' | 'secondary' | 'auth' | 'failed';
  /** What the connector said, verbatim. */
  said: string;
  /**
   * The wait the connector named outside `said`, in milliseconds, such as a
   * `Retry-After` header. Absent where it named none; the shell route never
   * sets it, because `gh` states its wait only inside `said`.
   */
  waitMs?: number;
}

/** A state a {@link PrListingQuery} asks the host for. */
export type PrListingState = 'open' | 'all' | 'merged' | 'settled';

/** What one {@link Host.prListing} call asks the host for. */
export interface PrListingQuery {
  /** The state to list. */
  state: PrListingState;
  /** How many rows to ask for; the host's own page size when omitted. */
  limit?: number;
  /**
   * Narrows to the PRs the host has seen change since this stamp, the host's
   * own rendering, passed through byte for byte; every PR when omitted.
   */
  since?: string;
  /**
   * The branches a sweep asks, one request per branch and state; every PR when
   * omitted or empty. A host that cannot narrow by branch ignores it.
   */
  branches?: readonly string[];
  /** Asks every row for its checks, mergeability, review and draft. */
  rich?: boolean;
  /**
   * Asks the open rows for the rich fields and the terminal rows for the plain
   * ones; each terminal row carries the absent values. Implies `rich`.
   */
  richOpen?: boolean;
  /**
   * The checks commit the caller already holds per head branch, so a CI
   * connector that binds checks to a commit asks first about the heads it does
   * not hold. Absent, every row ranks the same.
   */
  boundShas?: Readonly<Record<string, string>>;
}

/**
 * Whether a state's rows are every PR the host holds in that state.
 *
 * `whole` only where the connector claimed it; `possibly-truncated` for a page
 * at its limit, a walk refused mid-way, and a page that made no claim.
 */
export type PrListingCompleteness = 'whole' | 'possibly-truncated';

/**
 * One PR row as the host listed it: every field the connector carried, none
 * defaulted. The rules that read a listing read the fields they need.
 */
export type PrListingRow = Readonly<Record<string, unknown>>;

/**
 * The answer to one {@link Host.prListing} call.
 *
 * `answer` is `answered` where every asked state answered, `partial` where
 * some did (the rows are kept), `failed` where the call answered nothing a
 * caller may use, and `unaskable` where this host has no such listing.
 */
export interface PrListing {
  /** Which of the four answers this was. */
  answer: 'answered' | 'partial' | 'failed' | 'unaskable';
  /** The rows the host returned; empty where the call failed. */
  rows: readonly PrListingRow[];
  /**
   * One word per state the host was asked, keyed by the state word. The query's
   * own `state` is always present; a state with no word reads
   * `possibly-truncated`.
   */
  complete: Readonly<Record<string, PrListingCompleteness>>;
  /** Why the call did not answer in full, or null where it did. */
  refusal: HostRefusal | null;
}

/**
 * What opening a PR needs to be told.
 *
 * The base is optional because the host already knows its default branch, and a
 * caller that had to name it would be a caller holding a fact the connector
 * holds better. `draft` defaults to false: a caller sets `draft: true` for a
 * proposal awaiting a person, and omits it for a finding, which is asking to be
 * read and must notify a reviewer rather than wait silently for one.
 */
export interface PrCreateRequest {
  /** The branch to open from; it must already exist on the host. */
  head: string;
  /** The PR's title. */
  title: string;
  /** The PR's body. */
  body: string;
  /** The branch to merge into; the host's default when `''`. */
  base?: string;
  /** Opens as a draft when true; a finding's default notifies a reviewer. */
  draft?: boolean;
}

/**
 * What a commit-status write is told: the whole of what a checker reports.
 *
 * `context` is the check's name, as GitHub groups statuses by it — one caller
 * writing `plot/review` twice overwrites rather than appending, which is what
 * makes the write safe to repeat on an unchanged sha.
 */
export interface CommitStatusWrite {
  /** The commit to report against. */
  sha: string;
  /** The state to record, in the host's own vocabulary (e.g. `success`, `failure`). */
  state: string;
  /** The check's name, grouping repeat writes against the same sha. */
  context: string;
  /** A short human-readable summary. */
  description: string;
  /** Where the context's name links to; `''` for none. */
  targetUrl: string;
}

/**
 * What the host holds about one PR's review: the head it merged at, the
 * newest `plot/review` status on that head, and whether a comment starts with
 * `review-bypass:`.
 *
 * `state` is the host's own word for the status, or `absent` where the host
 * holds none in that context.
 *
 * `description` AND `time` NAME THE SAME STATUS `state` DOES, not a second
 * one. They exist so a caller can tell one run's write from another's on the
 * same sha: a review run embeds a run id in the description text (`run <run
 * id>`), and a newest-pending-wins rule reads it back from here rather than
 * from any state the run held itself. `''` where the host holds no status in
 * this context, matching `state: 'absent'`.
 */
export interface PrReviewReading {
  /** The PR's head commit. */
  sha: string;
  /** The newest `plot/review` state on `sha`, or `absent`. */
  state: string;
  /** The newest `plot/review` status's description on `sha`, or `''` where `state` is `absent`. */
  description: string;
  /** When the newest `plot/review` status on `sha` was recorded, or `''` where `state` is `absent`. */
  time: string;
  /** Whether any PR comment starts with `review-bypass:`. */
  bypass: boolean;
  /**
   * Every `plot/review` status on `sha`, newest first, each with the login
   * that wrote it (`''` where the host names none: always on Bitbucket).
   * `state`, `description` and `time` name the newest of these from ANY
   * writer; `checkedReview` judges the list against the trusted writer.
   * Absent on a reading that predates the field, which reads as unchecked.
   */
  statuses?: ReadonlyArray<ReviewStatus>;
}

/** One comment or review on a PR, as the host recorded it. Nothing is filtered or judged. */
export interface PrConversationRow {
  /** `issue` (a PR-level comment), `inline` (a comment on the diff) or `review`. */
  kind: 'issue' | 'inline' | 'review';
  /** The host's id for the row. */
  id: number;
  /** The author's login, or `''` where the account is deleted. */
  login: string;
  /** The author's account type (`User`, `Bot`), or `''` where the host names none. */
  type: string;
  /** `created_at`; `submitted_at` for a review, `''` while it is `PENDING`. An edit never moves it. */
  time: string;
  /** The body verbatim; `''` where there is none. */
  body: string;
  /** A review's state (`APPROVED`, `CHANGES_REQUESTED`, `COMMENTED`, `PENDING`, `DISMISSED`). Absent on other kinds. */
  state?: string;
}

/** A PR's whole conversation, with the login of the PR's author. */
export interface PrConversationReading {
  /** The PR author's login, or `''` where the account is deleted. */
  prAuthor: string;
  /** Every issue comment, inline comment and review. */
  rows: ReadonlyArray<PrConversationRow>;
}

/** One `plot/review` status as the host recorded it. */
export interface ReviewStatus {
  state: string;
  description: string;
  time: string;
  /** The login that wrote it, or `''` where the host names none. */
  writer: string;
}

/**
 * Reads the git host — the FOREIGN source of truth about pull requests.
 *
 * Foreign state carries its askability apart from its answer, which is why
 * every operation returns a `PortResult`: a capability this host structurally
 * lacks is permanently `unaskable`, while an expired token is a `failed` call
 * that will succeed once somebody logs in.
 *
 * IT IS NOT A TRACKER, AND IT IS NOT A BUILD PIPELINE. Both used to sit here
 * and both now have their own port. Which tracker a repository uses is declared independently of
 * its git host, so a repository whose code lives with one vendor and whose
 * tickets live with another was asking two foreign services through one
 * interface — visible in this port's own text, which reported `unaskable`
 * *where the host has no tracker at all*: one interface saying *not my
 * department* about a capability belonging to a different service.
 *
 * THE BUILD PIPELINE LEFT FOR THE SAME REASON. `runs` reached `gh` alone from
 * inside this port's adapter, so a team on Bitbucket and Jenkins had no check
 * state at all — not a wrong one, an ABSENT one, rendered as *no checks*. `CI`
 * is a config key declared independently of `Git host`, and the pipeline's
 * account, window and refusals are not this host's either.
 *
 * THIS PORT IS A CONNECTOR. It reaches a remote service with an account,
 * credentials and a rate limit behind it, where most adapters read git, the
 * process table and the filesystem and have none of those. So the limit
 * question below belongs here and must not be lifted onto every adapter — a
 * filesystem port has no budget to report. The tracker port carries its own,
 * because a tracker's account, window and refusals are not this host's.
 *
 * AND IT STILL NAMES NO TRANSPORT, NO ACCOUNT AND NO BUCKET. Every operation is
 * a question; which API answers it, under whose credentials, against which
 * bucket, is the adapter's own business. That is the property that makes adding
 * GitLab an adapter change rather than a domain change, and `limit` keeps it:
 * it does not take a bucket, it reports the ones the connector has.
 */
export interface Host {
  /**
   * Names the resolved backend.
   *
   * @returns the backend's own word, whichever host the adapter resolved.
   */
  backend(): Promise<PortResult<HostBackend>>;

  /**
   * Names the host user this machine is signed in as.
   *
   * Read from the host CLI's own configuration, so asking costs no request.
   *
   * @returns the user's login. `failed` where the configuration names no user;
   *   `unaskable` where this host stores none that can be read without a
   *   request. Never the word `unknown`, and never a workspace or owner name.
   */
  account(): Promise<PortResult<string>>;

  /**
   * Reads one PR, by number or by branch.
   *
   * @param ref - a PR number, or the branch a PR would belong to.
   * @param opts - `withChecks: true` reads the PR's `checks` as well. A
   *   Bitbucket host under `CI: jenkins` asks Jenkins for them only then and
   *   otherwise answers `checks: 'unknown'`; GitHub reads them either way.
   *   `repo` names the repository the PR lives in, for a cross-repo
   *   `owner/repo#N` slice-line reference. The adapter asks the checkout's
   *   own backend first and, on a clean miss only, the other drivable backend
   *   once (`rules/cross-repo-probe.ts`). The port takes no backend argument.
   * @returns the PR, or null where the host holds none for this ref.
   */
  prState(ref: string | number, opts?: { withChecks?: boolean; repo?: string }): Promise<PortResult<PrLookup>>;

  /**
   * Takes a PR out of draft.
   *
   * @param pr - the PR's number.
   * @returns `failed` where the host refused, carrying the host's own message.
   */
  prReady(pr: number): Promise<PortResult<void>>;

  /**
   * Closes a PR without merging it; Bitbucket declines it.
   *
   * @param pr - the PR's number.
   * @returns `failed` where the host refused; `unaskable` where the host CLI cannot be asked.
   */
  prClose(pr: number): Promise<PortResult<void>>;

  /**
   * Whether the host merged ANY PR for this branch.
   *
   * Reads the merge timestamp rather than the state — a merged PR reports
   * `CLOSED` — and asks about every PR on the branch rather than the newest,
   * because a newer unmerged PR in front of a real merge would otherwise
   * report the branch's work as unlanded.
   *
   * @param branch - the branch to ask about.
   * @param opts - `repo` names the repository the branch lives in. The adapter
   *   resolves its host as {@link Host.prState} does: a `not-merged` from the
   *   checkout's own backend asks the other drivable backend once.
   * @returns `merged`, `not-merged`, or `unknown` where the host could not say.
   */
  prMerged(branch: string, opts?: { repo?: string }): Promise<PortResult<MergedAnswer>>;

  /**
   * The merge commit of a branch's merged PR.
   *
   * THE COMMIT SURVIVES THE REF. A squash-merged branch loses its ref at merge,
   * so a caller asking what the branch changed has nothing to diff against —
   * measured on both slices that shipped empty on 2026-09-08. The merge commit
   * is what it reads instead, and the host is the only thing that can name it:
   * a squash rewrites the commits, so no subject, trailer or ancestry walk maps
   * the branch to it.
   *
   * @param branch - the branch to ask about.
   * @returns the sha, or `''` where no PR for this branch merged. `''` is an
   *   ANSWER; a host that could not be asked fails the result instead, because
   *   silence must not read as *carried nothing*.
   */
  prMergeCommit(branch: string): Promise<PortResult<string>>;

  /**
   * The head commit of every merged PR for a branch.
   *
   * Reads the merge timestamp, never the state, and asks about every PR on the
   * branch rather than the newest.
   *
   * @param branch - the branch to ask about.
   * @returns one sha per merged PR, newest first; empty where no PR for this
   *   branch merged. A host that could not be asked fails the result, so an
   *   empty list is never read from silence.
   */
  prMergedHeads(branch: string): Promise<PortResult<readonly string[]>>;

  /**
   * Every merged PR whose head is a branch: where it merged, with which
   * commit, and when.
   *
   * @param branch - the head branch to ask about.
   * @returns one entry per merged PR; empty where no PR for this branch
   *   merged. A host that could not be asked fails the result, so an empty
   *   list is never read from silence.
   */
  prMergeDests(branch: string): Promise<PortResult<readonly MergeDest[]>>;

  /**
   * Opens a PR for a branch.
   *
   * THE ONE WRITE ON THIS PORT, and the reason it is allowed here while
   * merging, reaping and killing are not is reversibility: a PR opened wrongly
   * is closed by whoever disagrees, and the branch, the worktree and the work
   * are untouched. Nothing else a fleet could do to a branch has that property.
   *
   * The head branch must already be pushed — this asks the host about refs the
   * host can see, and a branch that exists only on the machine has nothing to
   * open a PR from.
   *
   * @param request - the branch, the title and the body to open with.
   * @returns the PR's URL as the host printed it; `''` where the host opened
   *   one and said nothing about where it is.
   */
  prCreate(request: PrCreateRequest): Promise<PortResult<string>>;

  /**
   * Lists PRs.
   *
   * @param state - `open`, `merged`, `closed`, or `all`.
   * @param limit - how many to ask for; the host's own page size when omitted.
   * @param since - narrows to PRs the host has seen change since this stamp,
   *   the host's own rendering, passed through byte-for-byte; every PR when
   *   omitted.
   * @param rich - asks for each OPEN PR's `checks` and `draft` as well; a merged
   *   or closed PR reports `checks: 'unknown'`, since its checks cannot change
   *   and the rollup costs the host time in proportion to the rows it covers.
   * @returns the PRs, newest first.
   */
  prList(state: string, limit?: number, since?: string, rich?: boolean): Promise<PortResult<readonly Pr[]>>;

  /**
   * Lists PRs as a typed answer: the rows, one completeness word per asked
   * state, and the refusal.
   *
   * A failed or partial call is an answer, not a thrown error: its `refusal`
   * holds the kind and the connector's words, and {@link lastRefusal} holds the
   * same refusal.
   *
   * @param query - the state, the limit, the window and the fields to ask for.
   * @returns the listing; never rejects for a host refusal.
   */
  prListing(query: PrListingQuery): Promise<PrListing>;

  /**
   * What is this connector's limit, and how well does it know it?
   *
   * One reading per bucket the connector meters, each tagged `actual` where the
   * connector reported it, `predicted` where the adapter supplied a value from
   * experience, and `unknown` where it reports nothing and has nothing to
   * predict. **The adapter is the only place that could know**, which is what
   * removes the need for a connector table in Plot or a probe at setup.
   *
   * A `predicted` reading is `answered`, not `failed`. The adapter is not
   * breaking; it is telling the truth about what it knows.
   *
   * An empty list is an answer — this connector meters nothing. It is not
   * `free`: a caller reads the basis, and there is no reading to read.
   *
   * @returns one reading per bucket; `unaskable` where the connector cannot be
   *   asked at all.
   */
  limit(): Promise<PortResult<readonly LimitReading[]>>;

  /**
   * Records what a call observed, so a wrong prediction corrects itself.
   *
   * THE PIECE A STATIC DEFAULT CANNOT HAVE. A `throttled` refusal is evidence
   * the prediction was too high, and it lowers the value `limit` reports for
   * the rest of the session. A number shipped in Plot is stale the moment a
   * vendor changes it; a number corrected by the refusal it caused cannot be.
   *
   * Only a `predicted` reading moves. An `actual` one is what the connector
   * itself said, and overwriting a measurement with an inference from a burst
   * refusal would lose the measurement.
   *
   * The correction is the SESSION's — held in the adapter, gone when the
   * process ends. Where it is persisted is another slice's question.
   *
   * @param observed - what the call saw: `throttled` is the refusal.
   */
  observe(observed: LimitObservation): void;

  /**
   * Records one commit status, through the ONE writer that mints this host's
   * App credentials — see `plot-commit-status.ts`.
   *
   * GITHUB-ONLY TODAY. A host that cannot drive this write answers
   * `unaskable`, the same word a structurally absent capability always
   * answers with, and names why on {@link lastRefusal}.
   *
   * THIS PORT NAMES NO ISSUE, NO LABEL AND NO APP ID. Which App signs the
   * write, where its key lives, and which account it bills are the adapter's
   * business, read from `## Plot Config` only where the script already reads
   * them — never a second time from here.
   *
   * @param write - the commit, the state, the check name and what it reports.
   * @returns `true` once written; `unaskable` where this host cannot be asked
   *   to write a commit status; `failed` otherwise, with the reason in
   *   {@link lastRefusal}.
   */
  commitStatus(write: CommitStatusWrite): Promise<PortResult<true>>;

  /**
   * Posts one comment on a PR, through the signed-in CLI identity — unlike
   * {@link commitStatus}, which mints a dedicated App's credentials.
   *
   * KEYED BY PR NUMBER, NOT A COMMIT. A PR comment has no sha to attach to —
   * it is visible on the PR's timeline whichever commit is at its head when a
   * reader opens it.
   *
   * @param pr - the PR number to comment on.
   * @param body - the comment text, verbatim.
   * @param marker - when given, the PR comment holding this substring, posted by
   *   the same identity this call writes through, is edited to `body`, and a
   *   comment is posted only where none holds it — so a repeated call with the
   *   same marker leaves one comment. A marker held only by another
   *   participant's comment does not match, and a comment is posted instead. A
   *   failed edit fails and posts nothing. A failed listing — the marker search
   *   itself could not be read — fails and posts nothing, the same as a failed
   *   edit; it is never read as "no marker found". Absent, every call posts.
   * @returns `true` once written; `unaskable` where this host cannot be asked
   *   to comment on a PR; `failed` otherwise, with the reason in
   *   {@link lastRefusal}.
   */
  prComment(pr: number, body: string, marker?: string): Promise<PortResult<true>>;

  /**
   * What the host holds about a PR's review, read per context and never from
   * the folded checks. A PR whose CI is green and whose `plot/review` is
   * missing answers `absent`, not a pass.
   *
   * @param number - the PR to read.
   * @returns the reading; `unaskable` where this host cannot be asked;
   *   `failed` otherwise, with the reason in {@link lastRefusal}.
   */
  prReview(number: number): Promise<PortResult<PrReviewReading>>;

  /**
   * Every comment and review on a PR, read from every page, with the PR
   * author's login. The reading does not filter.
   *
   * @param number - the PR to read.
   * @returns the reading; `unaskable` where this host has no verified read
   *   (Bitbucket); `failed` where any page could not be read, with the reason
   *   in {@link lastRefusal}. A failed read is never an empty list.
   */
  prConversation(number: number): Promise<PortResult<PrConversationReading>>;

  /**
   * The PRs the host associates with one commit, whatever their age.
   *
   * A row carries `number`, `head`, `headSha`, `base`, `state`, `mergedAt`,
   * `mergeCommit`, `draft`, `url` and `author` as the host names them. The
   * fields the endpoint does not carry read as not asked: `mergeable` and
   * `checks` are `unknown`, `review` is `''` and `failingChecks` is empty.
   *
   * @param sha - the full commit sha to ask about.
   * @returns the PRs; an empty list where the host was asked and associates
   *   none. `unaskable` where this host cannot be asked (the shell transport),
   *   or where the host has not indexed the commit's PR links yet (Bitbucket
   *   HTTP 202 or 404), with the reason. `failed` where the request was
   *   refused or the answer did not parse, with the reason in
   *   {@link lastRefusal}. A failed read is never an empty list.
   */
  prsOfCommit(sha: string): Promise<PortResult<readonly Pr[]>>;

  /**
   * The login the Review app's `plot/review` statuses carry: `<slug>[bot]`.
   *
   * Reads `Review app` from the default branch's committed config
   * (`origin/<default>`, never the working tree), and resolves the App's slug
   * through `GET /app`. Does not fetch.
   *
   * @returns the login; `''` where no `Review app` key is declared or the
   *   backend keeps no writer (Bitbucket), which reads as unchecked;
   *   `unaskable` where `origin/<default>` is missing, the key cannot be read,
   *   the JWT does not sign or `GET /app` fails.
   */
  reviewWriter(): Promise<PortResult<string>>;

  /**
   * The restrictions the host holds on a branch, in the host's own words.
   *
   * A RESTRICTION IS A READING AND ITS ABSENCE IS NOT. An empty list means the
   * host was asked and holds none; a host that could not be asked (a token
   * without the scope answers HTTP 403, an adapter that does not drive this
   * backend) fails or answers `unaskable`, and a caller must not read either as
   * an empty list. Which words count as a restriction is
   * `rules/state-branch.ts`'s; this port names no vendor and no setting.
   *
   * @param branch - the branch to ask about, short name.
   * @returns one word per restriction kind found, unique; empty where the host
   *   holds none. `unaskable` where this host cannot be asked; `failed` where
   *   the call did not answer, with the reason in {@link lastRefusal}.
   */
  branchRestrictions(branch: string): Promise<PortResult<readonly string[]>>;

  /**
   * The CI workflow files the host holds on a branch: `.github/workflows/*.yml`
   * and `*.yaml` on GitHub, `bitbucket-pipelines.yml` on Bitbucket.
   *
   * An empty list is a reading: the host was asked and the branch holds no
   * workflow file. A host that could not be asked answers `unaskable` or
   * `failed`, and a caller must not read either as an empty list.
   *
   * @param branch - the branch to read, short name.
   * @returns the workflow file paths, sorted; empty where the branch holds none.
   *   `unaskable` where this host cannot be asked; `failed` where the call did
   *   not answer, with the reason in {@link lastRefusal}.
   */
  ciWorkflows(branch: string): Promise<PortResult<readonly string[]>>;

  /**
   * Why the most recent call did not answer, or null where it did.
   *
   * THE SENTENCE `PortResult` CANNOT CARRY, and the reason it is a second
   * reading rather than a third arm of that type: `PortResult` is the answer to
   * *do I hold a value*, which nine adapters answer and every caller reads. A
   * connector is the only port whose refusal has a DURATION in it — *"Please
   * wait 60 seconds"* — and lifting a sentence onto every filesystem port to
   * carry it would be the same mistake as lifting `limit`.
   *
   * Set by every operation on this port, so a caller reads it immediately after
   * the call it is about and never later. It is the SESSION's, held in the
   * adapter and gone when the process ends, exactly as `observe`'s corrections
   * are.
   *
   * @returns the last refusal, or null where the last call answered.
   */
  lastRefusal(): HostRefusal | null;
}
