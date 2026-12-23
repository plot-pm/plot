import type { Pr } from '../entities/pr.ts';
import type { PrReviewReading } from '../ports/host.ts';
import type { Refs } from '../ports/refs.ts';
import { minHexLenFor } from '../adapters/host/min-hex-len.ts';
import { readsReleaseHead } from '../adapters/host/release-head-backend.ts';
import { reportsCiChecks } from '../adapters/host/reports-ci-checks.ts';
import { handMergeAt, type HandMergePorts, type HandMergeRefusal } from './hand-merge.ts';
import { RELEASE_BRANCH } from '../rules/release-branch.ts';
import { ciCounted } from '../rules/release-checks-counted.ts';
import { releaseHeadVerdict, type ReleaseHeadReading } from '../rules/release-head.ts';
import { checkedReview, reviewPasses } from '../rules/checked-review.ts';
import { sameCommit } from '../rules/same-commit.ts';
import { type Caller, type Outcome, decide, refuse } from './decision.ts';

/** The sha prefix to show in a refusal's detail text. */
const short = (sha: string | undefined): string =>
  sha === undefined || sha === '' ? 'none' : sha.slice(0, 12);

/**
 * Why `releaseApprove` refused. Each is the end of the action: nothing
 * merges, and no caller retries with the pin dropped.
 */
export type ReleaseApproveRefusal =
  | 'unattended'
  | 'person-unproven'
  | 'unaskable'
  | 'not-release-pr'
  | 'head-moved'
  | 'review-missing'
  | 'review-foreign-writer'
  | 'review-writer-unread'
  | 'checks-missing'
  | 'release-head-foreign';

/** What `releaseApprove` reads. Every reading is the host's, taken fresh for this call. */
export interface ReleaseApproveReadings {
  /** Who is asking for the approval; an unattended caller is refused before anything else is read. */
  readonly caller: Caller;
  /**
   * The user-verified passkey assertion behind this call: the credential id of
   * a verified WebAuthn assertion, or `'none'` where the entrance carries no
   * assertion. `'none'` refuses `person-unproven` whatever `caller` reads,
   * because `caller` is read from a process environment any local process can set.
   */
  readonly personProof: { readonly credentialId: string } | 'none';
  /**
   * The PR as the host answers now; null where the host holds none, and
   * `'unaskable'` where the host did not answer.
   */
  readonly pr: Pr | null | 'unaskable';
  /**
   * The `plot/review` state on the pinned head, re-asked through the host and
   * never folded from the checks rollup. `'unaskable'` where the read failed.
   */
  readonly review: PrReviewReading | 'unaskable';
  /**
   * The Review app's bot login `plot/review` is judged against: `''` where no
   * writer is declared, and `'unaskable'` where it could not be resolved.
   * Absent reads as `''`.
   */
  readonly reviewWriter?: string | 'unaskable';
  /**
   * Whether a Review app is configured. `false` skips the review check, so no
   * `review-missing` and no writer refusal applies. Absent reads as `true`.
   */
  readonly reviewApp?: boolean;
  /**
   * Whether the PR's CI-only rollup is asked of this host. `false` on a host
   * whose `pr-state` carries none (Bitbucket, Jenkins), where `checks-missing`
   * does not apply.
   */
  readonly ciAsked: boolean;
  /**
   * What the pinned head changes against its merge base with the default
   * branch, read at the pinned sha and never at the branch name. Absent where
   * the host has no release workflows (Bitbucket, Jenkins): the check is skipped there.
   */
  readonly head?: ReleaseHeadReading;
}

/** What the caller asks for. */
export interface ReleaseApproveInput {
  /** The PR to approve. */
  readonly pr: number;
  /** The head commit the caller read the review for. */
  readonly sha: string;
  /** The hex-prefix floor {@link sameCommit} enforces for the `head-moved` check. */
  readonly minHexLen: number;
}

/** What a passing approval reports. Its merge is made through `handMergeAt`. */
export interface ReleaseApproveDetail {
  /** The PR approved. */
  readonly pr: number;
  /** The head commit the approval is pinned to. */
  readonly sha: string;
  /** True where the host already holds the PR merged: nothing merges, and the finish resumes. */
  readonly alreadyMerged: boolean;
}

/**
 * Decides whether a release PR may be approved and merged at the commit the
 * caller read.
 *
 * Refuses `unattended` before any other reading, the same way `merge` does,
 * then `person-unproven` where `readings.personProof` is `'none'`, and `unaskable` where the host did not answer for the PR.
 * Where `readings.head` is present, a head that changes a path or a line the
 * changesets version step does not write refuses `release-head-foreign`, and
 * an empty or unread diff refuses `unaskable`.
 * A PR the host already holds merged on a release branch decides with
 * `alreadyMerged`, and no review or head is asked of it.
 *
 * Refuses `review-missing`, `review-foreign-writer` or `review-writer-unread`
 * only where `readings.reviewApp` is not `false`.
 *
 * Refuses `checks-missing` where the head's CI-only rollup is not a counted
 * success; see {@link ciCounted}. Skipped where the host reports no such rollup.
 *
 * @param readings - the host's PR answer and the review reading.
 * @param input - the PR, the head commit the caller read, and the sha floor.
 * @returns a decision, or the first refusal, naming the reading it saw.
 */
export const releaseApprove = (
  readings: ReleaseApproveReadings,
  input: ReleaseApproveInput,
): Outcome<ReleaseApproveDetail, ReleaseApproveRefusal> => {
  const no = (reason: ReleaseApproveRefusal, detail: string) => refuse('release-approve', reason, detail);
  if (readings.caller === 'unattended') {
    return no('unattended', `an unattended caller does not approve release PR #${input.pr}. Approval is reviewed as an action, and this one had no reviewer.`);
  }
  if (readings.personProof === 'none') {
    return no('person-unproven', `release PR #${input.pr} is approved with a passkey, and this call carries no verified assertion. Approve it with the release row's button on the board; nothing was merged.`);
  }
  const { pr } = readings;
  if (pr === 'unaskable') {
    return no('unaskable', `the host did not answer for PR #${input.pr}. A failed read is not an absent reading; nothing was merged.`);
  }
  if (pr === null || !RELEASE_BRANCH.test(pr.head)) {
    return no('not-release-pr', `PR #${input.pr} is not on a release branch. Only ${RELEASE_BRANCH} merges through release-approve.`);
  }
  if (pr.state === 'MERGED') {
    return decide('release-approve', [], { pr: input.pr, sha: input.sha, alreadyMerged: true });
  }
  const head = pr.headSha ?? '';
  if (!sameCommit(head, input.sha, input.minHexLen)) {
    const seen = short(head);
    return no('head-moved', `the head of PR #${input.pr} is ${seen}; the caller approved ${short(input.sha)}. Re-review the new head.`);
  }
  if (readings.reviewApp !== false) {
    const { review } = readings;
    const writer = readings.reviewWriter ?? '';
    const judged = review === 'unaskable' ? review : checkedReview(review, writer === 'unaskable' ? null : writer);
    const passes = reviewPasses(judged, head, { plain: 'review-missing', sameHead: (a, b) => sameCommit(a, b, input.minHexLen) });
    if (!passes.pass) {
      return no(passes.reason, `${passes.seen} for PR #${input.pr}. Run the review on this head, then approve again.`);
    }
  }
  if (readings.ciAsked && !(ciCounted(pr.ciChecks) && pr.checksSha === head)) {
    return no('checks-missing', `the CI checks the merge counts read '${pr.ciChecks ?? 'unreported'}' on ${short(pr.checksSha)} for PR #${input.pr}, head ${short(head)}. 'plot/review' alone satisfies no required check; a CI check must succeed on this head.`);
  }
  if (readings.head !== undefined) {
    const verdict = releaseHeadVerdict(readings.head);
    if (verdict.read === 'foreign') {
      return no('release-head-foreign', `the head ${short(head)} of PR #${input.pr} changes ${verdict.path}, which the changesets version step does not write. Nothing was merged.`);
    }
    if (verdict.read !== 'clean') {
      const why = verdict.read === 'empty'
        ? 'changes nothing against its merge base, so no version step ran'
        : 'could not be diffed against its merge base';
      return no('unaskable', `the head ${short(head)} of PR #${input.pr} ${why}. A failed read is not a clean head; nothing was merged.`);
    }
  }
  return decide('release-approve', [], { pr: input.pr, sha: input.sha, alreadyMerged: false });
};


/** What {@link releaseApproveAt} reports. */
export type ReleaseApproveResult =
  | { approved: true; pr: number; sha: string; alreadyMerged: boolean }
  | { approved: false; reason: ReleaseApproveRefusal | HandMergeRefusal; detail: string };

/** The ports one release approval needs: the hand merge's, and the refs that diff the head. */
export interface ReleaseApprovePorts extends HandMergePorts {
  /** Reads what the pinned head changes. */
  readonly refs: Pick<Refs, 'headChanges'>;
}

/**
 * Approves a release PR and merges it through {@link handMergeAt}.
 *
 * Asks the host for the PR, its review, the backend and the Review app's
 * login; reads the head's changes where the backend has release workflows;
 * decides through {@link releaseApprove}, which skips the review check where
 * the host names no Review app; then merges pinned to `sha`. Asks nothing of
 * the host for an unattended caller or a call with no passkey proof.
 *
 * @param ports - the host, the scripts, the hold store, the refs and the caller.
 * @param pr - the release PR.
 * @param sha - the head the person approved.
 * @param personProof - the verified passkey assertion, or `'none'`.
 * @returns the approval, or the first refusal.
 */
export const releaseApproveAt = async (
  ports: ReleaseApprovePorts,
  pr: number,
  sha: string,
  personProof: ReleaseApproveReadings['personProof'],
): Promise<ReleaseApproveResult> => {
  const asked = ports.caller === 'unattended' || personProof === 'none'
    ? null
    : await Promise.all([ports.host.prState(pr), ports.host.prReview(pr), ports.host.backend(), ports.host.reviewWriter()]);
  const otherHost = asked?.[2].ok === true && !readsReleaseHead(asked[2].value);
  const changes = asked === null || otherHost ? null : await ports.refs.headChanges(sha);
  const writer = asked?.[3].ok ? asked[3].value : 'unaskable';
  const out = releaseApprove(
    {
      caller: ports.caller,
      personProof,
      pr: asked?.[0].ok ? asked[0].value : 'unaskable',
      review: asked?.[1].ok ? asked[1].value : 'unaskable',
      reviewWriter: writer,
      reviewApp: writer !== '',
      ciAsked: asked?.[2].ok === true && reportsCiChecks(asked[2].value),
      ...(changes === null ? {} : { head: changes.ok ? changes.value : 'unaskable' as const }),
    },
    { pr, sha, minHexLen: minHexLenFor(asked?.[2].ok ? asked[2].value : '') },
  );
  if (out.outcome === 'refused') return { approved: false, reason: out.reason, detail: out.detail };
  if (out.detail.alreadyMerged) return { approved: true, pr, sha, alreadyMerged: true };
  const merged = await handMergeAt(ports, pr, sha, { release: true });
  if (!merged.merged) return { approved: false, reason: merged.reason, detail: merged.detail };
  return { approved: true, pr, sha, alreadyMerged: false };
};
