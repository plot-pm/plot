import {
  releaseClaim,
  decided,
  refused,
  answered,
  failed,
  unaskable,
  isAnswered,
  type ClaimReleaseReadings,
  type ClaimReleasePrReading,
  type PortResult,
} from '@plot-pm/domain';
import { refsGit, hostShell, prIndexFile } from '@plot-pm/domain/adapters';
import { agentsFs } from '@plot-pm/domain/adapters/agents/agents-fs';
import { processesFiles } from '@plot-pm/domain/adapters/processes/processes-files';
import { claimReleaseShell } from '@plot-pm/domain/adapters/claim-release/claim-release-shell';
import { indexPrNumbers, type IndexedPrNumbers } from '@plot-pm/domain/rules/known-pr';
import { prIndexRowsOf } from './walk-index.ts';

/**
 * The host-call counter a reading adds to — the same shape
 * `registryd-main.ts`'s `HostTally` has, named here rather than imported so
 * this file (imported BY `registryd-main.ts`) stays acyclic.
 */
export interface HostCallTally {
  calls: number;
}

/**
 * REFUSES TWO OF THE SCRIPT'S SIX. `releaseClaim` (the domain decision) only
 * reads what this route already gathers for every row: a live agent (from the
 * manifests, not merely a ref) and an open-or-merged PR. The script's other
 * four refusals — a live worker pid, a file-changing remote commit, unpushed
 * or dirty desk work, a `PLOT-BLOCKED` marker — stay enforced in the shell,
 * which {@link claimReleaseShell} still calls unchanged for the mechanics.
 */

/** What the route (or the CLI) answers, on every outcome. */
export interface ReleaseClaimResult {
  branch: string;
  /** True once the claim is gone — including the no-claim no-op. */
  released: boolean;
  /** Whether there was a claim to release at all. */
  hadClaim: boolean;
  /** A human sentence: why it was refused, or what happened. */
  detail: string;
}

/** Agent states the shell's `live_holders_of_branch` counts as holding the branch. */
const LIVE_HOLDER_STATES = new Set(['running', 'waiting']);

/**
 * Who holds `branch`, read the same way the shell's `live_holders_of_branch`
 * does: every manifest naming the branch, narrowed to the sessions whose
 * worker is currently `running` or `waiting`.
 */
async function liveHolders(
  branch: string,
  context: { repoRoot: string; scriptDir: string },
): Promise<readonly string[]> {
  const agents = agentsFs(context);
  const processes = processesFiles(context);
  const declared = await agents.declared();
  if (!isAnswered(declared)) return [];
  const holders: string[] = [];
  for (const manifest of declared.value) {
    if (manifest.branch !== branch) continue;
    const reading = await processes.workerState(manifest.worktree, false);
    if (isAnswered(reading) && LIVE_HOLDER_STATES.has(reading.value.state)) {
      holders.push(manifest.session);
    }
  }
  return holders;
}

/**
 * The branch's PR, read through the `Host` calls `releaseClaim` needs combined
 * into one reading. Silence never reads as "no PR".
 *
 * An OPEN or MERGED `prState` answers at once and asks `prMerged` nothing. A
 * CLOSED state or no PR asks `prMerged`; where that call does not answer, or
 * answers `unknown`, the reading keeps the state and number the host gave and
 * carries `mergedUnread`.
 *
 * @param tally - the host-call counter this reading adds to: 1 for `prState`,
 *   plus 1 more for `prMerged` where `prState` answered a closed PR or none.
 * @returns the reading, or `failed`/`unaskable` where `prState` did not answer.
 */
const prReading = async (
  branch: string,
  context: { repoRoot: string; scriptDir: string },
  tally: HostCallTally,
): Promise<PortResult<ClaimReleasePrReading>> => {
  const host = hostShell(context);
  const state = await host.prState(branch);
  tally.calls += 1;
  if (!isAnswered(state)) return state.why === 'unaskable' ? unaskable() : failed();
  const number = state.value?.number ?? 0;
  const prState = state.value?.state ?? '';
  if (prState === 'OPEN' || prState === 'MERGED') {
    return answered({ open: prState === 'OPEN', merged: prState === 'MERGED', number, state: prState });
  }
  const merged = await host.prMerged(branch);
  tally.calls += 1;
  if (!isAnswered(merged) || merged.value === 'unknown') {
    return answered({ open: false, merged: false, number, state: prState, mergedUnread: true });
  }
  return answered({ open: false, merged: merged.value === 'merged', number, state: prState });
};

/**
 * The PR numbers the PR index records for the branch, read from the store for
 * the host's backend and never from the host. Read only where claim-only
 * evidence meets a host reading that is unanswered or `mergedUnread`; every
 * other caller gets null and reads nothing.
 *
 * @returns the numbers; both null where the backend, the store or a row for
 *   the branch cannot be read.
 */
const indexedReading = async (
  branch: string,
  context: { repoRoot: string; scriptDir: string },
  pr: PortResult<ClaimReleasePrReading>,
  localEvidence: 'claim-only' | 'unknown',
): Promise<IndexedPrNumbers | null> => {
  if (localEvidence !== 'claim-only') return null;
  if (isAnswered(pr) && pr.value.mergedUnread !== true) return null;
  const rows = await prIndexRowsOf(hostShell(context), prIndexFile({ cwd: context.repoRoot }))().catch(() => []);
  return indexPrNumbers(rows, branch);
};

/**
 * Gathers the readings `releaseClaim` needs, decides, and — on a decision
 * with a claim to release — runs the script. ONE FUNCTION so the route and
 * the CLI share one decision rather than two copies of it.
 *
 * @param tally - the host-call counter {@link prReading} adds to; a no-op
 *   tally where the caller does not track one (the board's own callers).
 * @param localEvidence - `'claim-only'` where the caller read the branch as
 *   holding no commit beyond its claim; it licenses a release only where the
 *   host did not say the PR is open or merged.
 * @returns the outcome, never throwing: a gathering failure refuses exactly
 *   as `releaseClaim` itself refuses an `unknown` PR reading.
 */
export async function gatherReadingsAndRelease(
  branch: string,
  context: { repoRoot: string; scriptDir: string },
  tally: HostCallTally = { calls: 0 },
  localEvidence: 'claim-only' | 'unknown' = 'unknown',
): Promise<{ status: number; result: ReleaseClaimResult }> {
  const refs = refsGit(context);
  const [branches, holders, pr] = await Promise.all([
    refs.listBranches(true),
    liveHolders(branch, context),
    prReading(branch, context, tally),
  ]);
  const claimed = (isAnswered(branches) && branches.value.includes(branch)) || holders.length > 0;
  const indexed = await indexedReading(branch, context, pr, localEvidence);
  const readings: ClaimReleaseReadings = { branch, claimed, holders, pr, localEvidence, indexed };
  const outcome = releaseClaim(readings);

  if (refused(outcome)) {
    return {
      status: 409,
      result: { branch, released: false, hadClaim: true, detail: `${outcome.reason}: ${outcome.detail}` },
    };
  }
  if (!decided(outcome)) {
    return {
      status: 500,
      result: { branch, released: false, hadClaim: true, detail: 'releaseClaim answered neither a decision nor a refusal' },
    };
  }
  if (!outcome.detail.hadClaim) {
    return {
      status: 200,
      result: { branch, released: true, hadClaim: false, detail: 'nothing to release' },
    };
  }

  const run = claimReleaseShell(context).release(branch, { claimOnly: outcome.detail.viaLocalEvidence === true });
  if (!isAnswered(run)) {
    return {
      status: 500,
      result: { branch, released: false, hadClaim: true, detail: 'the release script could not be run' },
    };
  }
  if (run.value.refused) {
    return {
      status: 409,
      result: { branch, released: false, hadClaim: true, detail: run.value.sentence },
    };
  }
  return {
    status: 200,
    result: { branch, released: true, hadClaim: true, detail: run.value.sentence },
  };
}
