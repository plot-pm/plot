import type { ReleaseHoldView } from '../entities/release-hold-person.ts';
import type { PasskeyRegistration } from './passkey-settings.ts';
import { APPROVE_PENDING, APPROVE_REGISTER_FIRST, releaseApprovable, type ReleaseApprovable, type ReleasePrReading } from './release-approvable.ts';
import { passkeyOriginReason } from './release-hold-person.ts';
import type { ReleaseHoldable } from './release-prepare.ts';

/** The wording of a disabled button while the board's payload carries no hold view. */
export const APPROVE_HOLD_UNREAD = 'the board has not read the release hold yet';

/** The wording of a disabled button where the hold view finds no open release PR into the default branch. */
export const APPROVE_NO_DEFAULT_ROW = 'no open release PR into the default branch';

const HOLDABLE_REASON: Readonly<Record<Exclude<ReleaseHoldable, 'holdable'>, string>> = {
  'not-open': 'the release PR is not open',
  'not-release-branch': 'the PR is not a release PR',
  'not-into-default-branch': 'the release PR is not into the default branch',
  'no-head': 'the release PR has no head commit yet',
  'checks-not-counted': 'CI has not passed on the release head',
  'review-failed': 'the review failed on the release head',
  'review-writer-unchecked': 'the review on the release head is not yet checked',
  'release-head-foreign': 'the release head changes more than the version step writes',
};

/**
 * The state of the release cell's one button, "Approve release".
 *
 * A click takes the person hold, runs the passkey ceremony and approves, so the button is enabled only
 * where the hold and the approval both pass. Reads, in order: the origin through
 * {@link passkeyOriginReason}, the PR reading and its CI and review through {@link releaseApprovable},
 * the hold view's release row and its `releaseHoldable` word, then the passkey registration. A hold
 * that already holds does not disable the button.
 *
 * @param origin - the board page's origin, as `location.origin` reads it; absent skips the origin check.
 * @param passkey - the registration answer, `null` while unread or where the read failed. A `null`
 * answer skips the origin check and disables with {@link APPROVE_PENDING} last.
 * @param reading - the release PR's reading, or `null` where the row carries none.
 * @param holdView - the hold as the board reads it, or `null` where the payload carries none.
 * @returns `enabled`, or `disabled` with the first unmet condition's reason.
 */
export const releaseApproveButton = (
  origin: string | undefined,
  passkey: PasskeyRegistration | null,
  reading: ReleasePrReading | null,
  holdView: ReleaseHoldView | null,
): ReleaseApprovable => {
  const no = (reason: string): ReleaseApprovable => ({ state: 'disabled', reason });
  const away = origin === undefined || passkey === null ? null : passkeyOriginReason(origin, passkey.port, passkey.origins);
  if (away !== null) return no(away);
  const approvable = releaseApprovable(reading, { registered: true });
  if (approvable.state === 'disabled') return approvable;
  if (holdView === null) return no(APPROVE_HOLD_UNREAD);
  if (holdView.holdable === 'no-row') return no(APPROVE_NO_DEFAULT_ROW);
  if (holdView.holdable !== 'holdable') return no(HOLDABLE_REASON[holdView.holdable]);
  if (passkey === null) return no(APPROVE_PENDING);
  if (!passkey.registered) return no(APPROVE_REGISTER_FIRST);
  return { state: 'enabled', reason: '' };
};
