import type { DefaultBranchReading } from '@plot-pm/domain/entities/default-branch';
import type { RepairRecord } from '@plot-pm/domain/entities/repair-record';
import type { BuildPort } from '@plot-pm/domain/ports/build';
import type { Host } from '@plot-pm/domain/ports/host';
import type { RepairRecordStore } from '@plot-pm/domain/ports/repair-record';
import type { Containment, Refs } from '@plot-pm/domain/ports/refs';
import { mainRepairBranchOf } from '@plot-pm/domain/rules/repair-pr';
import { failingJobsOf, redMainStep } from '@plot-pm/domain/rules/repair';
import {
  repairAttemptStep,
  repairStartAction,
  rerunSettledOf,
  type RerunReading,
  type RoleRunReading,
} from '@plot-pm/domain/rules/repair-start';

/** What one repair-start pass did, for the log and the tests. */
export type RepairStartOutcome =
  | 'none'
  | 'held'
  | 'awaiting-rerun'
  | 'rerun-asked'
  | 'claim-lost'
  | 'claim-failed'
  | 'role-started'
  | 'role-resumed'
  | 'role-failed'
  | 'attempt-ended'
  | 'attempt-start-failed'
  | 'attempt-held'
  | 'awaiting-repair'
  | 'pr-recorded';

/** What one repair-start pass reads and acts through. */
export interface RepairStartWorld {
  /** The default-branch reading, or null where there is none. */
  reading(): Promise<DefaultBranchReading | null>;
  /** The repair record's file. */
  repair: RepairRecordStore;
  /** Ancestry of the record's first red SHA. */
  refs: Pick<Refs, 'contains'>;
  /** The CI connector: the first red SHA's and a later settled red's runs, and the re-run. */
  build: Pick<BuildPort, 'runsForSha' | 'rerunFailed'>;
  /** The host: the fix branch's PR, asked per branch. */
  host: Pick<Host, 'prState'>;
  /** The default branch's remote tip, the base of the claim commit; null where it could not be read. */
  baseSha(): Promise<string | null>;
  /** Pushes an empty claim commit for the branch without a checkout. */
  claim(branch: string, baseSha: string): Promise<'won' | 'lost' | 'failed'>;
  /** Whether this machine holds a desk for the branch. */
  hasDesk(branch: string): Promise<boolean>;
  /** Creates the desk where absent and starts the `main-repair` role in it. */
  startRole(branch: string): Promise<'started' | 'failed'>;
  /** The branch's role run on this machine, counting only a run started at or after `sinceMs`. */
  roleRun(branch: string, sinceMs: number): RoleRunReading;
  /** Runs one host call, inside a host slot where the CI system is GitHub Actions. */
  slot<T>(call: () => Promise<T>): Promise<T>;
  /** Epoch ms. */
  now(): number;
  /** The `Checks wait` bound, in milliseconds. */
  checksWaitMs: number;
  /** The `Main repair bound`, in milliseconds. */
  mainRepairBoundMs: number;
  /** The workflow names `Default branch checks` declares. */
  checks: readonly string[];
}

/**
 * Takes the next repair step for a red default branch: the re-run, the claim
 * and start of the repair role, and the record of the fix PR.
 *
 * Reads the record and the reading, asks `redMainStep` and then
 * `repairStartAction`, and acts on three of `redMainStep`'s answers; `revert`, `close-prs` and `exhausted` are left to their own
 * callers. A held host answer (`unaskable` or `failed`) ends the pass with
 * `held` and writes nothing. A record whose state is `done` or `exhausted`
 * answers `none` before any host, CI or ref read.
 *
 * In `idle` or `rerun`, where the record holds `firstRedFailing` and the
 * reading's settled red is a later commit, it asks that commit's runs for
 * their failing job names, which `redMainStep` compares; a failed ask
 * compares nothing.
 *
 * - `await-rerun`: re-runs the first red SHA's failed jobs once, then records
 *   `rerun: 'asked'`. While the re-run is asked, it writes one
 *   `repair awaiting-rerun (<reason>)` line to `warn` per pass.
 * - `start-repair`: acts on `repairAttemptStep`'s answer. It claims
 *   `bug/main-repair-<lastGreenSha first 12 hex>` before any worktree exists,
 *   records the attempt, and starts the role on a won claim only. A lost claim
 *   records `outcome: 'lost'`; an ended run records `outcome: 'ended'`; both
 *   end the attempt for the episode. A run that crashed with no ending record
 *   is resumed once, after `resumed: true` is written.
 * - `await-repair`: looks up the fix PR by its branch and records its number
 *   as `repairPr`, where this machine did not lose the claim. It starts no
 *   review: the auto-review pass reviews the PR the record names.
 *
 * @param world - the reads and the actions.
 * @param warn - receives one line for each held pass and refusal.
 * @returns what the pass did.
 */
export const repairStartTick = async (
  world: RepairStartWorld,
  warn: (line: string) => void = () => undefined,
): Promise<RepairStartOutcome> => {
  const reading = await world.reading();
  const read = await world.repair.read();
  if (!read.ok || read.value === null) return 'none';
  const record = read.value;
  if (record.state === 'done' || record.state === 'exhausted') return 'none';
  const now = world.now();
  const stamp = new Date(now).toISOString();

  let descends: Containment = 'yes';
  if (reading?.settled !== undefined && reading.settled.sha !== record.firstRedSha) {
    const asked = await world.refs.contains(record.firstRedSha, reading.settled.sha);
    descends = asked.ok ? asked.value : 'unknown';
  }

  let rerun: RerunReading = { settled: 'none' };
  if (reading !== null && record.rerun === 'asked') {
    const asked = await world.slot(() => world.build.runsForSha(reading.branch, record.firstRedSha, world.checks));
    rerun = rerunSettledOf(record, asked.ok ? asked.value : null, world.checks, now, world.checksWaitMs);
  }

  // The settled commit's failing job names, which `redMainStep` compares
  // against the first red SHA's. Asked only where the record holds names to
  // compare and the settled red is a later commit.
  let settledFailing: readonly string[] | undefined;
  const settled = reading?.settled;
  if (
    reading !== null &&
    settled?.state === 'red' &&
    settled.sha !== record.firstRedSha &&
    record.firstRedFailing !== undefined &&
    (record.state === 'idle' || record.state === 'rerun')
  ) {
    const asked = await world.slot(() => world.build.runsForSha(reading.branch, settled.sha, world.checks));
    settledFailing = asked.ok ? failingJobsOf(asked.value) : undefined;
  }

  const attempt = record.attempt?.branch;
  const since = Date.parse(record.redSince);
  let pr: Awaited<ReturnType<Host['prState']>> | null = null;
  if (attempt !== undefined) pr = await world.slot(() => world.host.prState(attempt));
  if (pr !== null && !pr.ok) {
    warn(`plot-fleetd: repair-start held — the host did not answer for '${attempt}'`);
    return 'held';
  }
  const prOpen = pr?.ok === true && pr.value !== null && pr.value.state === 'OPEN' ? pr.value : null;
  const run = attempt === undefined ? 'none' : world.roleRun(attempt, since);
  const repairInFlight = attempt !== undefined && (prOpen !== null || run === 'alive');

  const step = redMainStep(reading, record, {
    now,
    checksWaitMs: world.checksWaitMs,
    mainRepairBoundMs: world.mainRepairBoundMs,
    descendsFromRecordedRed: descends,
    pickerAnswer: 'unknown',
    rerunSettled: rerun.settled,
    repairInFlight,
    lastGreenRerunSettled: 'none',
    ...(settledFailing ? { settledFailing } : {}),
  });

  const action = repairStartAction({ step, record, hasReading: reading !== null, openPr: prOpen?.number ?? null, rerun });
  switch (action.action) {
    case 'awaiting-rerun':
      warn(`plot-fleetd: repair awaiting-rerun (${waitReasonOf(action.rerun)})\n`);
      return 'awaiting-rerun';
    case 'ask-rerun': {
      if (reading === null) return 'awaiting-rerun';
      const asked = await world.slot(() => world.build.rerunFailed(reading.branch, record.firstRedSha));
      if (!asked.ok) {
        warn(`plot-fleetd: repair-start held — the re-run of ${record.firstRedSha} was not accepted`);
        return 'held';
      }
      await world.repair.write({ ...record, state: 'rerun', rerun: 'asked', at: stamp });
      return 'rerun-asked';
    }
    case 'start-repair':
      return startRepair(world, record, run, stamp, warn);
    case 'record-pr':
      await world.repair.write({ ...record, repairPr: action.pr, at: stamp });
      return 'pr-recorded';
    case 'awaiting-repair':
      return 'awaiting-repair';
    case 'none':
      return 'none';
    default:
      return action satisfies never;
  }
};

/**
 * The words the `awaiting-rerun` log line names: the pending reason, or the
 * settled reading where `redMainStep` still waits on a settled re-run.
 */
const waitReasonOf = (rerun: RerunReading): string =>
  rerun.settled === 'pending' ? rerun.reason : `rerun-settled-${rerun.settled}`;

/**
 * The `start-repair` step: acts on {@link repairAttemptStep}'s answer.
 *
 * The attempt is recorded before the claim, so a crash between the two leaves
 * a record naming the branch; a desk on this machine then proves the claim was
 * won here, and the next pass starts the role without claiming again.
 */
const startRepair = async (
  world: RepairStartWorld,
  record: RepairRecord,
  run: RoleRunReading,
  stamp: string,
  warn: (line: string) => void,
): Promise<RepairStartOutcome> => {
  const branch = record.attempt?.branch ?? mainRepairBranchOf(record.lastGreenSha);
  if (branch === null) {
    warn('plot-fleetd: repair-start held — the episode has no last green SHA to name a repair branch from');
    return 'held';
  }
  const desk = await world.hasDesk(branch);
  const next = repairAttemptStep(record.attempt, desk, run);
  const attempt = record.attempt ?? { branch, startedAt: stamp };

  switch (next) {
    case 'lost':
      return 'claim-lost';
    case 'ended':
      return 'attempt-ended';
    case 'wait':
      return 'awaiting-repair';
    case 'record-ended':
      await world.repair.write({ ...record, attempt: { ...attempt, outcome: 'ended' }, at: stamp });
      return 'attempt-ended';
    case 'record-start-failed':
      await world.repair.write({ ...record, attempt: { ...attempt, outcome: 'start-failed' }, at: stamp });
      return 'attempt-start-failed';
    case 'held':
      return 'attempt-held';
    case 'resume':
      await world.repair.write({ ...record, attempt: { ...attempt, resumed: true }, at: stamp });
      return (await world.startRole(branch)) === 'started' ? 'role-resumed' : 'role-failed';
    case 'start':
      return (await world.startRole(branch)) === 'started' ? 'role-started' : 'role-failed';
    case 'claim':
      break;
    default:
      return next satisfies never;
  }

  if (record.attempt === undefined) {
    await world.repair.write({ ...record, state: 'repairing', attempt, at: stamp });
  }
  const base = await world.baseSha();
  if (base === null) {
    warn(`plot-fleetd: repair-start held — the default branch's tip could not be read to claim '${branch}'`);
    return 'held';
  }
  const claimed = await world.claim(branch, base);
  if (claimed === 'failed') {
    warn(`plot-fleetd: repair-start held — the claim of '${branch}' could not be pushed`);
    return 'claim-failed';
  }
  if (claimed === 'lost') {
    await world.repair.write({ ...record, state: 'repairing', attempt: { ...attempt, outcome: 'lost' }, at: stamp });
    return 'claim-lost';
  }
  return (await world.startRole(branch)) === 'started' ? 'role-started' : 'role-failed';
};
