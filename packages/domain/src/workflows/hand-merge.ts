import type { Pr } from '../entities/pr.ts';
import type { PrHoldReading } from '../entities/pr-hold-person.ts';
import type { Host, PrReviewReading } from '../ports/host.ts';
import type { PrHoldPersonStore } from '../ports/pr-hold-person.ts';
import type { Scripts } from '../ports/scripts.ts';
import type { PortResult } from '../port-result.ts';
import { minHexLenFor } from '../adapters/host/min-hex-len.ts';
import { checkedReview, reviewPasses } from '../rules/checked-review.ts';
import { prPersonHold } from '../rules/pr-hold-person.ts';
import { RELEASE_BRANCH } from '../rules/release-branch.ts';
import { sameCommit } from '../rules/same-commit.ts';
import type { Caller } from './decision.ts';

/** Why {@link handMerge} or {@link handMergeAt} refused. Each refusal merges nothing. */
export type HandMergeRefusal =
  | 'unattended'
  | 'unaskable'
  | 'pr-not-open'
  | 'release-pr'
  | 'head-moved'
  | 'person-hold'
  | 'pr-hold-unreadable'
  | 'checks-failing'
  | 'checks-pending'
  | 'default-branch-red'
  | 'default-branch-pending'
  | 'review-not-passed'
  | 'review-foreign-writer'
  | 'review-writer-unread'
  | 'host-refused';

/** The CI checks the host reports on the head of a branch. */
export interface BranchHeadChecks {
  /** The head commit the host names for the branch. */
  readonly sha: string;
  /** The checks on that commit; `none` where the host lists no check. */
  readonly checks: 'green' | 'pending' | 'failing' | 'none';
}

/** What {@link handMerge} reads. Every reading is the host's, asked for this call. */
export interface HandMergeReadings {
  /** Who asks. Only a person merges by hand. */
  readonly caller: Caller;
  /** The host's PR answer; `null` where it named no PR, `unaskable` where it did not answer. */
  readonly pr: Pr | null | 'unaskable';
  /** The person hold record of the PR; `unaskable` where the read failed. */
  readonly prHold: PrHoldReading | 'unaskable';
  /** The host's checks on the default branch head; `unaskable` where it did not answer. */
  readonly defaultBranch: BranchHeadChecks | 'unaskable';
  /** The Review app's login; `''` where no Review app is configured; `unaskable` where it was not resolved. */
  readonly reviewWriter: string | 'unaskable';
  /** The PR's `plot/review` reading; read only where a Review app is configured. */
  readonly review?: PrReviewReading | 'unaskable';
}

/** What the caller asks for. */
export interface HandMergeInput {
  /** The PR to merge. */
  readonly pr: number;
  /** The head commit the caller read; the merge is pinned to it. */
  readonly sha: string;
  /** The hex-prefix floor {@link sameCommit} enforces. */
  readonly minHexLen: number;
  /** True for the release approval, which merges a `changeset-release/` PR. */
  readonly release?: boolean;
}

/** A hand merge's decision: the PR's branch where it may merge, the refusal otherwise. */
export type HandMergeVerdict =
  | { readonly merge: true; readonly branch: string }
  | { readonly merge: false; readonly reason: HandMergeRefusal; readonly detail: string };

/** What {@link handMergeAt} reports. */
export type HandMergeResult =
  | { readonly merged: true; readonly pr: number; readonly sha: string; readonly branch: string }
  | { readonly merged: false; readonly reason: HandMergeRefusal; readonly detail: string };

/** The ports one hand merge needs. */
export interface HandMergePorts {
  /** The git host: the PR, its review and the Review app's login. */
  readonly host: Pick<Host, 'prState' | 'prReview' | 'reviewWriter' | 'backend'>;
  /** `plot-host.sh`: the default branch, its head checks, and the merge. */
  readonly scripts: Pick<Scripts, 'hostSaid'>;
  /** The person hold records. */
  readonly prHold: Pick<PrHoldPersonStore, 'read'>;
  /** Who asks. */
  readonly caller: Caller;
}

const short = (sha: string | undefined): string => (sha === undefined || sha === '' ? 'none' : sha.slice(0, 12));

/**
 * Decides whether a person may merge a PR at the head they read.
 *
 * Refuses, in this order: `unattended`; `unaskable` where the host gave no PR
 * answer or named no PR; `pr-not-open`; `release-pr` for a `changeset-release/`
 * PR unless `input.release`; `unaskable` where the PR has no head sha;
 * `head-moved`; `person-hold` or `pr-hold-unreadable`, and `unaskable` where
 * the hold read failed; `checks-failing` or `checks-pending` on the PR's CI
 * checks, and `unaskable` where the host reports none or reports them for
 * another commit; `default-branch-red` or `default-branch-pending` on the
 * default branch head, and `unaskable` where the host reports no check there;
 * and where a Review app is configured, `review-writer-unread`,
 * `review-foreign-writer` or `review-not-passed`.
 *
 * @param readings - the host's answers.
 * @param input - the PR, the head the caller read, and the sha floor.
 * @returns the PR's branch where the merge may run, else the first refusal.
 */
export const handMerge = (readings: HandMergeReadings, input: HandMergeInput): HandMergeVerdict => {
  const no = (reason: HandMergeRefusal, detail: string): HandMergeVerdict => ({ merge: false, reason, detail });
  const n = input.pr;
  if (readings.caller !== 'person') return no('unattended', `only a person merges PR #${n} by hand; nothing was merged.`);
  const { pr } = readings;
  if (pr === 'unaskable' || pr === null) {
    return no('unaskable', `the host gave no answer for PR #${n}. No answer is not an absent PR; nothing was merged.`);
  }
  if (pr.state !== 'OPEN') return no('pr-not-open', `PR #${n} reads ${pr.state}; nothing was merged.`);
  if (RELEASE_BRANCH.test(pr.head) && input.release !== true) {
    return no('release-pr', `PR #${n} is a release PR. It merges through release-approve; nothing was merged.`);
  }
  const head = pr.headSha ?? '';
  if (head === '' || pr.head === '') return no('unaskable', `the host named no head for PR #${n}; nothing was merged.`);
  if (!sameCommit(head, input.sha, input.minHexLen)) {
    return no('head-moved', `PR #${n} is at ${short(head)}; the caller read ${short(input.sha)}. Read the new head; nothing was merged.`);
  }
  if (readings.prHold === 'unaskable') return no('unaskable', `the hold record of PR #${n} did not read; nothing was merged.`);
  const hold = prPersonHold(n, readings.prHold);
  if (hold.holds) return no(hold.word, `PR #${n} is held: ${hold.reason}. Lift the hold first; nothing was merged.`);
  const checks = pr.ciChecks ?? pr.checks;
  const checksSha = pr.checksSha ?? '';
  if (checksSha !== '' && !sameCommit(checksSha, head, input.minHexLen)) {
    return no('unaskable', `the host reported checks on ${short(checksSha)}, not the head ${short(head)} of PR #${n}; nothing was merged.`);
  }
  if (checks === 'failing') return no('checks-failing', `the checks of PR #${n} fail on ${short(head)}; nothing was merged.`);
  if (checks === 'pending') return no('checks-pending', `the checks of PR #${n} still run on ${short(head)}; nothing was merged.`);
  if (checks !== 'green') {
    return no('unaskable', `the host reported no checks for PR #${n} ('${checks}'). No checks are not green; nothing was merged.`);
  }
  const main = readings.defaultBranch;
  if (main === 'unaskable' || main.checks === 'none') {
    return no('unaskable', `the host reported no checks on the default branch head; nothing was merged.`);
  }
  if (main.checks === 'failing') return no('default-branch-red', `the default branch head ${short(main.sha)} is red; nothing was merged.`);
  if (main.checks === 'pending') {
    return no('default-branch-pending', `the checks on the default branch head ${short(main.sha)} still run; nothing was merged.`);
  }
  const writer = readings.reviewWriter;
  if (writer !== '') {
    const review = readings.review ?? 'unaskable';
    const judged = review === 'unaskable' ? review : checkedReview(review, writer === 'unaskable' ? null : writer);
    const passes = reviewPasses(judged, head, { plain: 'review-not-passed', sameHead: (a, b) => sameCommit(a, b, input.minHexLen) });
    if (!passes.pass) return no(passes.reason, `${passes.seen} for PR #${n}; nothing was merged.`);
  }
  return { merge: true, branch: pr.head };
};

const asked = <T>(result: PortResult<T>): T | 'unaskable' => (result.ok ? result.value : 'unaskable');

const branchHeadChecksOf = (stdout: string): BranchHeadChecks | 'unaskable' => {
  try {
    const parsed = JSON.parse(stdout) as { sha?: unknown; checks?: unknown };
    const checks = ['green', 'pending', 'failing', 'none'].find((word) => word === parsed.checks) as BranchHeadChecks['checks'] | undefined;
    return typeof parsed.sha === 'string' && parsed.sha !== '' && checks !== undefined ? { sha: parsed.sha, checks } : 'unaskable';
  } catch {
    return 'unaskable';
  }
};

/**
 * Asks `plot-host.sh` for the default branch and the checks on its head.
 *
 * @param scripts - the script port.
 * @returns the head and its checks; `unaskable` where either answer failed, was empty or did not parse.
 */
export const defaultBranchChecks = async (scripts: Pick<Scripts, 'hostSaid'>): Promise<BranchHeadChecks | 'unaskable'> => {
  const name = await scripts.hostSaid(['default-branch']);
  const branch = name.answer === 'answered' ? name.stdout.trim() : '';
  if (branch === '') return 'unaskable';
  const checks = await scripts.hostSaid(['branch-checks', branch]);
  return checks.answer === 'answered' ? branchHeadChecksOf(checks.stdout.trim()) : 'unaskable';
};

/**
 * Merges a PR by hand, pinned to the head the person read.
 *
 * Asks the host for the PR with its checks, the default branch head's checks,
 * the Review app's login and, where one is configured, the PR's review; reads
 * the PR's hold record; and decides through {@link handMerge}. It reads no
 * stored default-branch reading, no settled reading and no stack verdict.
 * Immediately before the merge it asks for the PR's head again and refuses
 * `head-moved` where it moved, then merges through `plot-host.sh pr-merge
 * --match-head`. A merge the host refuses answers `host-refused` with the
 * host's words.
 *
 * @param ports - the host, the script port, the hold store and the caller.
 * @param pr - the PR number.
 * @param sha - the head commit the person read.
 * @param options - `release` for the release approval's merge of a `changeset-release/` PR.
 * @returns the merge, or the refusal.
 */
export const handMergeAt = async (
  ports: HandMergePorts,
  pr: number,
  sha: string,
  options: { readonly release?: boolean } = {},
): Promise<HandMergeResult> => {
  const refused = (reason: HandMergeRefusal, detail: string): HandMergeResult => ({ merged: false, reason, detail });
  if (ports.caller !== 'person') return refused('unattended', `only a person merges PR #${pr} by hand; nothing was merged.`);
  const [state, backend, writer, hold, main] = await Promise.all([
    ports.host.prState(pr, { withChecks: true }),
    ports.host.backend(),
    ports.host.reviewWriter(),
    ports.prHold.read(pr),
    defaultBranchChecks(ports.scripts),
  ]);
  const reviewWriter = asked(writer);
  const review = reviewWriter === '' ? undefined : asked(await ports.host.prReview(pr));
  const minHexLen = minHexLenFor(backend.ok ? backend.value : '');
  const verdict = handMerge(
    {
      caller: ports.caller,
      pr: asked(state),
      prHold: asked(hold),
      defaultBranch: main,
      reviewWriter,
      ...(review === undefined ? {} : { review }),
    },
    { pr, sha, minHexLen, ...(options.release === true ? { release: true } : {}) },
  );
  if (!verdict.merge) return refused(verdict.reason, verdict.detail);
  const again = await ports.host.prState(pr);
  const now = again.ok && again.value !== null ? again.value.headSha ?? '' : '';
  if (now === '') return refused('unaskable', `the host gave no head for PR #${pr} before the merge; nothing was merged.`);
  if (!sameCommit(now, sha, minHexLen)) {
    return refused('head-moved', `PR #${pr} moved to ${short(now)} after the read of ${short(sha)}; nothing was merged.`);
  }
  const merge = await ports.scripts.hostSaid(['pr-merge', String(pr), '--match-head', sha]);
  if (merge.answer !== 'answered') {
    const said = merge.said;
    if (/head-moved/.test(said)) return refused('head-moved', `the host refused PR #${pr}: ${said}`);
    return refused('host-refused', `the host refused to merge PR #${pr}: ${said}`);
  }
  return { merged: true, pr, sha, branch: verdict.branch };
};
