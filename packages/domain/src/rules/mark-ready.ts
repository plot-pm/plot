import type { AgentState } from '../entities/agent.js';
import { sameCommit } from './same-commit.js';

/** What `markReadyDecision` reads to decide whether to mark a PR ready. */
export interface MarkReadyReadings {
  /** The agent's worker state for the slice that opened the PR. */
  readonly worker: AgentState;
  /** Whether the PR is open. */
  readonly prOpen: boolean;
  /** Whether the PR is still a draft. */
  readonly draft: boolean;
  /**
   * The PR's head commit, or absent where it could not be read.
   *
   * Absent is not a match: a caller must not read a missing head as one
   * that equals {@link lastPushSha}.
   */
  readonly headSha?: string;
  /** The last commit the agent pushed for this slice. */
  readonly lastPushSha: string;
  /**
   * Whether a person's hold holds the PR, or its hold record could not be
   * read. A held PR is never marked ready.
   */
  readonly held: boolean;
}

/**
 * Whether to mark the PR ready, given the agent's worker state and the PR's
 * own readings.
 *
 * Answers `true` only where the worker state is `finished`, the PR is open,
 * the PR is a draft, no hold holds the PR, and the PR's head names the agent's last push by
 * {@link sameCommit}'s rule: both are hex of at least 7 characters, case is
 * ignored, and one is a prefix of the other, so a 12-character host head
 * matches a 40-character push. Every other worker state, a closed or
 * non-draft PR, a held PR, a missing head, a non-hex or too-short head, and a head that
 * names another commit all answer `false`.
 *
 * @param readings - the worker state and the PR's draft flag, open state, hold and head.
 * @returns whether to mark the PR ready.
 */
export const markReadyDecision = (readings: MarkReadyReadings): boolean =>
  readings.worker === 'finished' &&
  readings.prOpen &&
  readings.draft &&
  !readings.held &&
  readings.headSha !== undefined &&
  sameCommit(readings.headSha, readings.lastPushSha);
