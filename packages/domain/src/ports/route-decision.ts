import type { RouteDecisionFileReading, RouteDecisionRecord } from '../entities/route-decision.js';
import type { PortResult } from '../port-result.js';

/**
 * Keeps a person's route decision on each PR: one file per PR under the shared
 * state home. The `route-decide` controller writes it; fleetd reads it.
 */
export interface RouteDecisionStore {
  /**
   * Reads the record of one PR.
   *
   * @param pr - the PR's number.
   * @returns `absent` where there is no file; `unreadable` where the file exists and does not
   *   decode as a record of this version for `pr`; `failed` where the read itself broke.
   */
  read(pr: number): Promise<PortResult<RouteDecisionFileReading>>;

  /**
   * Replaces the record of `record.pr`, whole or not at all.
   *
   * @param record - the record to write.
   */
  write(record: RouteDecisionRecord): Promise<PortResult<void>>;
}

/** Reads the review verdict file of one PR head. */
export interface ReviewVerdictFiles {
  /**
   * Reads the verdict text of `head` on PR `pr`.
   *
   * @returns the text, `null` where there is no file, or `failed` where the read broke.
   */
  read(pr: number, head: string): Promise<PortResult<string | null>>;
}
