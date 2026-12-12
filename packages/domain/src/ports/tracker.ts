import type { Issue } from '../entities/issue.ts';
import type { LimitReading } from '../entities/limit.ts';
import type { PortResult } from '../port-result.ts';

/**
 * Which tracker answers — the scheme a repository declared, in its own word.
 *
 * Unvalidated, like the git host's own backend word. The domain holds no list of
 * tracker vendors, so a tracker it has never heard of reaches the connector
 * that might drive it rather than being refused by a type.
 *
 * `''` is a repository that declared none, and it is a real value rather than
 * an absence: a tracker nobody configured is a fact worth answering with, not
 * a question to route somewhere.
 */
export type TrackerScheme = string;

/**
 * What a tracker was told about itself, and where it lives.
 *
 * The address is never composed. A scheme that needs one and was given none is
 * a configuration the connector refuses rather than guesses at, because a
 * guessed base URL answers 404 and a 404 reads as an empty inbox.
 */
export interface TrackerConfig {
  /** The declared scheme; `''` where the repository declared no tracker. */
  scheme: TrackerScheme;
  /** The tracker's address, verbatim; `''` where none was given. */
  baseUrl: string;
}

/**
 * Whose budget a tracker's reads spend.
 *
 * The key the machine's budget record files a connector's calls under, so a
 * caller can tell whether two readers spend one budget. Two readers spend one
 * budget only where both fields are equal.
 */
export interface TrackerSpender {
  /** The connector's own name, as its limit readings and budget lines are tagged. */
  connector: string;
  /** The account the budget record keys this connector's lines by; null where it could not be read. */
  account: string | null;
}

/**
 * What a status write is told, and the whole of what Plot may say to a tracker.
 *
 * THE SUBJECT IS A PLOT ARTIFACT, not a tracker one. Plot names the PR it
 * moved and the status it moved it to; which ticket, card or item that
 * corresponds to is the tracker's own mapping and the connector's to resolve.
 * Widening this to a body, a label or an assignee is the mirror this port
 * exists to refuse; `IssueOpen` and `PlanStateWrite` are the other writes, and
 * each carries only a fact Plot itself produced.
 */
export interface StatusWrite {
  /** The pull request the status is about, as its address; `''` where there is none. */
  prUrl: string;
  /**
   * The issue the status is about, where the caller knows it — a plan's
   * `Issue:` line. A connector whose subject is an issue reads this before it
   * reads `prUrl`; one whose subject is a pull request answers `no-target`
   * where `prUrl` is empty.
   */
  issue?: string;
  /** The status to record, in the tracker's own vocabulary. */
  status: string;
}

/**
 * What came of a status write.
 *
 * `written`, `already`, `unreachable` and `no-target` are ALL answers, and
 * keeping them apart is the point. `already` is the issue holding the wanted
 * status before the write; `unreachable` is the status existing in the
 * workflow with no transition from the issue's current state; `no-target` is
 * a tracker that holds no board for this repository at all, configured and
 * reachable and with nowhere to put a status. A tracker that was never
 * declared never reaches this type at all, because the port answers
 * `unaskable` for it.
 *
 * A write that broke is a `PortResult` failure and is not a member here.
 */
export type StatusOutcome = 'written' | 'already' | 'unreachable' | 'no-target';

/** The plan phases whose state Plot reflects on an issue. */
export type PlanStatePhase = 'draft' | 'approved' | 'delivered' | 'released';

/** One HIGH-severity ticket the comment links, in the order it renders. */
export interface PlanHighTicket {
  /** The ticket's title, verbatim. */
  title: string;
  /** The ticket's URL. */
  url: string;
}

/**
 * What a plan-state write is told: the third write Plot may make.
 *
 * The write is one-way. Plot sets a `plan:*` label and posts one comment, and
 * no Plot code reads either back except the one read {@link Tracker.planStateWrite}
 * documents — git stays the source of truth for the phase.
 */
export interface PlanStateWrite {
  /** The issue's identifier, verbatim from the plan's `Issue:` line. */
  issue: string;
  /** The plan's phase. */
  phase: PlanStatePhase;
  /**
   * The plan's address at this phase: the plan PR's URL at `draft`, and while
   * the plan is not yet on the default branch; the plan file's path on the
   * default branch otherwise.
   */
  planLink: string;
  /** The release version; read for `released` and ignored otherwise. */
  version?: string;
  /**
   * The plan's merged-slice progress, rendered verbatim; absent where no
   * record of it could be read on this machine, which keeps the comment's
   * existing progress line rather than rendering none.
   */
  sliceProgress?: string;
  /**
   * The plan's open HIGH-severity tickets; absent where no ticket record
   * could be read on this machine (D6), which keeps the comment's existing
   * ticket lines rather than rendering none. An empty array, by contrast, is
   * a record that read and found no HIGH ticket open.
   */
  highTickets?: readonly PlanHighTicket[];
}

/**
 * What came of a plan-state write.
 *
 * `written` where the label, the comment and (at release) the close reached the
 * issue. `no-target` where the tracker was reached and takes no such write, or
 * the issue identifier names no issue. A write that broke is a `PortResult`
 * failure and is not a member here.
 */
export type PlanStateOutcome = 'written' | 'no-target';

/**
 * What an issue-open write is told: the whole of the second write Plot may make.
 */
export interface IssueOpen {
  /** The issue's title. */
  title: string;
  /** The issue's body, verbatim. */
  body: string;
  /** The labels to apply, verbatim; empty for none. */
  labels: readonly string[];
}

/**
 * What came of an issue-open write: the issue exists, and this is its identifier.
 *
 * The identifier is opaque, like `issueView`'s: a number on one tracker, a key on
 * another. A write that broke is a `PortResult` failure and is not a member here.
 */
export interface IssueOpenOutcome {
  outcome: 'opened';
  /** The new issue's identifier, as the tracker states it. */
  id: string;
}

/**
 * What came of an issue-label write.
 *
 * `labelled` where the add and the removals reached the issue. `no-target`
 * where the tracker was reached and takes no such write, or the identifier
 * names no issue. A write that broke is a `PortResult` failure and is not a
 * member here.
 */
export type IssueLabelOutcome = 'labelled' | 'no-target';

/**
 * What came of an issue-close write: `closed` where the issue is closed,
 * `no-target` where the identifier names no issue.
 */
export type IssueCloseOutcome = 'closed' | 'no-target';

/**
 * What came of a comment write: the comment exists on the issue it was addressed to.
 *
 * A write that broke is a `PortResult` failure and is not a member here.
 */
export interface IssueCommentOutcome {
  outcome: 'commented';
}

/**
 * The issues one paged read returned, whether it reached its end, and what it
 * spent.
 */
export interface IssueRead {
  /** The issues, without bodies. */
  issues: readonly Issue[];
  /** False where the read stopped at its limit, so more may exist. */
  complete: boolean;
  /**
   * The requests the read spent: the larger of the script calls it made and
   * `ceil(rows / page)`, where `page` is the rows one request of the
   * connector carries (`GH_PAGE_ROWS` for GitHub, because one `gh` call pages
   * inside its own process; `ISSUE_PAGE_ROWS` for Jira). At least 1.
   */
  pages: number;
}

/** The issues a tracker closed in a window: an {@link IssueRead}, newest close first. */
export type ClosedIssues = IssueRead;

/**
 * The start of the `unaskable` reason a {@link Tracker.versionRead} gives for a
 * version the tracker does not know. Every adapter that knows versions starts
 * that reason with it, and no other reason starts with it.
 */
export const VERSION_NOT_FOUND = 'version-not-found';

/** One tracker version, and the issues whose fix version names it. */
export interface VersionRead {
  /** The version's name, as the tracker names it. */
  name: string;
  /** Whether the tracker marks this version released. */
  released: boolean;
  /** The release date the tracker states, ISO-8601; null where it states none. */
  releaseDate: string | null;
  /** The issues whose fix version is this one, without bodies. */
  issues: readonly Issue[];
  /** False where the issue read stopped at its limit, so more may exist. */
  complete: boolean;
  /** The requests the read spent: one per project version list, plus the issue pages counted as {@link IssueRead.pages} is. */
  pages: number;
}

/**
 * Reads a tracker, and writes one fact back to it.
 *
 * A TRACKER IS NOT A GIT HOST, BUT ONE IMPLEMENTATION READS THROUGH IT.
 * `Tracker` is declared independently of the git host, so a repository whose
 * code lives with one vendor and whose tickets live with another has two
 * foreign services and needs two interfaces — that case keeps its own
 * account, credentials and budget. But a repository that named NO tracker and
 * tracks issues as git-host issues has only one foreign service, and
 * `trackerGitHost` answers that case by reading through the git host
 * connector's own budget rather than opening a second one nothing would
 * charge against. `unaskable` is kept for the one case left — a repository
 * that declared no tracker and has no git host to fall back to.
 *
 * MOST IMPLEMENTATIONS ARE CONNECTORS; `trackerGitHost` IS NOT ONE OF ITS OWN.
 * A tracker reaching a vendor directly is a remote service with an account,
 * credentials, a rate limit and a transport choice, which is what separates a
 * connector from an adapter reaching the local machine, and that
 * implementation owns its OWN budget. `trackerGitHost` reaches no vendor of
 * its own — it is built from `trackerReads` over the git host's existing
 * connector, tagged with that connector's backend word, so its `limit()`
 * reports the `host` bucket and no second budget is ever opened.
 *
 * THE WRITES ARE FOUR FACTS. Plot writes a status to the tracker it was told
 * about, opens an issue for a claim it refuted, comments on an issue it opened
 * itself, and reflects a plan's phase, its merged-slice progress and its open
 * HIGH tickets on the issue the plan answers through
 * {@link Tracker.planStateWrite}: one `plan:*` label, one comment rendering all
 * three, and, at release, a close. It writes nothing else — no edit of an
 * existing body beyond that one rendered comment, no other label on an
 * existing issue, no transition it was not asked for — and NO RULE READS A
 * `plan:*` LABEL OR THE PLAN COMMENT BACK, save the one read
 * {@link Tracker.planStateWrite} documents. A plan referencing an issue remains
 * Plot's record; the status and the label are reflections a person reads in
 * the tracker rather than in Plot.
 */
export interface Tracker {
  /**
   * Names the tracker this connector answers as.
   *
   * @returns the scheme and address it was configured with.
   */
  config(): TrackerConfig;

  /**
   * Lists the tracker's open issues, without their bodies.
   *
   * The body is omitted because this runs on a timer for every open issue, and
   * a body per issue per refresh buys nothing a caller needs to decide whether
   * an issue is worth a plan.
   *
   * @param limit - how many to ask for; the connector's own page when omitted.
   * @returns the issues; `unaskable` where the repository declared no tracker
   *   and has no git host to read issues from instead.
   */
  issueList(limit?: number): Promise<PortResult<readonly Issue[]>>;

  /**
   * Lists the tracker's open issues page by page, without bodies.
   *
   * A read that returns `limit` rows, or stops on a page token it has seen,
   * reports `complete: false`.
   *
   * @param limit - how many issues to read at most.
   * @returns the open issues in the tracker's order, whether the read reached
   *   its end, and the requests it spent; `unaskable` where no tracker can be
   *   asked.
   */
  issueListOpen(limit: number): Promise<PortResult<IssueRead>>;

  /**
   * Lists the tracker's open issues that carry `label` and whose title
   * contains `titleHas`, without their bodies.
   *
   * THE LABEL AND TITLE ARE BOTH ASKED OF THE TRACKER, not read off the rows:
   * an {@link Issue} carries no labels. The title match is a tracker-side
   * search, not an exact match: the caller still checks every returned
   * candidate itself (`findOpenReviewIssue` does this for a review follow-up
   * issue). This narrows a read whose subject is one entity named in the
   * title — a PR, say — to a bounded answer that does not grow with the whole
   * backlog a label-only read would.
   *
   * @param label - the label to filter by, verbatim.
   * @param titleHas - the text the title must contain, verbatim.
   * @param limit - how many issues to read at most.
   * @returns the issues, and whether the read reached its end; `unaskable`
   *   where no tracker can be asked or the declared one cannot search by title.
   */
  issueListWithTitle(label: string, titleHas: string, limit: number): Promise<PortResult<IssueRead>>;

  /**
   * Lists the issues the tracker closed at or after `since`, without bodies.
   *
   * Newest close first. A read that returns `limit` rows reports
   * `complete: false`, because a read that stopped has not told the caller
   * everything.
   *
   * @param since - the earliest closing time to include, ISO-8601.
   * @param limit - how many issues to read at most.
   * @returns the closed issues; `unaskable` with its reason where the tracker
   *   states no closing date (Bitbucket), a Jira tracker declares no
   *   `Ticket prefixes`, or no tracker can be asked.
   */
  issueListClosed(since: string, limit: number): Promise<PortResult<ClosedIssues>>;

  /**
   * Reads one tracker version, and the issues whose fix version names it.
   *
   * Three outcomes stay apart. A version the tracker does not know is
   * `unaskable` with a reason that starts `version-not-found:`; an
   * unreachable tracker is `failed`; a tracker that cannot be asked at all
   * (no version concept, no project scope, or none declared) is `unaskable`
   * with a reason that does not start `version-not-found`. An empty issue
   * list is a separate fact: the version exists and names no issue.
   *
   * A tracker that scopes a repository to several projects reads the version
   * in each of them and the issues of those projects only. The answer is
   * released only where every project's copy is, and carries the latest
   * release date any copy states.
   *
   * @param name - the version's name, verbatim — matched by the tracker, not by this port.
   * @param limit - how many of its issues to read at most.
   * @returns the version and its issues; `unaskable` where the version is
   *   unknown to the tracker, the tracker has no version concept, or no
   *   tracker was declared; `failed` where the tracker could not be reached.
   */
  versionRead(name: string, limit: number): Promise<PortResult<VersionRead>>;

  /**
   * Lists the issues, open or closed, changed at or after `since`, without
   * bodies.
   *
   * THE ONE READ A "NOTHING CHANGED" PASS CAN AFFORD. `issueListOpen` and
   * `issueListClosed` each read their whole set regardless of what moved
   * since the last pass; this reads only what moved, so a quiet repository
   * costs one request instead of the pages of both.
   *
   * @param since - the earliest change to include, ISO-8601.
   * @param limit - how many issues to read at most.
   * @returns the changed issues; `unaskable` with its reason where the
   *   tracker has no update filter (Bitbucket, unless its issue API gains
   *   one), a Jira tracker declares no `Ticket prefixes`, or no tracker can
   *   be asked.
   */
  issueListChanged(since: string, limit: number): Promise<PortResult<IssueRead>>;

  /**
   * Lists the issues assigned to the reader themselves, without bodies —
   * always person-scoped, even where {@link issueListOpen} is not.
   *
   * A Jira tracker with `Ticket prefixes` declared scopes its open read to the
   * declared projects rather than the reader, so this is the one read that
   * stays "my open tickets" on purpose: it is what `issueListOpen` sent before
   * the project scope existed. A tracker whose open read is always
   * person-scoped (no project-wide mode) answers `unaskable` — the caller
   * falls back to the open rows it already has.
   *
   * @param limit - how many issues to read at most; one page, no pagination.
   * @returns the reader's open issues; `unaskable` where this tracker has no
   *   separate person-scoped read, or no tracker can be asked.
   */
  issueListInbox(limit: number): Promise<PortResult<IssueRead>>;

  /**
   * Reads one issue, with its body.
   *
   * Fetched per click rather than per refresh: the body is what a person reads
   * to decide, so its cadence is a human's.
   *
   * @param id - the issue's identifier, opaque — equality only, because one
   *   tracker yields a number and another a key and only one of them is a
   *   number by accident of the vendor.
   * @returns the issue; `unaskable` where the repository declared no tracker
   *   and has no git host to read issues from instead.
   */
  issueView(id: string): Promise<PortResult<Issue>>;

  /**
   * Records one status against a pull request, and nothing else.
   *
   * THE FIRST OF TWO WRITES ON THIS PORT; {@link Tracker.issueOpen} is the
   * second. It is allowed where closing tickets is not, for the reason the
   * read-only rule was written to protect: a mirrored ticket ages into a lie,
   * while a status Plot itself just caused is the fact Plot is the authority
   * on. It is also idempotent by nature — the same status written twice is the
   * same status.
   *
   * A REPOSITORY WITH NO TRACKER ANSWERS `unaskable`, NEVER `written`. A silent
   * success here is the failure this operation exists to make impossible: it
   * would report a status reaching a tracker somebody configured while nothing
   * left the machine.
   *
   * @param write - the pull request and the status to record.
   * @returns `written` where the status reached the tracker; `already` where
   *   the issue already held it; `unreachable` where the status exists but no
   *   transition from the issue's current state reaches it; `no-target` where
   *   the tracker is reachable and holds no board at all to put it on;
   *   `unaskable` where no tracker was declared.
   */
  statusWrite(write: StatusWrite): Promise<PortResult<StatusOutcome>>;

  /**
   * Opens one issue, and nothing else.
   *
   * THE SECOND WRITE ON THIS PORT, for a different reason than `statusWrite`:
   * the issue states a fact Plot itself produced (a claim the verify workflow
   * refuted), not a copy of tracker state. It is NOT idempotent — the same call
   * twice opens two issues — and the port does not look for a duplicate. The
   * caller records what it opened.
   *
   * A REPOSITORY WITH NO TRACKER ANSWERS `unaskable`, NEVER `opened`, for the
   * reason `statusWrite` does.
   *
   * `failed` DOES NOT PROVE THAT NO ISSUE EXISTS. Where the request may have
   * reached the tracker — the call ended at its time bound or by a signal, or
   * the tracker answered with no identifier — `lastRefusal` starts with
   * `the issue may exist: `. A refusal without that prefix means the tracker
   * refused the request or was not reached.
   *
   * @param write - the title, body and labels of the issue.
   * @returns `opened` with the new issue's identifier; `unaskable` where no
   *   tracker was declared or the declared one cannot open issues; `failed`
   *   otherwise, with the reason in `lastRefusal`.
   */
  issueOpen(write: IssueOpen): Promise<PortResult<IssueOpenOutcome>>;

  /**
   * Adds one comment to an issue, and nothing else.
   *
   * THE THIRD WRITE ON THIS PORT, for the reason {@link Tracker.issueOpen} is
   * the second: the comment states a fact Plot produced (a review's findings on
   * a new head). It addresses an issue by the identifier `issueOpen` returned.
   * It is NOT idempotent — the same call twice adds two comments. A comment is
   * an append, so two concurrent writers cannot lose each other's text, which
   * an edit of the body cannot promise.
   *
   * A REPOSITORY WITH NO TRACKER ANSWERS `unaskable`, NEVER `commented`, for
   * the reason `statusWrite` does.
   *
   * @param id - the issue's identifier, as `issueOpen` returned it.
   * @param body - the comment text, verbatim.
   * @param marker - where given, the comment holding this marker is edited in
   *   place, else posted; the call is then idempotent. Absent, it always posts.
   * @returns `commented`; `unaskable` where no tracker was declared or the
   *   declared one cannot comment; `failed` otherwise, with the reason in
   *   `lastRefusal`.
   */
  issueComment(id: string, body: string, marker?: string): Promise<PortResult<IssueCommentOutcome>>;

  /**
   * Adds one label to an issue and removes the listed ones it carries, and
   * nothing else.
   *
   * THE FIFTH WRITE ON THIS PORT, and only for the one-off backfill that gives a
   * closed issue the `plan:released` label a release write missed. It creates
   * the label where the repository lacks it, and removes only the listed labels
   * the issue actually carries. It posts no comment and closes nothing.
   * Level-triggered: adding a label the issue holds is a no-op.
   *
   * A REPOSITORY WITH NO TRACKER ANSWERS `unaskable`, NEVER `labelled`, for the
   * reason `statusWrite` does. A Jira tracker takes a status and nothing else,
   * so it answers `no-target`.
   *
   * @param id - the issue's identifier, as the plan's `Issue:` line states it.
   * @param add - the label to add, verbatim.
   * @param remove - the labels to remove where the issue carries them.
   * @returns `labelled`; `no-target` where the tracker takes no such write;
   *   `unaskable` where no tracker was declared; `failed` otherwise, with the
   *   reason in `lastRefusal`.
   */
  issueLabel(id: string, add: string, remove: readonly string[]): Promise<PortResult<IssueLabelOutcome>>;

  /**
   * Closes one issue, and nothing else.
   *
   * THE SIXTH WRITE ON THIS PORT, and closing-only: it posts no comment, sets
   * no label and cannot reopen. Level-triggered: closing a closed issue is a
   * no-op.
   *
   * @param id - the issue's identifier.
   * @returns `closed`; `no-target` where the identifier names no issue;
   *   `unaskable` where no tracker was declared or the declared one cannot
   *   close issues; `failed` otherwise, with the reason in `lastRefusal`.
   */
  issueClose(id: string): Promise<PortResult<IssueCloseOutcome>>;

  /**
   * Whether {@link issueLabel} can write to this tracker, answered without a
   * call.
   *
   * @returns `answered(true)` where `issueLabel` reaches a GitHub issue;
   *   `unaskable`, with the reason, where this tracker takes no label write.
   */
  issueLabelReach(): PortResult<true>;

  /**
   * Reflects a plan's phase, progress and open HIGH tickets on an issue, and
   * nothing else.
   *
   * THE FOURTH WRITE ON THIS PORT, and ONE-WAY: it sets the issue's `plan:*`
   * label (replacing any previous `plan:*` label, so an issue carries one) and
   * keeps one comment rendering the phase, the slice progress and the HIGH
   * ticket links, editing it on a re-run rather than posting a second. A
   * `released` phase also names the version and closes the issue. The write is
   * level-triggered: it is skipped where the owed body matches the last body
   * written for this issue. No rule reads the label back.
   *
   * THE ONE SANCTIONED READ-BACK (D6): where `write.sliceProgress` or
   * `write.highTickets` is absent — no record of it could be read on this
   * machine — this write reads the issue's currently-posted marked comment to
   * recover its existing progress or ticket lines unchanged, rather than
   * rendering the body as if neither existed. Absent is not false. This is the
   * one place anything reads the plan comment back.
   *
   * A REPOSITORY WITH NO TRACKER ANSWERS `unaskable`, NEVER `written`, for the
   * reason `statusWrite` does. A Jira tracker takes a status and nothing else,
   * so it answers `no-target`.
   *
   * @param write - the issue, the phase, the plan's link, the release version,
   *   and, where known on this machine, the slice progress and HIGH tickets.
   * @returns `written`; `no-target` where the tracker takes no such write;
   *   `unaskable` where no tracker was declared; `failed` otherwise, with the
   *   reason in `lastRefusal`.
   */
  planStateWrite(write: PlanStateWrite): Promise<PortResult<PlanStateOutcome>>;

  /**
   * What is this connector's limit, and how well does it know it?
   *
   * ITS OWN, and that is why the operation is here rather than borrowed from
   * the git host. Two trackers reached from one repository have two accounts,
   * two tokens and two windows; a caller reading one connector's headroom to
   * pace calls against the other spends a budget it never measured.
   *
   * An empty list is an answer — this connector meters nothing. It is not
   * `free`: a caller reads the basis, and there is no reading to read.
   *
   * @returns one reading per bucket; `unaskable` where the connector cannot be
   *   asked at all.
   */
  limit(): Promise<PortResult<readonly LimitReading[]>>;

  /**
   * Why the most recent call did not answer, or null where it did.
   *
   * The sentence `PortResult` cannot carry. A connector's refusal has a
   * DURATION in it, and the connector is the only place that sentence exists.
   *
   * Set by every operation on this port, so a caller reads it immediately after
   * the call it is about and never later. It is the SESSION's, held in the
   * connector and gone when the process ends.
   *
   * @returns the last refusal, verbatim, or null where the last call answered.
   */
  lastRefusal(): string | null;

  /**
   * Names the budget this tracker's reads spend.
   *
   * Read from `plot-host.sh spend-rate`, which reads the machine's budget
   * record and asks no service. A record that cannot be read answers the
   * connector with a null account.
   *
   * @returns the connector and account; `unaskable` where the repository
   *   declared no tracker and has no git host to read issues from instead.
   */
  spender(): Promise<PortResult<TrackerSpender>>;
}
