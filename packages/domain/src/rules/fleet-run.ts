import {
  recordDeliveryFailure,
  retryVerdict,
  type DeliveryFailure,
  type RetryVerdict,
} from './auto-deliver.ts';
import type { HeldSlice } from './queue.ts';
import type { Headroom } from '../entities/machine.ts';

/** Why `specStart` starts no run. */
export type SpecRefusal =
  | 'off'
  | 'running'
  | 'declined'
  | 'halted'
  | 'stopped'
  | 'waiting'
  | 'queue-unread'
  | 'no-free-agent'
  | 'starved';

/** What `specStart` answers: start, `ask-host`, or the named reason it does not. */
export type SpecStartAnswer =
  | { readonly start: true }
  | { readonly start: false; readonly reason: 'ask-host' }
  | { readonly start: false; readonly reason: SpecRefusal };

/** A `work` spec ref this fleet did not start, read once per tip. */
export interface SpecOrphan {
  /** The claim commit this reading answered. */
  readonly tip: string;
  /** Whether the host found an open PR for the ref. */
  readonly hasPr: boolean;
}

/** The failure, declined and restart state `specStart` and `specRow` read, per plan. */
export interface DesignStore extends RunStore {
  /** The `Design:` commit and PR number of a plan a person has not yet restarted past. */
  readonly declined: Readonly<Record<string, { readonly commit: string; readonly pr: number }>>;
  /** The newest PR number a restart has already answered, per plan. */
  readonly answeredPr: Readonly<Record<string, number>>;
  /** The `Design:` commit of a plan with a pending restart mark. */
  readonly restart: Readonly<Record<string, string>>;
  /** An orphaned `work` ref's tip and PR reading, per plan. */
  readonly orphans: Readonly<Record<string, SpecOrphan>>;
}

/** What `specStart` reads. */
export interface SpecStartInput extends SlotRefusalInput {
  /** Whether `Auto-design` is on. */
  readonly autoDesign: boolean;
  /** Whether `Design command` is declared. */
  readonly command: boolean;
  /** The plan's slug. */
  readonly slug: string;
  /** The plan's current `Design:` commit. */
  readonly designCommit: string;
  /** The slugs with a spec run or a verify run this fleet started that is still going. */
  readonly going: ReadonlySet<string>;
  /** The persisted failure, declined and restart state. */
  readonly store: DesignStore;
  /** Epoch milliseconds. */
  readonly now: number;
}

/**
 * Decides whether a spec run of one Design plan may start, and names the
 * reason when it may not, from local readings only. The first refusal that
 * holds is the answer, in this order: `off` (no `Design command`, or
 * `Auto-design` off), `running` (a spec run or a verify
 * run is going), `declined`, `halted`, `stopped`, `waiting`, `queue-unread`,
 * `no-free-agent`, `starved` (without `Machine override`). `ask-host` when
 * none of these applies — the host read belongs to `specDeclined`.
 *
 * A plan with a pending restart mark under the current `Design:` commit passes
 * `Auto-design` off, `declined`, `halted`, `stopped` and `waiting` once; it does
 * not pass a missing `Design command`, `running` or the three slot refusals, so
 * the restarted run still needs a command and a free slot.
 *
 * @param input - the readings.
 * @returns the answer.
 */
export const specStart = (input: SpecStartInput): SpecStartAnswer => {
  const refuse = (reason: SpecRefusal): SpecStartAnswer => ({ start: false, reason });
  const restarting = input.store.restart[input.slug] === input.designCommit;
  if (!input.command) return refuse('off');
  if (!restarting && !input.autoDesign) return refuse('off');
  if (input.going.size > 0) return refuse('running');
  const declined = input.store.declined[input.slug];
  if (!restarting && declined !== undefined && declined.commit === input.designCommit) return refuse('declined');
  if (!restarting && runHalted(input.store)) return refuse('halted');
  const verdict = runRetryVerdict(input.store.failures[input.slug], input.designCommit, input.now);
  if (!restarting && verdict === 'stopped') return refuse('stopped');
  if (!restarting && verdict === 'waiting') return refuse('waiting');
  const slot = slotRefusal(input);
  if (slot !== null) return refuse(slot);
  return { start: false, reason: 'ask-host' };
};

/** One row of *Working* or *Waiting on you* for a Design plan's spec run. */
export interface SpecRow {
  readonly kind: 'spec';
  readonly plan: string;
  /** What the row says, in one line; `''` for a going run. */
  readonly reason: string;
  /** The log of the failed run; `''` for a going run. */
  readonly log: string;
  /** The command that restarts the run by hand; `''` for a going run. */
  readonly restart: string;
  /** Whether this plan itself reads `stopped`. */
  readonly stopped: boolean;
  /** Whether the fleet starts no spec run of any plan. */
  readonly halted: boolean;
}

/**
 * The row of a Design plan's spec run: `working` for a going run,
 * `waiting-on-you` for a plan whose failure record carries the current
 * `Design:` commit or whose orphan record reads `no-pr`, `null` otherwise.
 *
 * @param slug - the plan slug.
 * @param designCommit - the plan's current `Design:` commit.
 * @param store - the persisted failure, declined, restart and orphan state.
 * @param log - the path of the failed run's log.
 * @param going - whether a spec run of this plan is going.
 * @param now - epoch milliseconds.
 * @returns the row, or `null`.
 */
export const specRow = (
  slug: string,
  designCommit: string,
  store: DesignStore,
  log: string,
  going: boolean,
  now: number,
): SpecRow | null => {
  if (going) {
    return { kind: 'spec', plan: slug, reason: '', log: '', restart: '', stopped: false, halted: false };
  }
  const halted = runHalted(store);
  const orphan = store.orphans[slug];
  if (orphan !== undefined && !orphan.hasPr) {
    return {
      kind: 'spec',
      plan: slug,
      reason: 'the spec branch has no pull request',
      log: '',
      restart: `plot-design.mjs restart ${slug}`,
      stopped: false,
      halted,
    };
  }
  const failure = store.failures[slug];
  if (failure === undefined || failure.reading !== designCommit) return null;
  const stopped = runRetryVerdict(failure, designCommit, now) === 'stopped';
  const parts = [`the spec run failed ${failure.count} time${failure.count === 1 ? '' : 's'}`];
  if (stopped) parts.push('the fleet stopped retrying this plan');
  if (halted) parts.push('the fleet is halted on spec run failures');
  return {
    kind: 'spec',
    plan: slug,
    reason: parts.join('; '),
    log,
    restart: `plot-design.mjs restart ${slug}`,
    stopped,
    halted,
  };
};

/**
 * The consecutive failed runs of one plan under one commit.
 *
 * The shape is {@link DeliveryFailure}'s, and `reading` holds the commit the
 * run started under. A record whose commit differs from the plan's current one
 * no longer applies.
 */
export type RunFailure = DeliveryFailure;

/** How many failed runs, across plans and since the last success, halt the fleet's runs of this kind. */
export const RUN_HALT_AFTER = 3;

/**
 * The failure state a daemon persists for one run kind, beside and apart from
 * the delivery failures.
 */
export interface RunStore {
  /** The failed runs per plan slug. */
  readonly failures: Readonly<Record<string, RunFailure>>;
  /** Epoch milliseconds of every failed run since the last success, across plans. */
  readonly failedAt: readonly number[];
  /** Epoch milliseconds of the last successful run, or `0` for none. */
  readonly lastSuccessAt: number;
}

/**
 * Records one more failed run of a plan.
 *
 * The count continues only when `previous` carries the same commit.
 *
 * @param previous - the record before this failure, or `undefined`.
 * @param commit - the plan's commit when the failed run started.
 * @param at - epoch milliseconds of the failure.
 * @returns the new record.
 */
export const recordRunFailure = (
  previous: RunFailure | undefined,
  commit: string,
  at: number,
): RunFailure => recordDeliveryFailure(previous, commit, at);

/**
 * What a plan's run failures allow now: `ready`, `waiting` for the delay after
 * the last failure, or `stopped` after {@link RUN_HALT_AFTER} happen not to be
 * the bound this reads — see `retryVerdict`'s own `AUTO_DELIVER_MAX_FAILURES`.
 *
 * @param failure - the recorded failures, or `undefined` for none.
 * @param commit - the plan's current commit.
 * @param now - epoch milliseconds.
 * @returns the verdict.
 */
export const runRetryVerdict = (
  failure: RunFailure | undefined,
  commit: string,
  now: number,
): RetryVerdict => retryVerdict(failure, commit, now);

/**
 * How many failed runs, across plans, are newer than the last success.
 *
 * @param store - the persisted failure state.
 * @returns the count.
 */
export const failuresSinceSuccess = (store: Pick<RunStore, 'failedAt' | 'lastSuccessAt'>): number =>
  store.failedAt.filter((at) => at > store.lastSuccessAt).length;

/**
 * Whether the fleet starts no run of this kind, for any plan:
 * {@link RUN_HALT_AFTER} or more failed runs are newer than the last success.
 * A person's restart that succeeds moves `lastSuccessAt` and lifts it.
 *
 * @param store - the persisted failure state.
 * @returns `true` when halted.
 */
export const runHalted = (store: Pick<RunStore, 'failedAt' | 'lastSuccessAt'>): boolean =>
  failuresSinceSuccess(store) >= RUN_HALT_AFTER;

/** The last of {@link verifyStart}'s and `specStart`'s refusals: no slot was free. */
export type SlotRefusal = 'queue-unread' | 'no-free-agent' | 'starved';

/** What {@link slotRefusal} reads to decide the slot refusal, shared by every run kind. */
export interface SlotRefusalInput {
  /** The slices the queue's last pass held, or `null` where no pass has been read. */
  readonly held: readonly HeldSlice[] | null;
  /** The machine's headroom. */
  readonly headroom: Headroom;
  /** Whether `Machine override` is on. */
  readonly machineOverride: boolean;
}

/**
 * The slot refusal a run start reads last, in order: `queue-unread` while no
 * queue pass has been read, `no-free-agent` while any slice is held on one,
 * `starved` without `Machine override`. `null` when none applies.
 *
 * @param input - the readings.
 * @returns the refusal, or `null`.
 */
export const slotRefusal = (input: SlotRefusalInput): SlotRefusal | null => {
  if (input.held === null) return 'queue-unread';
  if (input.held.some((slice) => slice.hold === 'no-free-agent')) return 'no-free-agent';
  if (input.headroom === 'starved' && !input.machineOverride) return 'starved';
  return null;
};
