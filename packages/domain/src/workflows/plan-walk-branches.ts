import { mergeSubjectForms } from '../adapters/host/merge-subjects.ts';
import type { Pr } from '../entities/pr.ts';
import { answered, failed, type PortResult } from '../port-result.ts';
import type { Host, HostRefusal, PrLookup } from '../ports/host.ts';
import type { Containment, Refs } from '../ports/refs.ts';
import {
  branchState,
  namedSlices,
  type BranchReadings,
  type HostReach,
  type PrReading,
  type WaitsReading,
} from '../rules/branch-state.ts';
import { realCommits } from '../rules/empty-claim.ts';
import { bbThrottleCause, type BbThrottleCause } from '../rules/pr-status.ts';
import { refusalKindOfWords } from '../rules/refusal.ts';
import { maskSecrets } from '../rules/mask-secrets.ts';
import { encodeListingKey, type CarriedPrStates, type ReportedListingRow } from '../rules/carried-states.ts';
import { mergeDetectOf, mergedBySubject, type MergeDetect } from '../rules/merge-subject.ts';
import { ownerOfRemote } from '../rules/remote-owner.ts';
import type { Estate } from './plan-walk-estate.ts';
import { planIsFinished } from '../rules/plan-names-branch.ts';
import type { CrossRepoReference } from '../rules/cross-repo-reference.ts';
import { foreignPrMemo, type ForeignPrMemo } from './plan-walk-cache.ts';
import { BRANCH_NAME_REUSED, reusedSliceBranches } from '../rules/branch-reuse.ts';
import { indexSettlesBranch } from '../rules/tip-settled.ts';
import { foreignPrKey } from '../rules/cross-repo-reference.ts';
import { staleReadingAt, type StoreReadTimes } from '../rules/stale-reading.ts';
import { repoOfRemote, sliceForeignReference, sliceForeignRepo } from '../rules/slice-foreign-repo.ts';
import { slicePrNumber } from '../rules/slice-pr-number.ts';

/** How many merge commits the subject lookup walks, as the shell scan caps it. */
const MERGE_WALK = 20000;

/**
 * The effective merge walk cap: `PLOT_MERGE_SCAN_LIMIT` where it parses as a
 * positive integer, {@link MERGE_WALK} otherwise.
 *
 * The cap guards against a pathological history rather than saving time
 * (measured: cap 500 = 7.7ms, no cap = 11.8ms on 2000 merges), and a capped
 * walk reports `merge_detect=truncated` so an `open` it could not disprove
 * stays readable as such.
 *
 * @returns the number of merge commits to walk.
 */
export const mergeWalkLimit = (): number => {
  const raw = process.env.PLOT_MERGE_SCAN_LIMIT;
  if (raw === undefined || !/^\d+$/.test(raw)) return MERGE_WALK;
  const parsed = Number(raw);
  return parsed > 0 ? parsed : MERGE_WALK;
};

/** How many pull requests the host list asks for, as the shell scan caps it. */
const PR_LIST_LIMIT = 1000;

/** How many changed paths one branch reports. */
export const CHANGED_PATHS_CAP = 40;

/** The wordings a host CLI uses when it has no identity: the question was never put. */
const UNASKED_PATTERNS: readonly RegExp[] = [
  /token/i,
  /auth/i,
  /login/i,
  /credential/i,
  /not logged/i,
  /no git remotes?/i,
];

/** What the branch stage is asked. */
export interface BranchStageInput {
  /** The default branch's name, such as `main`. */
  mainBranch: string;
  /** The plan directory, such as `docs/plans/`. */
  planDir: string;
  /**
   * The PR listing the caller already holds. Where present, the stage calls
   * no `Host.prList`: `listed` answers each branch from `states`, and
   * `unread` reads every PR as `unreadable`, with `hostReach` the `reach` it
   * carries, or else `failed`, or `unasked` where `said` names a host that could not be asked. Where
   * absent, the stage asks the host for its list.
   */
  prs?: BranchStagePrs;
  /**
   * Whether the caller runs `--loose`: the stage then asks the host for the
   * rich list and records each branch's {@link PrDetail}.
   */
  loose?: boolean;
  /**
   * Called once per live plan, in plan order, as soon as that plan's branches
   * are read and before the next plan's are. The walk fails if the call throws.
   */
  onPlan?: (plan: string, branches: readonly BranchReading[]) => Promise<void> | void;
  /**
   * Whether the host may not be asked at all (`--offline` outside an offer):
   * the stage calls no `Host.prList` and no `Host.prState`, reads every PR as
   * `unreadable` with `hostReach` `unasked`, and asks `Host.backend` only where
   * a merge subject needs its form.
   */
  offline?: boolean;
  /**
   * Whether the stage asks `Host.prState` once per name the PR list does not
   * answer: each branch with no remote ref, and each `waits:` prerequisite.
   * A complete list answers `none` for a name it omits, and the name is not
   * asked unless `askAlways` is set. A failed or partial list does not stop
   * the asks. Absent or false, the list alone answers.
   */
  askAbsent?: boolean;
  /**
   * Foreign PR answers held across walks. Where given, the stage asks the host
   * of another repository for the PR a foreign slice line's arrow names even
   * without `askAbsent`, once per `owner/repo#N` per hold (see
   * {@link ForeignPrMemo}); `offline` and a backend of `none` still ask nothing.
   * Absent, a foreign PR is asked only under `askAbsent`, once per walk.
   */
  foreignPrs?: ForeignPrMemo;
  /** The wall clock in epoch milliseconds that {@link foreignPrs} is read at; defaults to `Date.now()`. */
  nowMs?: number;
  /** Under `askAbsent`, asks every name the list omits even where the list is complete. */
  askAlways?: boolean;
  /**
   * The repository the estate's plan files live in, as `owner/repo`, where
   * that is not this one (a `Plan source`). A slice line is then native only
   * where it names this repository; a line that places no repository reads
   * foreign, placed in `homeRepo` (`sliceForeignRepo`). Absent, the plans are
   * this repository's own.
   */
  homeRepo?: string;
  /**
   * The heads the PR index settles as merged, each to its merged rows' head
   * commits, as `indexSettledMergedTips` reads them. A branch of this
   * repository, or a `waits:` prerequisite, that `indexSettlesBranch` settles
   * reads `pr` `MERGED` before the listing is read or the host is asked, and
   * puts no host question. A head absent from the map changes no reading: the
   * index answers `MERGED` and never `none`. Absent, no branch reads from the
   * index.
   */
  indexSettled?: ReadonlyMap<string, readonly string[]>;
  /**
   * The foreign PRs the foreign PR store holds as merged, keyed as
   * `foreignPrKey` spells them. A foreign slice or prerequisite whose arrow
   * names a key in the set reads `foreignPr` `MERGED` before the memo is read
   * or the host is asked, `offline` included. A key absent from the set
   * changes no reading. Absent, no foreign PR reads from the store.
   */
  foreignMerged?: ReadonlySet<string>;
  /**
   * When the PR index and the foreign PR store read the answers they hold. A
   * branch whose own `pr` or `foreignPr` reads `MERGED` from a store while
   * `hostReach` is `throttled`, `secondary` or `failed` carries that store's
   * read time as {@link BranchReading.readingAge}. Absent, no branch carries one.
   */
  storeReadAt?: StoreReadTimes;
  /** How many pull requests each host list call asks for; {@link PR_LIST_LIMIT} where absent. */
  listLimit?: number;
}

/**
 * What the host's list said about one branch's PR, for the `--loose` readiness
 * question: a row with its state, check rollup and draft flag, or the reason
 * no row could be read.
 */
export type PrDetail =
  | 'no-host'
  | 'no-cache'
  | 'none'
  | { state: 'OPEN' | 'MERGED' | 'CLOSED'; checks: string; draft: boolean };

/** A PR listing handed to the branch stage instead of a host call. */
export type BranchStagePrs =
  | { kind: 'listed'; listing: CarriedPrStates }
  | { kind: 'unread'; said?: string; reach?: HostReach };

/** One branch of one plan, with every reading the branch rule takes. */
export interface BranchReading {
  /** The plan file the branch line sits in. */
  plan: string;
  /** The branch as the plan names it. */
  branch: string;
  /** The readings `branchState` takes. */
  readings: BranchReadings;
  /**
   * The commits the slice line names as its completion, each with whether the
   * default branch contains it. Empty where the line names none.
   */
  landed: ReadonlyArray<{ commit: string; contained: Containment }>;
  /**
   * The paths the branch changed against the default branch, at most
   * {@link CHANGED_PATHS_CAP}. Empty for a branch with no ref or no commit
   * ahead.
   */
  changedPaths: readonly string[];
  /**
   * The commits on the local branch `refs/heads/<branch>` that its remote ref
   * does not hold; 0 where either ref is absent or git cannot count them.
   * Read from refs, so a local branch no worktree holds is counted too.
   */
  localAhead?: number;
  /**
   * Whether a merge subject names the branch and every such merge predates the
   * plan, so the age rule refused it; a branch with a remote ref reads false.
   */
  subjectPredatesPlan?: boolean;
  /** The PR row the list held for the branch; present only under `input.loose`. */
  prDetail?: PrDetail;
  /**
   * When the stored answer the branch's `MERGED` reading came from was read,
   * ISO-8601 in UTC, where the host could not refresh it (`hostReach` is
   * `throttled`, `secondary` or `failed`). Absent on an answer the host gave
   * this walk, on every reading other than a stored `MERGED`, and where the
   * store's read time is missing or does not parse.
   */
  readingAge?: string;
  /**
   * `branch-name-reused` where another plan's slice names the same branch and
   * a merged PR or a merge subject answers it (`reusedSliceBranches`): the
   * branch's readings carry `nameReused`, so it reads `unknown` rather than
   * `merged`. Absent where nothing holds the branch, and on a line that names
   * commits, which its commits decide.
   */
  hold?: typeof BRANCH_NAME_REUSED;
}

/** What the branch stage reads: one entry per branch line of every live plan. */
export interface BranchStageReadings {
  /** The default branch's commit the stage read at; the estate's. */
  mainSha: string;
  /** The host's backend word, or `''` where it could not be read. */
  backend: string;
  /** The `origin` URL, or `''` where it could not be read. */
  origin: string;
  /** How far the PR list reached; every branch's `hostReach` carries the same word. */
  hostReach: HostReach;
  /**
   * Where a `throttled` reach came from, read from the refusal's words by
   * `bbThrottleCause`; absent where `hostReach` is not `throttled`.
   */
  hostCause?: BbThrottleCause;
  /**
   * What the host connector said when the PR list was refused: the first line
   * of its words, credentials masked, cut to {@link HOST_SAID_LIMIT}
   * characters. Present only where `hostReach` is `failed` or `unasked` and the
   * words are not empty.
   */
  hostSaid?: string;
  /** The merge commits the subject lookup walked, newest first. */
  merges: ReadonlyArray<{ sha: string; subject: string }>;
  /** Each plan file to the commit that first added it, for the plans that have one. */
  added: ReadonlyMap<string, string>;
  /** One entry per branch line, in plan order and then slice order. */
  branches: readonly BranchReading[];
  /**
   * The PR listing the stage held: read from the host or handed in. Absent
   * where no listing arrived, so a caller that reports it reports nothing.
   */
  listing?: { rows: readonly ReportedListingRow[]; complete: boolean; tracked: number };
}

/** The longest `hostSaid` the stage carries, in characters. */
export const HOST_SAID_LIMIT = 200;

/**
 * The `hostSaid` entry for a reach: the first line of the refusal's words,
 * masked, then cut.
 *
 * @param hostReach - how far the PR list reached.
 * @param said - what the connector said.
 * @returns `{ hostSaid }` for a `failed` or `unasked` reach with words, `{}` otherwise.
 */
const hostSaidOf = (hostReach: HostReach, said: string): { hostSaid?: string } => {
  if (hostReach !== 'failed' && hostReach !== 'unasked') return {};
  const text = maskSecrets(said.replace(/[\r\n][\s\S]*/, '')).slice(0, HOST_SAID_LIMIT).trim();
  return text === '' ? {} : { hostSaid: text };
};

/**
 * Classifies a failed host list call into the reach the branch rule takes.
 *
 * A `failed` or unnamed refusal is read by its words, so a spent quota or a
 * burst a connector did not type still reads `throttled` or `secondary`.
 *
 * @param kind - the refusal's kind, or `null` where the host named none.
 * @param said - what the connector said.
 * @returns the reach.
 */
const reachOfRefusal = (kind: HostRefusal['kind'] | null, said: string): HostReach => {
  const named = kind === 'failed' || kind === null ? refusalKindOfWords(said) : kind;
  if (named === 'throttled' || named === 'secondary') return named;
  if (kind === 'auth') return 'unasked';
  return UNASKED_PATTERNS.some((pattern) => pattern.test(said)) ? 'unasked' : 'failed';
};

/** Whether a host row says the PR merged: a `mergedAt` stamp, or the list's own `MERGED` word. */
const isMerged = (pr: Pr): boolean => pr.mergedAt !== null || pr.state === 'MERGED';

/** The rank of a PR state when several PRs share a head: open beats merged beats the rest. */
const rank = (pr: Pr): number => (pr.state === 'OPEN' ? 0 : isMerged(pr) ? 1 : 2);

/**
 * Reads one host PR row as the branch rule's word.
 *
 * @param pr - the row, or null where the host holds no PR.
 * @returns `OPEN`, `MERGED`, `CLOSED` or `none`.
 */
const readingOfPr = (pr: Pr | null): PrReading => {
  if (pr === null) return 'none';
  if (pr.state === 'OPEN') return 'OPEN';
  return isMerged(pr) ? 'MERGED' : 'CLOSED';
};

/**
 * Reads the branches of every live plan: the walk's second stage.
 *
 * GATHERS AND DECIDES NOTHING. Each entry carries the readings `branchState`
 * takes and the evidence `withPlanLandings` takes; the rules stay where they
 * are and the caller applies them. The one judgement made here is whether a
 * merge subject or a named commit counts as found, and only for a branch with
 * no remote ref: the ref check stays in front of the lookup, so
 * `mergeSubjectFound` is true only where `refTip` is `null`.
 *
 * AN UNREADABLE SNAPSHOT FAILS THE BEAT. The branch tips, the merge walk, the
 * plan additions, an ancestry batch or a commit range that cannot be read each
 * answer `failed`: a partial reading would show an
 * unreadable branch as `open`. A host that cannot be asked is not a snapshot
 * failure; it is spelled in `hostReach` and `pr`, as the rule expects.
 *
 * ANCESTRY IS BATCHED. The age rule's merge-versus-addition pairs and the
 * named commits' containment in the default branch go to {@link Refs.containsMany}
 * in one call. An `unknown` answer proves nothing.
 *
 * A changed-path list git cannot make reads as no changed paths: it is
 * evidence for a reader and decides no state.
 *
 * A WORKTREE ESTATE HAS NO DEFAULT-BRANCH REF. The stage then walks no merges,
 * reads no plan additions, asks no ancestry and counts no commits ahead:
 * `mainTip` is `null` and every named commit reads `unknown`.
 *
 * A PR LISTING THE CALLER HOLDS REPLACES THE HOST CALL. With `input.prs`
 * the stage calls no `Host.prList`; see {@link BranchStageInput.prs}.
 *
 * THE PER-NAME HOST QUESTIONS are bounded by names the listing cannot answer:
 * a branch with no remote ref, a prerequisite, and the PR a refless native
 * slice's line names (`→ #N` or `PR: #N`, read by `slicePrNumber`). Each named
 * PR is asked by number, in line order and once per walk, even where the
 * listing is complete. The first `MERGED` answer whose head is the slice's
 * branch moves `pr` and ends the asks for that slice. A
 * squashed slice whose line names no PR still reads `open` from a complete
 * listing; `→ commit <sha>` on its line proves it.
 *
 * THE STORES ANSWER FIRST. A branch the PR index settles as merged, and a
 * foreign PR the foreign PR store holds, read `MERGED` before the listing,
 * the memo or the host; see {@link BranchStageInput.indexSettled} and
 * {@link BranchStageInput.foreignMerged}.
 *
 * Conflicts are read after assembly, by {@link readBranchConflicts}: which
 * branches are asked depends on their assembled state.
 *
 * @param refs - the ref reader.
 * @param host - the git host.
 * @param estate - the estate stage's answer.
 * @param input - the configuration the stage needs.
 * @returns the readings, or a failure when any part of the snapshot is unreadable.
 */
export const readBranchReadings = async (
  refs: Refs,
  host: Host,
  estate: Estate,
  input: BranchStageInput,
): Promise<PortResult<BranchStageReadings>> => {
  const mainRef = `origin/${input.mainBranch}`;
  // A prefix, not a glob: `refs/remotes/origin/*` does not match a name with a
  // slash in it, so every `feature/...` branch would read as having no ref.
  const tips = await refs.branchTips(['refs/remotes/origin/']);
  if (!tips.ok) return failed<BranchStageReadings>();
  const tipOf = new Map(tips.value.map((tip) => [tip.branch, tip.sha] as const));
  // Local heads, for the commits a remote ref does not hold. A local read that
  // fails reads as no local heads: the count is evidence and decides no state.
  const localTips = await refs.branchTips(['refs/heads/']);
  const localTipOf = new Map(localTips.ok ? localTips.value.map((tip) => [tip.branch, tip.sha] as const) : []);

  // A worktree estate has no default-branch ref: no merge walk, no plan
  // additions, no ancestry and no commits ahead, as `plot-fleet-scan.sh` reads
  // `origin/<main>` when it does not resolve.
  const noMain = estate.source === 'worktree';
  const merges = noMain ? answered<ReadonlyArray<{ sha: string; subject: string }>>([]) : await refs.mergeSubjects(mainRef, mergeWalkLimit());
  if (!merges.ok) return failed<BranchStageReadings>();
  const additions = noMain ? answered<ReadonlyMap<string, string>>(new Map()) : await refs.planAdditions(mainRef, input.planDir);
  if (!additions.ok) return failed<BranchStageReadings>();

  // An offline stage asks the backend only for a merge subject's form: with no
  // merge commit to match, it makes no host call at all.
  const offline = input.offline === true;
  const backendAnswer = offline && merges.value.length === 0 ? null : await host.backend();
  const backend = backendAnswer !== null && backendAnswer.ok ? String(backendAnswer.value) : '';
  const originAnswer = await refs.remoteUrl('origin');
  const origin = originAnswer.ok ? originAnswer.value : '';
  const listLimit = input.listLimit ?? PR_LIST_LIMIT;

  let hostReach: HostReach = 'ok';
  let refusalSaid = '';
  let prListComplete = false;
  let listed = false;
  let heldPr: (branch: string) => PrReading | undefined = () => undefined;
  let listingRows: readonly ReportedListingRow[] = [];
  let detailOf: (branch: string) => PrDetail = () => 'no-host';
  if (offline || backend === 'none') {
    // A repository with no git host has no pull requests to ask about: the
    // question is never put, as `plot-fleet-scan.sh` reads a `none` backend.
    // Asked before `prs`, which a caller hands in for every backend.
    hostReach = 'unasked';
  } else if (input.prs?.kind === 'listed') {
    const { states, complete } = input.prs.listing;
    listed = true;
    prListComplete = complete;
    listingRows = input.prs.listing.rows;
    heldPr = (branch) => {
      const key = encodeListingKey(branch);
      const state = key === null ? undefined : states.get(key);
      if (state === undefined) return undefined;
      return state === 'OPEN' || state === 'MERGED' || state === 'CLOSED' ? state : 'unreadable';
    };
    // The listing's own words for `--loose`: a row with no rollup reads `unknown` checks.
    const rowOf = new Map(input.prs.listing.rows.map((row) => [row.key, row] as const));
    detailOf = (branch) => {
      const key = encodeListingKey(branch);
      const row = key === null ? undefined : rowOf.get(key);
      // A branch the listing names no row for has no rollup to read, as the shell's `pr_ready` read it.
      if (row === undefined) return 'no-cache';
      const state = row.state === 'OPEN' || row.state === 'MERGED' ? row.state : 'CLOSED';
      return { state, checks: row.checks === '-' ? 'unknown' : row.checks, draft: row.draft === 'true' };
    };
  } else if (input.prs?.kind === 'unread') {
    // What the host said when the caller's own read was refused: a host that
    // could not be asked at all is `unasked`, as `plot-fleet-scan.sh` read it.
    hostReach = input.prs.reach ?? reachOfRefusal('failed', input.prs.said ?? '');
    refusalSaid = input.prs.said ?? '';
  } else {
    // Open first, then settled: a PR that merges between the two calls carries an OPEN row and a MERGED one, and the rank keeps OPEN.
    // A failed open call decides alone; the settled call is not made.
    const open = await host.prList('open', listLimit, undefined, input.loose === true);
    const settled = open.ok && host.lastRefusal() === null ? await host.prList('settled', listLimit) : open;
    // A partial answer (exit 7) is `ok` with its refusal recorded; the listing is a whole answer or none, so a refusal discards the rows.
    // A row that names no head branch is not a PR row and is neither joined nor counted.
    const keyed = (rows: readonly Pr[]): readonly Pr[] => rows.filter((pr) => encodeListingKey(pr.head) !== null);
    const pages = open.ok && settled.ok && host.lastRefusal() === null ? [keyed(open.value), keyed(settled.value)] : null;
    const prByBranch = new Map<string, Pr>();
    if (pages !== null) {
      listed = true;
      const rows = pages.flat();
      prListComplete = rows.length > 0 && pages.every((page) => page.length < listLimit);
      for (const pr of rows) {
        const held = prByBranch.get(pr.head);
        if (held === undefined || rank(pr) < rank(held)) prByBranch.set(pr.head, pr);
      }
      listingRows = [...prByBranch.values()].map((pr) => {
        // A row the list carried no rollup for reads `unknown`; the report says `-`, as a plain row does.
        const rich = pr.checks !== 'unknown';
        return { key: encodeListingKey(pr.head) as string, state: pr.state, checks: rich ? pr.checks : '-', draft: rich ? String(pr.draft) : '-' };
      });
    } else {
      const refusal = host.lastRefusal();
      hostReach = reachOfRefusal(refusal?.kind ?? null, refusal?.said ?? '');
      refusalSaid = refusal?.said ?? '';
    }
    heldPr = (branch) => {
      const held = prByBranch.get(branch);
      return held === undefined ? undefined : readingOfPr(held);
    };
    detailOf = (branch) => {
      if (!listed) return 'no-host';
      const held = prByBranch.get(branch);
      if (held === undefined) return prListComplete ? 'none' : 'no-cache';
      return { state: held.state, checks: held.checks, draft: held.draft };
    };
  }
  const prFor = (branch: string): PrReading =>
    heldPr(branch) ?? (listed && prListComplete ? 'none' : 'unreadable');

  // THE ONE PER-NAME HOST QUESTION, and it is bounded by names the list cannot
  // answer: a branch with no remote ref (a squash merge deletes it) and a
  // prerequisite (its plan may be delivered and its ref gone). A branch with a
  // ref is never asked here, so a recreated name cannot inherit an earlier
  // merge. Each name is asked once per walk; a failed ask reads `unreadable`.
  // The PR a refless slice's line names is asked by number, below.
  const asked = new Map<string, PrReading>();
  const mayAsk = input.askAbsent === true && !offline && backend !== 'none';
  const askHost = async (branch: string): Promise<PrReading> => {
    const known = asked.get(branch);
    if (known !== undefined) return known;
    const answer = await host.prState(branch);
    const reading = answer.ok ? readingOfPr(answer.value) : 'unreadable';
    asked.set(branch, reading);
    return reading;
  };
  const askedPrFor = async (branch: string): Promise<PrReading> => {
    const held = heldPr(branch);
    if (held !== undefined) return held;
    if (!mayAsk || (listed && prListComplete && input.askAlways !== true)) return prFor(branch);
    return askHost(branch);
  };
  // A REFLESS SLICE ASKS THE PR ITS LINE NAMES, by number: a squash merge
  // deletes the ref and leaves no merge commit, and a complete listing that
  // lists per tracked branch omits the name. Each number is asked once per
  // walk, under the same gate as `askHost`. Only a `MERGED` answer whose head
  // is the slice's own branch counts; any other answer proves nothing.
  const askedNumbers = new Map<number, PortResult<PrLookup>>();
  const namedPrMerged = async (branch: string, number: number): Promise<boolean> => {
    let answer = askedNumbers.get(number);
    if (answer === undefined) {
      answer = await host.prState(number);
      askedNumbers.set(number, answer);
    }
    return answer.ok && answer.value !== null && answer.value.head === branch && readingOfPr(answer.value) === 'MERGED';
  };

  // THE STORE IS READ FIRST, for every name of this repository. A settled
  // merged row answers `MERGED` with no listing read and no host question; a
  // name with a ref is settled only where a merged row's head is its tip, so a
  // recreated name inherits no earlier merge. Silence asks as before.
  const indexSettled = input.indexSettled ?? new Map<string, readonly string[]>();
  const storeMerged = (name: string): boolean => indexSettlesBranch(indexSettled.get(name), tipOf.get(name) ?? null);
  const waitPrFor = async (name: string): Promise<PrReading> => (storeMerged(name) ? 'MERGED' : askedPrFor(name));

  // A FOREIGN BRANCH IS ASKED OF ITS OWN REPOSITORY, never of this one: by
  // `prState(N, { repo })` for the PR its arrow `→ owner/repo#N` names, the
  // question `deliverabilityOf` asks, and once per scan. A line with no arrow
  // puts no question, and neither does a stage that may put no per-name
  // question: `foreignAskable` is false, and a waiter reads `unreadable`.
  const thisRepo = repoOfRemote(origin);
  const foreignOf = new Map<string, { repo: string; reference: CrossRepoReference | null }>();
  for (const { record } of estate.plans) {
    for (const slice of record.slices) {
      for (const b of slice.branches) {
        const repo = b.line === undefined ? input.homeRepo ?? null : sliceForeignRepo(b.line, thisRepo, input.homeRepo);
        if (repo === null || foreignOf.has(b.branch)) continue;
        foreignOf.set(b.branch, { repo, reference: b.line === undefined ? null : sliceForeignReference(b.line, thisRepo, input.homeRepo) });
      }
    }
  }
  const mayAskForeign = mayAsk || (input.foreignPrs !== undefined && !offline && backend !== 'none');
  const foreignAskable = (branch: string): boolean => mayAskForeign && (foreignOf.get(branch)?.reference ?? null) !== null;
  const foreignAsked = input.foreignPrs ?? foreignPrMemo(Number.POSITIVE_INFINITY);
  const nowMs = input.nowMs ?? Date.now();
  const foreignMerged = input.foreignMerged ?? new Set<string>();
  // A FOREIGN MERGE THE STORE HOLDS asks nothing, offline included: the store
  // is read before the memo and before the host.
  const foreignStored = (branch: string): boolean => {
    const reference = foreignOf.get(branch)?.reference ?? null;
    return reference !== null && foreignMerged.has(foreignPrKey(reference));
  };
  const foreignPrFor = async (branch: string): Promise<PrReading> => {
    if (foreignStored(branch)) return 'MERGED';
    const reference = foreignOf.get(branch)?.reference ?? null;
    if (reference === null || !mayAskForeign) return 'unreadable';
    const key = foreignPrKey(reference);
    const known = foreignAsked.get(key, nowMs);
    if (known !== undefined) return known;
    const answer = await host.prState(reference.number, { repo: reference.repo });
    const reading: PrReading = answer.ok ? readingOfPr(answer.value) : 'unreadable';
    foreignAsked.set(key, reading, nowMs);
    return reading;
  };

  const live = estate.plans.filter((p) => !planIsFinished(p.record.phase));
  // A NAME ANOTHER PLAN'S SLICE ALSO NAMES holds where a merge answers it: the
  // merge may be the other plan's, so it settles nothing here.
  const reused = new Set(
    reusedSliceBranches(estate.plans.map((p) => p.record)).map((r) => `${r.plan}\t${r.branch}`),
  );
  const sliceNames = namedSlices(
    estate.plans.map((p) => ({
      phase: p.record.phase,
      slices: p.record.slices.flatMap((s) => s.branches.map((b) => ({ branch: b.branch, deferred: b.deferred }))),
    })),
  );

  const forms = mergeSubjectForms(backend);
  const owner = ownerOfRemote(origin);
  const mainTip = estate.mainSha;

  // Every ancestry question goes out in one batch: (merge, added) pairs for the
  // age rule, and (commit, main) pairs for the commits a slice line names.
  const pairs: Array<{ ancestor: string; descendant: string }> = [];
  const wanted: Array<{
    plan: string;
    branch: string;
    ageAt: number[];
    commitAt: Array<{ commit: string; at: number }>;
  }> = [];
  for (const { record } of live) {
    const added = additions.value.get(record.file) ?? null;
    for (const slice of record.slices) {
      for (const line of slice.branches) {
        const entry = { plan: record.file, branch: line.branch, ageAt: [] as number[], commitAt: [] as Array<{ commit: string; at: number }> };
        if (!tipOf.has(line.branch)) {
          if (added !== null) {
            for (const hit of mergedBySubject({ subjects: merges.value, branches: [line.branch], forms, owner })) {
              entry.ageAt.push(pairs.length);
              pairs.push({ ancestor: hit.sha, descendant: added });
            }
          }
          for (const commit of noMain ? [] : line.commits ?? []) {
            entry.commitAt.push({ commit, at: pairs.length });
            pairs.push({ ancestor: commit, descendant: mainTip });
          }
        }
        wanted.push(entry);
      }
    }
  }
  const contained = await refs.containsMany(pairs);
  if (!contained.ok) return failed<BranchStageReadings>();

  const branches: BranchReading[] = [];
  let at = 0;
  for (const { record } of live) {
    const planStart = branches.length;
    for (const slice of record.slices) {
      for (const line of slice.branches) {
        const entry = wanted[at++]!;
        const refTip = tipOf.get(line.branch) ?? null;
        const landed = noMain && refTip === null
          ? (line.commits ?? []).map((commit) => ({ commit, contained: 'unknown' as const }))
          : entry.commitAt.map(({ commit, at: i }) => ({ commit, contained: contained.value[i]! }));
        // A merge proves the branch only when it is NOT an ancestor of the
        // commit that added the plan: a merge that predates the plan belongs to
        // an earlier use of the name.
        const proven = entry.ageAt.some((i) => contained.value[i] === 'no');
        const predates = !proven && entry.ageAt.some((i) => contained.value[i] === 'yes');
        const commitsLanded = landed.length > 0 && landed.every((l) => l.contained === 'yes');

        let commitsAhead = 0;
        let realCommitsAhead = 0;
        let changedPaths: readonly string[] = [];
        if (refTip !== null && !noMain) {
          const range = await refs.commitSubjects(`${mainTip}..${refTip}`);
          if (!range.ok) return failed<BranchStageReadings>();
          commitsAhead = range.value.length;
          realCommitsAhead = realCommits(range.value);
          if (commitsAhead > 0) {
            // Evidence only: a diff git cannot make, such as a branch with no
            // merge base, reads as no changed paths, as `plot-fleet-scan.sh`'s
            // `changed_paths_of` reads it.
            const files = await refs.changedFiles(`origin/${line.branch}`, input.mainBranch);
            changedPaths = files.ok ? files.value.slice(0, CHANGED_PATHS_CAP) : [];
          }
        }
        let localAhead = 0;
        const localTip = localTipOf.get(line.branch);
        if (refTip !== null && localTip !== undefined && localTip !== refTip) {
          // By oid, as every main-relative range here: a name would be read again later.
          const ahead = await refs.commitSubjects(`${refTip}..${localTip}`);
          localAhead = ahead.ok ? ahead.value.length : 0;
        }
        const waits: WaitsReading[] = [];
        for (const name of line.waitsOn) {
          const foreign = foreignOf.get(name);
          waits.push(
            foreign === undefined
              ? { branch: name, pr: await waitPrFor(name), namedSlice: sliceNames.has(name) }
              : { branch: name, pr: await foreignPrFor(name), namedSlice: sliceNames.has(name), foreignRepo: foreign.repo },
          );
        }
        const foreignRepo = foreignOf.get(line.branch)?.repo ?? null;
        const ownStored = foreignRepo === null && storeMerged(line.branch);
        const reference = foreignOf.get(line.branch)?.reference ?? null;
        const readingAge = staleReadingAt(
          hostReach,
          ownStored
            ? input.storeReadAt?.index
            : foreignRepo !== null && reference !== null && foreignStored(line.branch)
              ? input.storeReadAt?.foreign?.get(foreignPrKey(reference))
              : undefined,
        );
        // A branch the index settles reads `MERGED` and asks nothing. Else a
        // branch with a ref answers from the list alone; a merge subject or a
        // landed commit already proves a refless one, so neither is asked. A
        // foreign branch is never asked of this repository's host. A refless
        // native branch the walk does not read as merged asks each PR its line
        // names, even where the listing is complete.
        const refless = !ownStored && refTip === null && !proven && !commitsLanded && foreignRepo === null;
        let pr: PrReading = ownStored ? 'MERGED' : refless ? await askedPrFor(line.branch) : prFor(line.branch);
        const named = refless && pr !== 'MERGED' && mayAsk && line.line !== undefined ? slicePrNumber(line.line) : [];
        for (const number of named) {
          if (await namedPrMerged(line.branch, number)) {
            pr = 'MERGED';
            break;
          }
        }
        // A REUSED NAME HOLDS ON THE QUEUE'S EVIDENCE: a merged PR answer, or a
        // merge subject that proves the refless branch. A line that names
        // commits is decided by those commits alone, as delivery decides it, so
        // a merge under the name holds nothing there.
        const nameReused = reused.has(`${record.file}\t${line.branch}`)
          && foreignRepo === null
          && (line.commits ?? []).length === 0
          && (pr === 'MERGED' || proven);
        branches.push({
          plan: record.file,
          branch: line.branch,
          readings: {
            ...(nameReused ? { nameReused: true } : {}),
            deferredByPlan: line.deferred,
            foreignRepo,
            ...(foreignRepo !== null && (foreignAskable(line.branch) || foreignStored(line.branch)) ? { foreignPr: await foreignPrFor(line.branch) } : {}),
            refTip,
            mainTip: noMain ? null : mainTip,
            mergeSubjectFound: refTip === null && (proven || commitsLanded),
            hostReach,
            pr,
            prListComplete,
            commitsAhead,
            realCommitsAhead,
            waits,
          },
          landed,
          changedPaths,
          localAhead,
          subjectPredatesPlan: predates,
          ...(input.loose === true ? { prDetail: detailOf(line.branch) } : {}),
          ...(readingAge === undefined ? {} : { readingAge }),
          ...(nameReused ? { hold: BRANCH_NAME_REUSED } : {}),
        });
      }
    }
    // A DELIVERY CANDIDATE ASKS THE HOST about its subject-proven branches: an
    // approved plan whose every non-deferred branch reads merged is next
    // delivered, and a delivery is refused while a subject alone proves a
    // branch. Asked only where the list arrived; a refused host is not asked.
    // A complete list that omits the branch is asked too: its `none` cannot
    // confirm a landing.
    if (record.phase === 'approved' && listed && mayAsk) {
      const own = branches.slice(planStart);
      const candidate = own.every((b) => b.readings.deferredByPlan || branchState({ ...b.readings, waits: [] }) === 'merged');
      for (let i = planStart; candidate && i < branches.length; i += 1) {
        const b = branches[i]!;
        if (!b.readings.mergeSubjectFound || b.readings.pr === 'MERGED' || b.readings.foreignRepo !== null) continue;
        branches[i] = { ...b, readings: { ...b.readings, pr: await askHost(b.branch) } };
      }
    }
    if (input.onPlan !== undefined) await input.onPlan(record.file, branches.slice(planStart));
  }

  const addedByPlan = new Map<string, string>();
  for (const { record } of live) {
    const added = additions.value.get(record.file);
    if (added !== undefined) addedByPlan.set(record.file, added);
  }
  return answered({
    mainSha: mainTip,
    backend,
    origin,
    hostReach,
    ...(hostReach === 'throttled' ? { hostCause: bbThrottleCause(refusalSaid) } : {}),
    ...hostSaidOf(hostReach, refusalSaid),
    merges: merges.value,
    added: addedByPlan,
    branches,
    ...(listed
      ? { listing: { rows: listingRows, complete: prListComplete, tracked: [...tipOf.keys()].filter((b) => b !== 'HEAD').length } }
      : {}),
  });
};

/** One assembled branch as {@link readBranchConflicts} reads it. */
export interface ConflictCandidate {
  /** The branch as the plan names it. */
  branch: string;
  /** The branch's assembled state. */
  state: string;
  /** Whether the remote holds a ref for the branch. */
  refHeld: boolean;
  /** Paths the branch changed against the default branch. */
  changedPaths: readonly string[];
}

/** The states whose branches carry unlanded work of their own. */
const CONFLICT_STATES: ReadonlySet<string> = new Set(['wip', 'claimed']);

/**
 * Reads which paths each branch with unlanded changes would conflict on when
 * merged into the default branch.
 *
 * Asks {@link Refs.conflictPaths} once per distinct branch, one at a time, whose state is
 * `wip` or `claimed`, whose remote ref exists and whose changed paths are not
 * empty. A branch outside that set, or one whose merge git cannot compute, is
 * absent from the answer: its conflicts are not known.
 *
 * @param refs - the ref reader.
 * @param mainBranch - the default branch's name, such as `main`.
 * @param candidates - the assembled branches.
 * @returns each asked branch to its conflicting paths; empty where it merges cleanly.
 */
export const readBranchConflicts = async (
  refs: Refs,
  mainBranch: string,
  candidates: readonly ConflictCandidate[],
): Promise<ReadonlyMap<string, readonly string[]>> => {
  const asked = [...new Set(
    candidates
      .filter((c) => CONFLICT_STATES.has(c.state) && c.refHeld && c.changedPaths.length > 0)
      .map((c) => c.branch),
  )];
  const known = new Map<string, readonly string[]>();
  for (const branch of asked) {
    const answer = await refs.conflictPaths(`origin/${mainBranch}`, `origin/${branch}`);
    if (answer.ok) known.set(branch, answer.value);
  }
  return known;
};

/**
 * The `merge_detect` word for a scan that reports the given plans.
 *
 * A refless branch of a reported plan is what the subject lookup asks about;
 * the walk counts as truncated where it read as many merges as its cap.
 *
 * @param stage - the branch stage's readings.
 * @param plans - the plan files the scan reports.
 * @returns the word.
 */
export const stageMergeDetect = (stage: BranchStageReadings, plans: ReadonlySet<string>): MergeDetect =>
  mergeDetectOf({
    subjects: stage.merges,
    forms: mergeSubjectForms(stage.backend),
    asked: stage.branches.some((b) => plans.has(b.plan) && b.readings.refTip === null),
    truncated: stage.merges.length >= mergeWalkLimit(),
  });
