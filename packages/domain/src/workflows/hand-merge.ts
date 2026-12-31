import type { Pr } from '../entities/pr.ts';
import type { PrHoldReading } from '../entities/pr-hold-person.ts';
import type { Host, PrReviewReading } from '../ports/host.ts';
import type { PrHoldPersonStore } from '../ports/pr-hold-person.ts';
import type { Scripts } from '../ports/scripts.ts';
import type { PortResult } from '../port-result.ts';
import { unaskable } from '../port-result.ts';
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

/**
 * Whether the repository declares CI: `undeclared` where the `CI` config key is
 * empty and the default branch holds no CI workflow file, `declared` where
 * either names one, `unaskable` where either read failed and neither names one.
 */
export type CiDeclaration = 'declared' | 'undeclared' | 'unaskable';

/**
 * Reads whether the repository declares CI from the `CI` config key and the
 * workflow files on the default branch.
 *
 * @param key - the `CI` key's value; `unaskable` where the config did not read.
 * @param workflows - the CI workflow files on the default branch; `unaskable` where the host did not answer.
 * @returns `declared` where either answer names CI, `undeclared` where both
 *   answered and name none, else `unaskable`.
 */
export const ciDeclarationOf = (
  key: string | 'unaskable',
  workflows: readonly string[] | 'unaskable',
): CiDeclaration => {
  if ((key !== 'unaskable' && key.trim() !== '') || (workflows !== 'unaskable' && workflows.length > 0)) return 'declared';
  return key === 'unaskable' || workflows === 'unaskable' ? 'unaskable' : 'undeclared';
};

/** What a merge rested on: green checks, or the host's own protection where the repository declares no CI. */
export type MergeGate = 'checks' | 'host-protection';

/**
 * The line a hand merge prints where it rested on the host's protection.
 *
 * @param pr - the merged PR's number.
 * @returns the line, with no trailing newline.
 */
export const hostProtectionLine = (pr: number): string =>
  `PR #${pr} merged with no CI declared (the CI key is empty and the default branch holds no workflow): the host's protection was the gate. Once a workflow is on the default branch, a merge needs green checks on the PR and on the default branch head.`;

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
  /** Whether the repository declares CI; absent reads as `unaskable`. */
  readonly ci?: CiDeclaration;
  /** Why the read of the CI workflow files failed, where it failed with a reason. */
  readonly ciUnread?: string;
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
  | { readonly merge: true; readonly branch: string; readonly gate: MergeGate }
  | { readonly merge: false; readonly reason: HandMergeRefusal; readonly detail: string };

/** What {@link handMergeAt} reports. */
export type HandMergeResult =
  | { readonly merged: true; readonly pr: number; readonly sha: string; readonly branch: string; readonly gate: MergeGate }
  | { readonly merged: false; readonly reason: HandMergeRefusal; readonly detail: string };

/** The ports one hand merge needs. */
export interface HandMergePorts {
  /** The git host: the PR, its review and the Review app's login. */
  readonly host: Pick<Host, 'prState' | 'prReview' | 'reviewWriter' | 'backend' | 'ciWorkflows'>;
  /** `plot-host.sh`: the default branch, its head checks, and the merge; `config` reads the `CI` key. */
  readonly scripts: Pick<Scripts, 'hostSaid' | 'config'>;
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
 * Where `readings.ci` is `undeclared` and `input.release` is not set, no check
 * on the PR and no check on the default branch head do not refuse, and the
 * verdict's `gate` is `host-protection`; failing and pending checks still
 * refuse. Otherwise `gate` is `checks`.
 *
 * Where `readings.ci` is `unaskable` and `readings.ciUnread` holds a reason,
 * the `unaskable` refusal for no checks on the PR, and the one for no checks
 * on a default branch head whose read answered, end with
 * `The CI workflow read failed: <reason>.`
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
  const noCi = readings.ci === 'undeclared' && input.release !== true;
  const lifted = noCi && checks === 'none';
  const ciUnread = readings.ci === 'unaskable' && readings.ciUnread !== undefined && readings.ciUnread !== '' ? ` The CI workflow read failed: ${readings.ciUnread}.` : '';
  if (checks !== 'green' && !lifted) {
    return no('unaskable', `the host reported no checks for PR #${n} ('${checks}'). No checks are not green; nothing was merged.${ciUnread}`);
  }
  const main = readings.defaultBranch;
  if (main === 'unaskable') return no('unaskable', `the host reported no checks on the default branch head; nothing was merged.`);
  if (main.checks === 'none' && !noCi) {
    return no('unaskable', `the host reported no checks on the default branch head; nothing was merged.${ciUnread}`);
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
  const gate: MergeGate = lifted || main.checks === 'none' ? 'host-protection' : 'checks';
  return { merge: true, branch: pr.head, gate };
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
 * Asks for the default branch, the checks on its head and, where `withCi`,
 * whether the repository declares CI.
 *
 * @param ports - the script port, with `config` for the `CI` key, and the host, with `ciWorkflows`.
 * @param withCi - whether to read the CI declaration.
 * @returns the head's checks, the declaration and, where the workflow read
 *   failed with a reason, that reason as `ciUnread`; without `withCi` the
 *   declaration is `unaskable`, and so is every reading where the default branch did not read.
 */
const defaultBranchReadings = async (
  ports: { readonly scripts: Pick<Scripts, 'hostSaid'> & Partial<Pick<Scripts, 'config'>>; readonly host?: Pick<Host, 'ciWorkflows'> },
  withCi: boolean,
): Promise<{ readonly checks: BranchHeadChecks | 'unaskable'; readonly ci: CiDeclaration; readonly ciUnread?: string }> => {
  const name = await ports.scripts.hostSaid(['default-branch']);
  const branch = name.answer === 'answered' ? name.stdout.trim() : '';
  if (branch === '') return { checks: 'unaskable', ci: 'unaskable' };
  const { config } = ports.scripts;
  const ciWorkflows = ports.host?.ciWorkflows;
  const [checks, key, workflows] = await Promise.all([
    ports.scripts.hostSaid(['branch-checks', branch]),
    withCi && config !== undefined ? config('CI', '').then(asked) : Promise.resolve('unaskable' as const),
    withCi && ciWorkflows !== undefined ? ciWorkflows(branch) : Promise.resolve(unaskable<readonly string[]>()),
  ]);
  const ciUnread = !workflows.ok && workflows.why === 'failed' ? workflows.reason : undefined;
  return {
    checks: checks.answer === 'answered' ? branchHeadChecksOf(checks.stdout.trim()) : 'unaskable',
    ci: ciDeclarationOf(key, asked(workflows)),
    ...(ciUnread === undefined ? {} : { ciUnread }),
  };
};

/**
 * Merges a PR by hand, pinned to the head the person read.
 *
 * Asks the host for the PR with its checks, the default branch head's checks,
 * the Review app's login and, where one is configured, the PR's review; reads
 * the PR's hold record; outside the release approval, reads the `CI` key and
 * the CI workflow files on the default branch; and decides through
 * {@link handMerge}. It reads no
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
    defaultBranchReadings(ports, options.release !== true),
  ]);
  const reviewWriter = asked(writer);
  const review = reviewWriter === '' ? undefined : asked(await ports.host.prReview(pr));
  const minHexLen = minHexLenFor(backend.ok ? backend.value : '');
  const verdict = handMerge(
    {
      caller: ports.caller,
      pr: asked(state),
      prHold: asked(hold),
      defaultBranch: main.checks,
      ci: main.ci,
      ...(main.ciUnread === undefined ? {} : { ciUnread: main.ciUnread }),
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
  return { merged: true, pr, sha, branch: verdict.branch, gate: verdict.gate };
};
