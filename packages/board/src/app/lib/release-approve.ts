import type { ReleasePrReading } from '@plot-pm/domain/rules/release-approvable';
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
 * Approves one release PR at one head: runs the passkey ceremony, and approves.
 *
 * Where the challenge or `navigator.credentials.get` fails, the click answers the reason and posts no
 * approval. The approval posts `POST /api/release-approve` with the assertion.
 *
 * @param pr - the release PR's number.
 * @param sha - the head the row read.
 * @param calls - the routes and the ceremony; the browser's own where absent.
 * @returns the sentence to show: the approval, or the refusal in words.
 */
export const approveRelease = async (pr: number, sha: string, calls: ReleaseApproveCalls = CALLS): Promise<string> => {
  let assertion: Record<string, string>;
  try {
    assertion = await calls.assertWith(await calls.challenge({ action: 'release-approve', pr, sha }));
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    return why.startsWith('Not approved') ? why : `Not approved: ${why}`;
  }
  const done = await calls.post(boardUrl('/api/release-approve'), { pr, sha, assertion });
  if (done.status === 200 && done.body.approved) {
    return `Release PR #${pr} approved with passkey ${String(done.body.credentialId ?? '')}.`;
  }
  return refusalWording(String(done.body.reason ?? ''), String(done.body.detail ?? ''));
};
