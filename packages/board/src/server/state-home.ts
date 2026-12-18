import { prHoldPersonFile, releaseFinishRecordFile, stateHomeAtSync } from '@plot-pm/domain/adapters';
import type { StateHomeAnswer } from '@plot-pm/domain';
import { failed } from '@plot-pm/domain';
import type { ReleaseFinishRecordStore } from '@plot-pm/domain/ports/release-finish-record';
import type { PrHoldPersonStore } from '@plot-pm/domain/ports/pr-hold-person';

/** Where a process finds its repository, and the state home it resolved at start. */
export interface StateHomeOptions {
  repoRoot: string;
  /** The state home resolved at start. Absent means resolved from `repoRoot` on first use. */
  stateHome?: StateHomeAnswer;
}

/**
 * The state home of the repository the options name.
 *
 * @param opts - the repository root, and the home resolved at start, if any.
 * @returns the held answer, or {@link stateHomeAtSync} over `repoRoot`.
 */
export const stateHomeFor = (opts: StateHomeOptions): StateHomeAnswer => opts.stateHome ?? stateHomeAtSync(opts.repoRoot);

/** A release-finish record store over no file: every read and write fails. */
const unreadReleaseFinishRecord: ReleaseFinishRecordStore = {
  read: async () => failed(),
  write: async () => failed<void>(),
};

/**
 * The release-finish records' store under a state home.
 *
 * @param answer - the resolved state home.
 * @returns the file store, or a store whose reads and writes fail where the home is unread.
 */
export const releaseFinishRecordIn = (answer: StateHomeAnswer): ReleaseFinishRecordStore =>
  'home' in answer ? releaseFinishRecordFile(answer.home) : unreadReleaseFinishRecord;

/** A PR hold store over no directory: every read and write fails. */
const unreadPrHoldPerson: PrHoldPersonStore = {
  read: async () => failed(),
  write: async () => failed<void>(),
};

/**
 * The PR hold files' store under a state home.
 *
 * @param answer - the resolved state home.
 * @returns the file store, or a store whose reads and writes fail where the home is unread.
 */
export const prHoldPersonIn = (answer: StateHomeAnswer): PrHoldPersonStore =>
  'home' in answer ? prHoldPersonFile(answer.home) : unreadPrHoldPerson;
