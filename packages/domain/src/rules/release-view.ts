import type { Checks } from '../entities/pr.ts';
import type { ReviewReading } from './checked-review.ts';
import { passkeyOriginReason, type PasskeyRegistration } from './passkey-settings.ts';
import { releaseApprovable } from './release-approvable.ts';
import { releaseOwesBooking } from './release-placement.ts';
import type { ReleaseUnbooked, ReleaseUnbookedAnswer } from './release-unbooked.ts';

/** The wording of every disabled action while the board has not read the release. */
export const RELEASE_VIEW_UNREAD = 'the board has not read the release yet';

/** The host's reading of the open release PR. */
export interface ReleaseViewPr extends ReviewReading {
  /** The PR number. */
  readonly number: number;
  /** The PR's branch, a `changeset-release/` branch. */
  readonly head: string;
  /** The PR's page on the host, or `''`. */
  readonly url: string;
  /** The rollup's colour without `plot/review` and `plot/main`; absent where the host did not report it. */
  readonly ciChecks?: Checks;
  /** The commit `ciChecks` was computed for. */
  readonly checksSha?: string;
}

/** What the board read for the release view. Each read is `'unaskable'` where it failed. */
export interface ReleaseViewReading {
  /** The open release PR; `'none'` where the host holds no open release PR. */
  readonly pr: ReleaseViewPr | 'none' | 'unaskable';
  /** The answer of `releaseUnbooked` over git. */
  readonly unbooked: ReleaseUnbookedAnswer;
  /** Whether a `Review app` is configured. */
  readonly reviewApp: boolean | 'unaskable';
  /** Whether the host reports a CI-only rollup (GitHub). */
  readonly ciAsked: boolean;
}

/** One action of the view: `enabled`, or `disabled` with the reason. The view never hides an action. */
export interface ReleaseViewAction {
  readonly state: 'enabled' | 'disabled';
  /** The missing condition for a `disabled` action; `''` otherwise. */
  readonly reason: string;
  /** The action's label. */
  readonly label: string;
}

/** The PR facts the view shows. */
export type ReleaseViewPrFacts =
  | { readonly state: 'unread' | 'unaskable' | 'none' }
  | {
    readonly state: 'open';
    readonly number: number;
    readonly url: string;
    readonly branch: string;
    /** The head's first 9 characters, or `''` where the head is unread. */
    readonly head: string;
    /** What CI reads on the head. */
    readonly checks: string;
    /** What `plot/review` reads on the head. */
    readonly review: string;
  };

/** The unbooked-release facts the view shows. */
export type ReleaseViewUnbooked =
  | { readonly state: 'unread' | 'unaskable' | 'none' }
  | { readonly state: 'owed'; readonly version: string; readonly status: string; readonly names: string };

/** What the release view shows. */
export interface ReleaseView {
  readonly pr: ReleaseViewPrFacts;
  readonly unbooked: ReleaseViewUnbooked;
  /** "Approve release": the passkey ceremony, then `POST /api/release-approve {pr, sha, assertion}`. */
  readonly approve: ReleaseViewAction & { readonly pr?: number; readonly sha?: string };
  /** "Book as Released": `POST /api/release-finish {version}`. */
  readonly finish: ReleaseViewAction & { readonly version?: string };
  /** The hand merge command, shown and never run; `''` where no PR head was read. */
  readonly merge: ReleaseViewAction & { readonly command: string };
}

/** What the page is doing now. */
export interface ReleaseViewProgress {
  /** The action whose request is in flight. */
  readonly running?: 'approve' | 'finish';
}

const short = (sha: string): string => sha.slice(0, 9);

const PR_REASON = {
  unread: RELEASE_VIEW_UNREAD,
  unaskable: 'the host did not answer for the release PR',
  none: 'no release PR is open',
} as const;

const UNBOOKED_REASON = {
  unread: RELEASE_VIEW_UNREAD,
  unaskable: 'the board could not read the release tag, sprints, plans or changesets',
  none: 'nothing is owed',
} as const;

const prFacts = (reading: ReleaseViewReading, pr: ReleaseViewPr): ReleaseViewPrFacts => {
  const head = pr.headSha ?? '';
  const onHead = (sha: string | undefined): boolean => head !== '' && sha === head;
  const checks = !reading.ciAsked ? 'CI not reported by this host'
    : pr.ciChecks === undefined || !onHead(pr.checksSha) ? 'CI not reported on the head' : `CI ${pr.ciChecks}`;
  const judged = pr.plotReviewJudged !== undefined && onHead(pr.plotReviewCheckedSha) ? pr.plotReviewJudged : pr.plotReview;
  const review = reading.reviewApp === false ? 'no Review app configured'
    : judged === undefined || judged === 'absent' || !onHead(pr.plotReviewSha) ? 'no review on the head' : `review ${judged}`;
  return { state: 'open', number: pr.number, url: pr.url, branch: pr.head, head: head === '' ? '' : short(head), checks, review };
};

const unbookedFacts = (unbooked: ReleaseUnbooked): ReleaseViewUnbooked => {
  const n = unbooked.plans.length;
  const held = n === 0 ? unbooked.sprintHeld : null;
  const sprint = unbooked.sprintOpen === null ? [] : [`sprint ${unbooked.sprintOpen} ${held === null ? 'open' : 'held open'}`];
  const names = [...(n > 0 ? [unbooked.plans.join(', ')] : []), ...sprint].join(' · ');
  return { state: 'owed', version: unbooked.version, status: `unbooked · ${unbooked.version} · ${n} plan${n === 1 ? '' : 's'}`, names };
};

const finishReason = (unbooked: ReleaseUnbooked, progress: ReleaseViewProgress): string | null => {
  const owes = unbooked.plans.length > 0 || unbooked.sprintOpen !== null;
  const held = unbooked.plans.length === 0 ? unbooked.sprintHeld : null;
  if (!owes) return UNBOOKED_REASON.none;
  if (held !== null) return `sprint ${held.slug} held open by unfinished Must: ${held.musts.join(', ')}; close it with /plot-sprint close`;
  if (progress.running === 'finish') return 'booking runs';
  return null;
};

const approveOf = (
  reading: ReleaseViewReading | null,
  passkey: PasskeyRegistration | null,
  origin: string | undefined,
  progress: ReleaseViewProgress,
): ReleaseView['approve'] => {
  const label = 'Approve release';
  const no = (reason: string): ReleaseView['approve'] => ({ state: 'disabled', reason, label });
  if (reading === null) return no(PR_REASON.unread);
  const { pr } = reading;
  if (pr === 'none' || pr === 'unaskable') return no(PR_REASON[pr]);
  if (reading.reviewApp === 'unaskable') return no('the board could not read whether a Review app is configured');
  const away = origin === undefined || passkey === null ? null : passkeyOriginReason(origin, passkey.port, passkey.origins);
  if (away !== null) return no(away);
  const approvable = releaseApprovable({ ...pr, open: true }, passkey, { review: reading.reviewApp, ci: reading.ciAsked });
  if (approvable.state === 'disabled') return no(approvable.reason);
  if (progress.running === 'approve') return no('the approval runs');
  return { state: 'enabled', reason: '', label, pr: pr.number, ...(pr.headSha === undefined ? {} : { sha: pr.headSha }) };
};

const finishOf = (reading: ReleaseViewReading | null, progress: ReleaseViewProgress): ReleaseView['finish'] => {
  const label = 'Book as Released';
  const no = (reason: string): ReleaseView['finish'] => ({ state: 'disabled', reason, label });
  if (reading === null) return no(UNBOOKED_REASON.unread);
  const { unbooked } = reading;
  if (unbooked === 'none' || unbooked === 'unaskable') return no(UNBOOKED_REASON[unbooked]);
  if (!releaseOwesBooking({ id: unbooked.version, kind: 'release', unbooked })) return no(UNBOOKED_REASON.none);
  const reason = finishReason(unbooked, progress);
  return reason === null ? { state: 'enabled', reason: '', label, version: unbooked.version } : { ...no(reason), version: unbooked.version };
};

const mergeOf = (reading: ReleaseViewReading | null): ReleaseView['merge'] => {
  const label = 'Merge by hand';
  if (reading === null) return { state: 'disabled', reason: PR_REASON.unread, label, command: '' };
  const { pr } = reading;
  if (pr === 'none' || pr === 'unaskable') return { state: 'disabled', reason: PR_REASON[pr], label, command: '' };
  if (pr.headSha === undefined) return { state: 'disabled', reason: "the board has not read the release PR's head yet", label, command: '' };
  return {
    state: 'disabled',
    reason: 'plot-ask.mjs merge refuses a release PR as release-pr; approve it with the passkey',
    label,
    command: `plot-ask.mjs merge ${pr.number} ${pr.headSha}`,
  };
};

/**
 * The Planning tab's release view: the open release PR, the release that still owes bookings, and
 * three actions.
 *
 * Approve reads, in order: an unread, unaskable or absent PR; an unread Review app answer; the origin
 * through {@link passkeyOriginReason}; then {@link releaseApprovable}, which skips the review criterion
 * where `reviewApp` is `false` and the CI criterion where `ciAsked` is `false`; then a running approval.
 * Book as Released reads the `releaseUnbooked` answer: `'none'` disables with `nothing is owed`,
 * `'unaskable'` with its own reason, and a sprint held open with no owed plan names the unfinished Must
 * items. The hand merge command names the PR's number and head; `plot-ask.mjs merge` refuses a release
 * PR as `release-pr`, so the action is `disabled` with that reason.
 *
 * @param reading - what the board read, or `null` where the payload carries no release reading.
 * @param passkey - the registration answer, `null` while unread or where the read failed.
 * @param origin - the page's origin, as `location.origin` reads it; absent skips the origin check.
 * @param progress - the action whose request is in flight.
 * @returns the facts and the three actions. An unread or unaskable read never reads as no release.
 */
export const releaseViewOf = (
  reading: ReleaseViewReading | null,
  passkey: PasskeyRegistration | null,
  origin: string | undefined,
  progress: ReleaseViewProgress = {},
): ReleaseView => {
  const pr: ReleaseViewPrFacts = reading === null ? { state: 'unread' }
    : typeof reading.pr === 'string' ? { state: reading.pr } : prFacts(reading, reading.pr);
  const unbooked: ReleaseViewUnbooked = reading === null ? { state: 'unread' }
    : typeof reading.unbooked === 'string' ? { state: reading.unbooked } : unbookedFacts(reading.unbooked);
  return {
    pr,
    unbooked,
    approve: approveOf(reading, passkey, origin, progress),
    finish: finishOf(reading, progress),
    merge: mergeOf(reading),
  };
};
