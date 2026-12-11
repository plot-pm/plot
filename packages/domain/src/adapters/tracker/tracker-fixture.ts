import type { Issue } from '../../entities/issue.js';
import { ISSUE_PAGE_ROWS } from '../../entities/issue-index.js';
import { GH_PAGE_ROWS } from '../../rules/listing-page.js';
import type { LimitReading } from '../../entities/limit.js';
import { answered, failed, unaskable, type PortResult } from '../../port-result.js';
import {
  VERSION_NOT_FOUND,
  type ClosedIssues,
  type IssueCommentOutcome,
  type IssueCloseOutcome,
  type IssueLabelOutcome,
  type IssueOpen,
  type IssueOpenOutcome,
  type IssueRead,
  type PlanStateOutcome,
  type PlanStateWrite,
  type StatusOutcome,
  type StatusWrite,
  type Tracker,
  type TrackerConfig,
  type TrackerSpender,
  type VersionRead,
} from '../../ports/tracker.js';

/** The tracker a fixture answers as. */
export interface TrackerFixture {
  /** Which scheme the fixture claims to be; `''` reads as no tracker declared. */
  scheme?: string;
  /** The fixture's address; `''` where it has none. */
  baseUrl?: string;
  /** The issues `issueList` reports, and `issueView` looks up by id. */
  issues?: readonly Issue[];
  /**
   * The issues `issueListInbox` reports; `undefined` answers `unaskable`,
   * matching a connector with no person-scoped read apart from the open one.
   */
  inbox?: readonly Issue[];
  /**
   * Where every `statusWrite` is recorded, in call order.
   *
   * A FIXTURE THAT ONLY ANSWERED COULD NOT PROVE A WRITE REACHED THE TRACKER.
   * The whole claim this port settles is that a declared tracker is written to
   * and an undeclared one is not, and the only evidence for either is how many
   * times the write was attempted — which a read-only fixture discards. The
   * caller supplies the array so it can read it afterwards.
   */
  written?: StatusWrite[];
  /**
   * What a status write answers with.
   *
   * `written` by default. `no-target` stands for a tracker that was reached and
   * holds nowhere to put the status, which is a real answer and a different one
   * from a write that broke.
   */
  outcome?: StatusOutcome;
  /** Where every `issueOpen` is recorded, in call order, before it can refuse. */
  opened?: IssueOpen[];
  /**
   * The issues `versionRead` reports for a version, keyed `fixVersion:<name>`;
   * a key absent here reports none.
   */
  labelled?: Readonly<Record<string, readonly Issue[]>>;
  /**
   * The open issues `issueListWithTitle` searches over, per label; a label
   * absent here reports none. The fixture filters by title substring itself,
   * the way GitHub's own search is not an exact match, so a test can assert
   * the caller still runs its own exact check over what the search returns.
   */
  titled?: Readonly<Record<string, readonly Issue[]>>;
  /** Whether `issueListWithTitle` fails outright. */
  issueListWithTitleFails?: boolean;
  /** Where `issueListWithTitle` answers `unaskable`, with this reason. */
  issueListWithTitleUnaskable?: string;
  /** Where every `issueComment` is recorded, in call order, before it can refuse. */
  commented?: { id: string; body: string; marker?: string }[];
  /** Whether a comment write fails outright. */
  issueCommentFails?: boolean;
  /** Where every `issueClose` is recorded, in call order, before it can refuse. */
  closed?: string[];
  /** Whether an issue-close write fails outright. */
  issueCloseFails?: boolean;
  /** Where every `planStateWrite` is recorded, in call order, before it can refuse. */
  planStates?: PlanStateWrite[];
  /** What a plan-state write answers with; `written` by default. */
  planStateOutcome?: PlanStateOutcome;
  /** Whether a plan-state write fails outright. */
  planStateWriteFails?: boolean;
  /** Where every `issueLabel` is recorded, in call order, before it can refuse. */
  labelWrites?: { id: string; add: string; remove: readonly string[] }[];
  /** Whether an issue-label write fails outright. */
  issueLabelFails?: boolean;
  /** Where set, `issueLabelReach` answers `unaskable` with this reason; `answered(true)` otherwise. */
  issueLabelUnreachable?: string;
  /** Whether an issue-open write fails outright. */
  issueOpenFails?: boolean;
  /** Whether a status write fails outright. */
  statusWriteFails?: boolean;
  /**
   * The versions `versionRead` answers from, keyed by name; a name absent
   * here answers `unaskable` with the `version-not-found` reason.
   */
  versions?: Readonly<Record<string, Omit<VersionRead, 'issues' | 'complete' | 'pages'>>>;
  /** The limit readings `limit` reports. */
  limits?: readonly LimitReading[];
  /** What `spender` reports; connector `fixture` and a null account by default. */
  spender?: TrackerSpender;
}

/**
 * The requests a read of `rows` rows spends: one per started page, at least 1.
 *
 * @param rows - the rows the read answered.
 * @param connector - the connector the fixture names; `github` pages at
 *   `GH_PAGE_ROWS` rows, every other connector at `ISSUE_PAGE_ROWS`.
 * @returns the requests spent.
 */
const pagesOf = (rows: number, connector: string): number =>
  Math.max(1, Math.ceil(rows / (connector === 'github' ? GH_PAGE_ROWS : ISSUE_PAGE_ROWS)));

/**
 * A `Tracker` that answers from values, reaching nothing.
 *
 * The connectors beside it spawn `plot-host.sh`, so a test asserting what
 * reaches a tracker needs one that reaches nothing — otherwise the assertion is
 * about whichever tracker the machine running the test happens to be
 * configured for.
 *
 * IT IS NOT `trackerNone`. That one stands for a repository with no
 * tracker and answers `unaskable` everywhere; this one stands for a tracker
 * that is there, and answers.
 *
 * @param fixture - the tracker to answer from.
 * @returns a `Tracker` backed by those values.
 */
export const trackerFixture = (fixture: TrackerFixture = {}): Tracker => {
  const issues = fixture.issues ?? [];
  const connector = fixture.spender?.connector ?? 'fixture';
  const written = fixture.written ?? [];
  const opened = fixture.opened ?? [];
  const commented = fixture.commented ?? [];
  const planStates = fixture.planStates ?? [];
  const labelWrites = fixture.labelWrites ?? [];
  const closedIds = fixture.closed ?? [];
  return {
    config: (): TrackerConfig => ({
      scheme: fixture.scheme ?? 'fixture',
      baseUrl: fixture.baseUrl ?? '',
    }),

    issueList: async (limit): Promise<PortResult<readonly Issue[]>> =>
      answered(limit === undefined ? issues : issues.slice(0, limit)),

    // Every fixture issue with a `closedAt` at or after `since`, newest first.
    issueListClosed: async (since, limit): Promise<PortResult<ClosedIssues>> => {
      const closed = issues
        .filter((issue) => issue.closedAt !== null && issue.closedAt >= since)
        .sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''));
      return answered({ issues: closed.slice(0, limit), complete: closed.length < limit, pages: pagesOf(Math.min(closed.length, limit), connector) });
    },

    // Every fixture issue with no `closedAt`, in fixture order.
    issueListOpen: async (limit): Promise<PortResult<IssueRead>> => {
      const open = issues.filter((issue) => issue.closedAt === null);
      return answered({ issues: open.slice(0, limit), complete: open.length < limit, pages: pagesOf(Math.min(open.length, limit), connector) });
    },

    // Every fixture issue with an `updatedAt` at or after `since`, in fixture
    // order; an issue with no `updatedAt` never matches, the same way a row
    // with none never wins a fold (`foldIssueRows`).
    issueListChanged: async (since, limit): Promise<PortResult<IssueRead>> => {
      const changed = issues.filter((issue) => issue.updatedAt !== undefined && issue.updatedAt >= since);
      return answered({ issues: changed.slice(0, limit), complete: changed.length < limit, pages: pagesOf(Math.min(changed.length, limit), connector) });
    },

    issueListInbox: async (limit): Promise<PortResult<IssueRead>> => {
      if (fixture.inbox === undefined) return unaskable('this fixture has no inbox configured');
      const inbox = fixture.inbox;
      return answered({ issues: inbox.slice(0, limit), complete: inbox.length < limit, pages: pagesOf(Math.min(inbox.length, limit), connector) });
    },

    issueView: async (id): Promise<PortResult<Issue>> => {
      const found = issues.find((issue) => issue.id === id);
      return found
        ? answered(found)
        : answered({ ...(issues[0] ?? ({} as Issue)), id, body: '' });
    },

    // A NAME ABSENT FROM `versions` IS NOT FOUND: `unaskable` with the
    // `version-not-found` reason, as the Jira adapter answers it.
    versionRead: async (name, limit): Promise<PortResult<VersionRead>> => {
      const version = fixture.versions?.[name];
      if (version === undefined) return unaskable(`${VERSION_NOT_FOUND}: this fixture has no version named '${name}'`);
      const withVersion = fixture.labelled?.[`fixVersion:${name}`] ?? [];
      // +1 for the version-existence check itself, the way `tracker-jira.ts`
      // counts one page per project's `version-list` call alongside the issue
      // pages: this fixture models exactly one project's worth of that check.
      return answered({
        ...version,
        issues: withVersion.slice(0, limit),
        complete: withVersion.length < limit,
        pages: pagesOf(Math.min(withVersion.length, limit), connector) + 1,
      });
    },

    statusWrite: async (write): Promise<PortResult<StatusOutcome>> => {
      // RECORDED BEFORE IT REFUSES. A failed write was still an attempt, and a
      // test asserting that an undeclared tracker was never written to must be
      // able to see an attempt that broke.
      written.push(write);
      if (fixture.statusWriteFails === true) return failed();
      return answered(fixture.outcome ?? 'written');
    },

    issueListWithTitle: async (label, titleHas, limit): Promise<PortResult<IssueRead>> => {
      if (fixture.issueListWithTitleUnaskable !== undefined) return unaskable(fixture.issueListWithTitleUnaskable);
      if (fixture.issueListWithTitleFails === true) return failed();
      const matching = (fixture.titled?.[label] ?? []).filter((issue) => issue.title.includes(titleHas));
      const found = matching.slice(0, limit);
      return answered({ issues: found, complete: found.length < limit, pages: pagesOf(found.length, connector) });
    },

    issueComment: async (id, body, marker): Promise<PortResult<IssueCommentOutcome>> => {
      // RECORDED BEFORE IT REFUSES, like `issueOpen`.
      commented.push(marker === undefined ? { id, body } : { id, body, marker });
      if (fixture.issueCommentFails === true) return failed();
      return answered<IssueCommentOutcome>({ outcome: 'commented' });
    },

    issueOpen: async (write): Promise<PortResult<IssueOpenOutcome>> => {
      // RECORDED BEFORE IT REFUSES, like `statusWrite`.
      opened.push(write);
      if (fixture.issueOpenFails === true) return failed();
      return answered<IssueOpenOutcome>({ outcome: 'opened', id: String(opened.length) });
    },

    issueLabel: async (id, add, remove): Promise<PortResult<IssueLabelOutcome>> => {
      // RECORDED BEFORE IT REFUSES, like `planStateWrite`.
      labelWrites.push({ id, add, remove });
      if (fixture.issueLabelFails === true) return failed();
      return answered('labelled');
    },

    issueClose: async (id): Promise<PortResult<IssueCloseOutcome>> => {
      // RECORDED BEFORE IT REFUSES, like `issueLabel`.
      closedIds.push(id);
      if (fixture.issueCloseFails === true) return failed();
      return answered('closed');
    },

    issueLabelReach: (): PortResult<true> =>
      fixture.issueLabelUnreachable === undefined ? answered(true) : unaskable(fixture.issueLabelUnreachable),

    planStateWrite: async (write): Promise<PortResult<PlanStateOutcome>> => {
      // RECORDED BEFORE IT REFUSES, like `statusWrite`.
      planStates.push(write);
      if (fixture.planStateWriteFails === true) return failed();
      return answered(fixture.planStateOutcome ?? 'written');
    },

    limit: async (): Promise<PortResult<readonly LimitReading[]>> =>
      answered(fixture.limits ?? []),

    // ALWAYS NULL, and that is the fixture being honest rather than incomplete.
    // Every operation above answers, so there is never a call this could be
    // about.
    lastRefusal: (): string | null => null,

    spender: async (): Promise<PortResult<TrackerSpender>> =>
      answered(fixture.spender ?? { connector: 'fixture', account: null }),
  };
};
