import {
  baseBranchFile,
  baseRepairFile,
  defaultBranchFile,
  editHoldFile,
  mainRunBlockingFile,
  prHoldPersonFile,
  releaseFinishRecordFile,
  releaseHoldPersonFile,
  repairRecordFile,
  routeDecisionFile,
  stateHomeAtSync,
} from '@plot-pm/domain/adapters';
import type { StateHomeAnswer } from '@plot-pm/domain';
import { failed } from '@plot-pm/domain';
import type { DefaultBranchStore, MainRunBlockingStore } from '@plot-pm/domain/ports/default-branch';
import type { EditHoldStore } from '@plot-pm/domain/ports/edit-hold';
import type { ReleaseFinishRecordStore } from '@plot-pm/domain/ports/release-finish-record';
import type { PrHoldPersonStore } from '@plot-pm/domain/ports/pr-hold-person';
import type { ReleaseHoldPersonStore } from '@plot-pm/domain/ports/release-hold-person';
import type { RepairRecordStore } from '@plot-pm/domain/ports/repair-record';
import type { RouteDecisionStore } from '@plot-pm/domain/ports/route-decision';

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

/** A default-branch store over no file: every read and write fails. */
const unreadDefaultBranch: DefaultBranchStore = {
  read: async () => failed(),
  write: async () => failed<void>(),
};

/** A repair record store over no file: every read and write fails. */
const unreadRepairRecord: RepairRecordStore = {
  read: async () => failed(),
  write: async () => failed<void>(),
};

/**
 * The default-branch reading's store under a state home.
 *
 * @param answer - the resolved state home.
 * @returns the file store, or a store whose reads fail where the home is unread.
 */
export const defaultBranchIn = (answer: StateHomeAnswer): DefaultBranchStore =>
  'home' in answer ? defaultBranchFile(answer.home) : unreadDefaultBranch;

/** A main-run-blocking store over no file: every call fails. */
const unreadMainRunBlocking: MainRunBlockingStore = {
  read: async () => failed(),
  write: async () => failed<void>(),
  remove: async () => failed<void>(),
};

/**
 * The store of the runs the default branch's head waits behind, under a state home.
 *
 * @param answer - the resolved state home.
 * @returns the file store, or a store whose calls fail where the home is unread.
 */
export const mainRunBlockingIn = (answer: StateHomeAnswer): MainRunBlockingStore =>
  'home' in answer ? mainRunBlockingFile(answer.home) : unreadMainRunBlocking;

/**
 * The repair record's store under a state home.
 *
 * @param answer - the resolved state home.
 * @returns the file store, or a store whose reads fail where the home is unread.
 */
export const repairRecordIn = (answer: StateHomeAnswer): RepairRecordStore =>
  'home' in answer ? repairRecordFile(answer.home) : unreadRepairRecord;

/**
 * A base branch reading's store under a state home.
 *
 * @param answer - the resolved state home.
 * @param base - the base branch.
 * @returns the file store, or a store whose reads fail where the home is unread.
 */
export const baseBranchIn = (answer: StateHomeAnswer, base: string): DefaultBranchStore =>
  'home' in answer ? baseBranchFile(answer.home, base) : unreadDefaultBranch;

/**
 * A base branch repair record's store under a state home.
 *
 * @param answer - the resolved state home.
 * @param base - the base branch.
 * @returns the file store, or a store whose reads fail where the home is unread.
 */
export const baseRepairIn = (answer: StateHomeAnswer, base: string): RepairRecordStore =>
  'home' in answer ? baseRepairFile(answer.home, base) : unreadRepairRecord;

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

/** A person hold store over no file: every read and write fails. */
const unreadReleaseHoldPerson: ReleaseHoldPersonStore = {
  read: async () => failed(),
  write: async () => failed<void>(),
};

/**
 * The person hold's store under a state home.
 *
 * @param answer - the resolved state home.
 * @returns the file store, or a store whose reads and writes fail where the home is unread.
 */
export const releaseHoldPersonIn = (answer: StateHomeAnswer): ReleaseHoldPersonStore =>
  'home' in answer ? releaseHoldPersonFile(answer.home) : unreadReleaseHoldPerson;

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

/** A route decision store over no directory: every read and write fails. */
const unreadRouteDecision: RouteDecisionStore = {
  read: async () => failed(),
  write: async () => failed<void>(),
};

/**
 * The route decision files' store under a state home.
 *
 * @param answer - the resolved state home.
 * @returns the file store, or a store whose reads and writes fail where the home is unread.
 */
export const routeDecisionIn = (answer: StateHomeAnswer): RouteDecisionStore =>
  'home' in answer ? routeDecisionFile(answer.home) : unreadRouteDecision;

/** An edit-hold store over no directory: every read, write and removal fails. */
const unreadEditHold: EditHoldStore = {
  readPerson: async () => failed(),
  readAmend: async () => failed(),
  writePerson: async () => failed<void>(),
  writeAmend: async () => failed<void>(),
  removeAmend: async () => failed<void>(),
};

/**
 * The edit-hold files' store under a state home.
 *
 * @param answer - the resolved state home.
 * @returns the file store, or a store whose reads and writes fail where the home is unread.
 */
export const editHoldIn = (answer: StateHomeAnswer): EditHoldStore => ('home' in answer ? editHoldFile(answer.home) : unreadEditHold);
