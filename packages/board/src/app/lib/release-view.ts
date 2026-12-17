import type { ReleaseViewReading } from '@plot-pm/domain/rules/release-view';
import { ACTION_TIMEOUT_MS } from './bounded-fetch.ts';
import { assertWith, refusalWording } from './passkey.ts';
import { challenge, post } from './passkey-client.ts';
import { boardUrl } from './board-path.ts';

/**
 * Reads `GET /api/release-view`.
 *
 * @returns the reading, or `null` where the request fails, the route answers an error, or the body carries no `pr`.
 */
export const readReleaseViewReading = async (): Promise<ReleaseViewReading | null> => {
  try {
    const res = await fetch(boardUrl('/api/release-view'), { signal: AbortSignal.timeout(ACTION_TIMEOUT_MS) });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<ReleaseViewReading>;
    return body.pr === undefined || body.unbooked === undefined ? null : (body as ReleaseViewReading);
  } catch {
    return null;
  }
};

/** The calls the approval makes; a test replaces each. */
export interface ReleaseViewApproveCalls {
  readonly post: typeof post;
  readonly challenge: typeof challenge;
  readonly assertWith: typeof assertWith;
}

const CALLS: ReleaseViewApproveCalls = { post, challenge, assertWith };

/**
 * Approves one release PR at one head: runs the passkey ceremony and posts
 * `POST /api/release-approve {pr, sha, assertion}`. Takes no release hold and sends no `hold` field.
 *
 * @param pr - the release PR's number.
 * @param sha - the head the view read.
 * @param calls - the routes and the ceremony; the browser's own where absent.
 * @returns the sentence to show: the approval, or the refusal in words.
 */
export const approveReleaseView = async (pr: number, sha: string, calls: ReleaseViewApproveCalls = CALLS): Promise<string> => {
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
