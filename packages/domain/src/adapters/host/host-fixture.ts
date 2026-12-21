import { correctForRefusal, type LimitReading } from '../../entities/limit.ts';
import type { Pr } from '../../entities/pr.ts';
import type {
  CommitStatusWrite,
  Host,
  HostBackend,
  HostRefusal,
  LimitObservation,
  MergedAnswer,
  MergeDest,
  PrCreateRequest,
  PrListing,
  PrLookup,
  PrConversationReading,
  PrReviewReading,
} from '../../ports/host.ts';
import { answered, failed, unaskable, type PortResult } from '../../port-result.ts';

/** The host a fixture answers as. */
export interface HostFixture {
  /** Which backend the fixture claims to be. */
  backend?: HostBackend;
  /** The branches the host reports as merged. Everything else is `not-merged`. */
  merged?: readonly string[];
  /** The head shas of each branch's merged PRs, keyed by branch, for `prMergedHeads`. */
  mergedHeads?: Readonly<Record<string, readonly string[]>>;
  /** The PRs `prList` reports, and `prState` looks up by number. */
  prs?: readonly Pr[];
  /**
   * The limit readings `limit` reports, before any correction.
   *
   * Empty by default, and that is an ANSWER: a fixture told nothing about
   * limits stands for a connector that meters nothing. It is not `free`, and a
   * caller reading it gets no reading rather than a reassuring number.
   */
  limits?: readonly LimitReading[];
  /**
   * Where every `prCreate` is recorded, in call order.
   *
   * A FIXTURE THAT ONLY ANSWERED COULD NOT PROVE IDEMPOTENCE. The whole claim
   * of the acting slice is that a second finding opens NOTHING, and the only
   * evidence for it is how many times the write was attempted — which a
   * read-only fixture discards. The caller supplies the array so it can read it
   * afterwards.
   */
  opened?: PrCreateRequest[];
  /**
   * Whether opening a PR fails.
   *
   * A host that refuses the write is a real case and a different one from a
   * host that opened nothing because nothing asked. Default is to succeed.
   */
  prCreateFails?: boolean;
  /**
   * The signed-in user `account` reports. Absent means the host names none,
   * which `account` answers as `failed`.
   */
  account?: string;
  /**
   * Where every `commitStatus` write is recorded, in call order.
   *
   * Same reasoning as {@link opened}: a test proving a write happened once,
   * and not twice, needs the attempts rather than just the latest answer.
   */
  commitStatuses?: CommitStatusWrite[];
  /**
   * Whether writing a commit status fails. Default is to succeed.
   */
  commitStatusFails?: boolean;
  /**
   * What `prReview` reports, keyed by PR number. A number not listed is a
   * failed read, so a test can prove an unreadable PR is named.
   */
  reviews?: Readonly<Record<number, PrReviewReading>>;
  /**
   * What `prConversation` reports, keyed by PR number. A number not listed is
   * a failed read, so a test can prove an unreadable conversation is named.
   */
  conversations?: Readonly<Record<number, PrConversationReading>>;
  /**
   * What `prsOfCommit` reports, keyed by commit sha. A sha not listed is a
   * failed read, so a test can prove an unreadable commit is named.
   */
  commitPrs?: Readonly<Record<string, readonly Pr[]>>;
  /**
   * What `branchRestrictions` answers: the restriction words, `[]` for a branch
   * holding none. Absent reads as a failed read, as an unlisted review does.
   */
  restrictions?: readonly string[];
  /** Makes `branchRestrictions` answer `unaskable`. */
  restrictionsUnaskable?: boolean;
  /**
   * What `ciWorkflows` answers: the workflow file paths, `[]` for a branch
   * holding none. Absent reads as a failed read, as absent restrictions do.
   */
  ciWorkflows?: readonly string[];
  /** What `reviewWriter` answers: the trusted bot login, `''` (the default) for unchecked. */
  reviewWriter?: string;
  /** Makes `reviewWriter` answer `unaskable`. */
  reviewWriterUnaskable?: boolean;
  /**
   * The PR comments `prComment` leaves, in post order.
   *
   * A call with a `marker` replaces the comment on that PR holding it, so the
   * array's length proves a repeated call edited rather than stacked. A call
   * without one appends, as every attempt did before markers.
   */
  prComments?: { pr: number; body: string }[];
  /**
   * Whether posting a PR comment fails. Default is to succeed.
   */
  prCommentFails?: boolean;
  /**
   * Whether this host answers `unaskable` for `prComment` — a backend that
   * cannot take PR comments at all, never a backend that tried and failed.
   * Default is to succeed.
   */
  prCommentUnaskable?: boolean;
  /**
   * Where every `prReady` call is recorded, in call order.
   *
   * Same reasoning as {@link opened}: a test proving the call happened once,
   * and not twice, needs the attempts rather than just the latest answer.
   */
  readied?: number[];
  /**
   * Whether `prReady` fails. A host that refuses the write is a real case.
   * Default is to succeed.
   */
  prReadyFails?: boolean;
  /** Where every `prClose` call is recorded, in call order. */
  closed?: number[];
  /** Whether `prClose` fails. Default is to succeed. */
  prCloseFails?: boolean;
}

/**
 * A `Host` that answers from values, reaching nothing.
 *
 * THE MOCK BOARD NEEDS ONE OR IT IS NOT A MOCK. `hostShell` spawns
 * `plot-host.sh`, so a composition root handing the shell adapter to
 * `mockEstate` would put a process on the path of a board whose whole promise
 * is that it serves fixtures — and it would be counted by the layering gate
 * that exists to stop exactly that.
 *
 * **A branch not listed as merged is `not-merged`, never `unknown`.** The
 * fixture KNOWS its estate: it was handed one. `unknown` is the answer a real
 * host gives when it could not be asked, and a fixture claiming it would let a
 * test assert against an uncertainty this adapter can never actually have.
 *
 * @param fixture - the estate to answer from.
 * @returns a `Host` backed by those values.
 */
export const hostFixture = (fixture: HostFixture = {}): Host => {
  const merged = new Set(fixture.merged ?? []);
  const prs = fixture.prs ?? [];
  const opened = fixture.opened ?? [];
  const commitStatuses = fixture.commitStatuses ?? [];
  const prComments = fixture.prComments ?? [];
  const readied = fixture.readied ?? [];
  // Mutable, because the correction rule is behaviour rather than a value and
  // the fixture must be able to show it. A fixture that always answered the
  // literal input could not stand in for an adapter that learns.
  let limits: readonly LimitReading[] = fixture.limits ?? [];
  return {
    backend: async (): Promise<PortResult<HostBackend>> =>
      answered(fixture.backend ?? 'github'),

    account: async (): Promise<PortResult<string>> =>
      fixture.account === undefined || fixture.account === ''
        ? failed()
        : answered(fixture.account),

    // BY NUMBER **OR BY BRANCH**, which is what the port says it takes. The
    // number half was the only one implemented until 2026-09-01, so a fixture
    // holding an open PR answered `null` when asked about its own branch —
    // and every branch-keyed assertion against it passed vacuously. Found by
    // the acting slice, whose whole claim is that a branch WITH a PR gets no
    // second one.
    prState: async (ref): Promise<PortResult<PrLookup>> =>
      answered(
        prs.find((pr) => String(pr.number) === String(ref) || pr.head === String(ref)) ?? null,
      ),

    prMerged: async (branch): Promise<PortResult<MergedAnswer>> =>
      answered(merged.has(branch) ? 'merged' : 'not-merged'),

    prMergeCommit: async (branch): Promise<PortResult<string>> =>
      // The declared PR's own sha, so a fixture states the merge commit in the
      // one place it states the PR. `''` where the branch has no merged PR,
      // which is the port's answer for *nothing merged*.
      answered(prs.find((pr) => pr.head === branch && pr.mergedAt !== null)?.mergeCommit ?? ''),

    prMergedHeads: async (branch): Promise<PortResult<readonly string[]>> =>
      // A branch absent from the table has no merged head — an answer.
      answered(fixture.mergedHeads?.[branch] ?? []),

    prMergeDests: async (branch): Promise<PortResult<readonly MergeDest[]>> =>
      // The declared PRs with this head that merged, so a fixture states the
      // destination in the one place it states the PR.
      answered(
        prs
          .filter((pr) => pr.head === branch && pr.mergedAt !== null)
          .map((pr) => ({ number: pr.number, base: pr.base, mergeCommit: pr.mergeCommit, mergedAt: pr.mergedAt ?? '' })),
      ),

    prCreate: async (request): Promise<PortResult<string>> => {
      opened.push(request);
      // RECORDED BEFORE IT REFUSES. A failed write was still an attempt, and a
      // test asserting that nothing asked twice must be able to see the second
      // ask even when the first one broke.
      if (fixture.prCreateFails === true) return failed();
      return answered(`https://example.invalid/pr/${opened.length}`);
    },

    prList: async (_state, limit): Promise<PortResult<readonly Pr[]>> =>
      answered(limit === undefined ? prs : prs.slice(0, limit)),

    // THE FIXTURE'S PRS IN THE ASKED STATE, whole below the limit: a fixture
    // holds every PR it was told about, so only a limit can cut its page.
    prListing: async (query): Promise<PrListing> => {
      const inState = prs.filter((pr) =>
        query.state === 'all' || pr.state === (query.state === 'open' ? 'OPEN' : 'MERGED'));
      const rows = query.limit === undefined ? inState : inState.slice(0, query.limit);
      const whole = query.limit === undefined || rows.length < query.limit;
      return {
        answer: 'answered',
        rows: rows.map((pr) => ({ ...pr })),
        complete: { [query.state]: whole ? 'whole' : 'possibly-truncated' },
        refusal: null,
      };
    },

    limit: async (): Promise<PortResult<readonly LimitReading[]>> => answered(limits),

    observe: (observed: LimitObservation): void => {
      limits = limits.map((reading) => correctForRefusal(reading, observed));
    },

    commitStatus: async (write: CommitStatusWrite): Promise<PortResult<true>> => {
      // RECORDED BEFORE IT REFUSES, as `prCreate` records before failing: a
      // test proving a second call wrote nothing must still see the attempt.
      commitStatuses.push(write);
      if (fixture.commitStatusFails === true) return failed();
      return answered(true);
    },

    prReview: async (number: number): Promise<PortResult<PrReviewReading>> => {
      const reading = fixture.reviews?.[number];
      return reading === undefined ? failed() : answered(reading);
    },

    prConversation: async (number: number): Promise<PortResult<PrConversationReading>> => {
      const reading = fixture.conversations?.[number];
      return reading === undefined ? failed() : answered(reading);
    },

    prsOfCommit: async (sha: string): Promise<PortResult<readonly Pr[]>> => {
      const prs = fixture.commitPrs?.[sha];
      return prs === undefined ? failed() : answered(prs);
    },

    branchRestrictions: async (): Promise<PortResult<readonly string[]>> => {
      if (fixture.restrictionsUnaskable === true) return unaskable();
      return fixture.restrictions === undefined ? failed() : answered(fixture.restrictions);
    },

    ciWorkflows: async (): Promise<PortResult<readonly string[]>> =>
      fixture.ciWorkflows === undefined ? failed() : answered(fixture.ciWorkflows),

    reviewWriter: async (): Promise<PortResult<string>> => {
      if (fixture.reviewWriterUnaskable === true) return unaskable();
      return answered(fixture.reviewWriter ?? '');
    },

    prComment: async (pr: number, body: string, marker?: string): Promise<PortResult<true>> => {
      // A refused call is still recorded as an attempt, as `commitStatus` does.
      if (fixture.prCommentUnaskable === true || fixture.prCommentFails === true) {
        prComments.push({ pr, body });
        return fixture.prCommentUnaskable === true ? unaskable() : failed();
      }
      const held = marker === undefined || marker === '' ? -1 : prComments.findIndex((c) => c.pr === pr && c.body.includes(marker));
      if (held >= 0) prComments[held] = { pr, body };
      else prComments.push({ pr, body });
      return answered(true);
    },

    prReady: async (pr: number): Promise<PortResult<void>> => {
      // Recorded before it refuses, as `prCreate` and `commitStatus` do: a
      // test proving a second call asks nothing must still see the attempt.
      readied.push(pr);
      if (fixture.prReadyFails === true) return failed();
      return answered(undefined);
    },

    prClose: async (pr: number): Promise<PortResult<void>> => {
      (fixture.closed ??= []).push(pr);
      if (fixture.prCloseFails === true) return failed();
      return answered(undefined);
    },

    // ALWAYS NULL, and that is the fixture being honest rather than
    // incomplete. Every operation above answers, so there is never a call this
    // could be about; a fixture that reported a refusal it did not make would
    // let a test assert a backoff no adapter had cause to take.
    lastRefusal: (): HostRefusal | null => null,
  };
};
