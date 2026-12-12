import type { ReleasePrReading } from '@plot-pm/domain/rules/release-approvable';
import { releaseHoldMessage, type ReleaseHoldResult } from '@plot-pm/domain/workflows/release-hold';
import type { AgentRow } from '../../contract/schema.ts';
import { assertWith, refusalWording } from './passkey.ts';
import { challenge, post } from './passkey-client.ts';
import { boardUrl } from './board-path.ts';

/**
 * The release PR's reading as the domain rule takes it.
 *
 * @param pr - the row's `pr`.
 * @returns the reading, or `null` where the row has no PR. `open` is false for a payload that predates the field.
 */
export const releaseReadingOf = (pr: AgentRow['pr']): ReleasePrReading | null =>
  pr === null
    ? null
    : {
        open: pr.open === true,
        headSha: pr.headSha,
        checksSha: pr.checksSha,
        ciChecks: pr.ciChecks,
        plotReview: pr.plotReview,
        plotReviewSha: pr.plotReviewSha,
        plotReviewJudged: pr.plotReviewJudged,
        plotReviewCheckedSha: pr.plotReviewCheckedSha,
      };

/** The calls the click sequence makes; a test replaces each. */
export interface ReleaseApproveCalls {
  readonly post: typeof post;
  readonly challenge: typeof challenge;
  readonly assertWith: typeof assertWith;
}

const CALLS: ReleaseApproveCalls = { post, challenge, assertWith };

/**
 * Approves one release PR at one head: holds merges, runs the passkey ceremony, and approves.
 *
 * Posts `POST /api/release-hold` for `sha` with `ceremony: true`, so the hold ends at the challenge's
 * life. A hold refused as `already-held` was taken by a person elsewhere: the sequence continues and
 * this click lifts nothing. Any other hold refusal ends the click with its reason and starts no
 * ceremony. Where the challenge or `navigator.credentials.get` fails, the click posts
 * `POST /api/release-hold-lift` for the hold it took before it answers the reason. The approval
 * carries `hold: true` where the click took the hold, and the server lifts that hold on a refusal.
 *
 * @param pr - the release PR's number.
 * @param sha - the head the row read.
 * @param calls - the routes and the ceremony; the browser's own where absent.
 * @returns the sentence to show: the approval, or the refusal in words.
 */
export const approveRelease = async (pr: number, sha: string, calls: ReleaseApproveCalls = CALLS): Promise<string> => {
  const held = await calls.post(boardUrl('/api/release-hold'), { sha, ceremony: true });
  const hold = held.body as Partial<ReleaseHoldResult>;
  const took = held.status === 200 && hold.ok === true;
  if (!took && !(hold.ok === false && hold.reason === 'already-held')) {
    return releaseHoldMessage(typeof hold.ok === 'boolean' ? (hold as ReleaseHoldResult) : null);
  }
  let assertion: Record<string, string>;
  try {
    assertion = await calls.assertWith(await calls.challenge({ action: 'release-approve', pr, sha }));
  } catch (err) {
    if (took) await calls.post(boardUrl('/api/release-hold-lift'), { sha: hold.ok === true ? hold.head : sha }).catch(() => undefined);
    const why = err instanceof Error ? err.message : String(err);
    return why.startsWith('Not approved') ? why : `Not approved: ${why}`;
  }
  const done = await calls.post(boardUrl('/api/release-approve'), { pr, sha, assertion, hold: took });
  if (done.status === 200 && done.body.approved) {
    return `Release PR #${pr} approved with passkey ${String(done.body.credentialId ?? '')}.`;
  }
  return refusalWording(String(done.body.reason ?? ''), String(done.body.detail ?? ''));
};
