import { runAutoProgressPass } from './auto-progress.ts';
import { dispatchPhase, type FleetReading, type HeldSlice } from '@plot-pm/domain';
import { mergerAppHeld } from '@plot-pm/domain/adapters/merger-app/merger-app-held';

import { type ConversationHolds, type NotOpenHolds, runAutoMergePass } from './auto-merge.ts';
import { runAutoFixerPass } from './auto-fixer.ts';
import { runAutoReviewPass, type ReviewLockSeen } from './auto-review.ts';
import { runAutoTicketPass } from './auto-ticket.ts';
import { runRouteLinesPass } from './route-lines.ts';
import { mainStatusState, runAutoMainStatusPass } from './auto-main-status.ts';
import { runAutoDeliverPass, type RestrictionMemo } from './auto-deliver.ts';
import { runAutoVerifyPass, verifyingCount } from './auto-verify.ts';
import { runAutoDesignPass } from './auto-design.ts';
import { runAutoTicketPlanPass } from './auto-ticket-plan.ts';
import { runAutoShapeRoundPass } from './auto-shape-round.ts';
import { runAutoCycleApprovalPass } from './auto-cycle-approval.ts';
import { runAutoAdmitPass } from './auto-admit.ts';
import { briefHomeOf, maybeAutoDispatch, openPrHeadsOf, refusedBranchesOf } from './auto-dispatch.ts';
import { readAllBriefSpent } from './brief-spent.ts';
import type { ActOptions } from './action-log.ts';
import { readMachine, readOnce } from './machine-reading.ts';
import { readFleetSettings } from './fleet-settings-store.ts';
import { deskCleanliness, readAgentRegistryWithInfo } from './registry.ts';

/**
 * Builds the pass that makes the fleet's automatic writes: auto-dispatch, then
 * auto-delivery, then the fixer starts, then the review starts, then the
 * merge, then automatic verification, on the pulse the scan just wrote.
 *
 * The pass reads its inputs fresh: the settings file and the registry with
 * refreshed states. It measures the machine at most once, and only for a pass
 * whose start the headroom can refuse: dispatch with an eligible slice, or a
 * fixer, verify or spec start that every other gate admits. Dispatch runs before delivery
 * because a delivery frees a slice only on a later pulse, never in the same one.
 * In-flight marks for both writes persist under `.plot/state/`, so a daemon
 * restart inside their 90 s lifetime starts nothing twice.
 *
 * A delivery mark file that exists and cannot be read starts no delivery.
 *
 * @param opts - where the fleet acts; `scripts` is the daemon's own port.
 * @param warn - receives a one-line reason when the pass throws.
 * @param queueHeld - the slices the queue's last tick held, or `null` before a tick has run.
 * @param stopped - true once the daemon has a stop request; dispatch, the fixer pass and the review pass then start no agent, while delivery, verification and design finish their bookkeeping.
 * @param conversationHolds - the merge pass's conversation holds, kept by the caller for the daemon's life.
 * @param notOpenHolds - the merge pass's `pr-not-open` holds, kept by the caller for the daemon's life.
 * @param mergeabilityOwed - answers the PR pass's current owed mergeability map, which the merge pass hands a conflicting or host-refused PR to; read on every pass because the PR pass replaces the map.
 * @returns the function to hand to {@link fleetScan} as `after`.
 */
export const fleetAutoWrites = (
  opts: ActOptions,
  warn: (line: string) => void,
  queueHeld: () => readonly HeldSlice[] | null = () => null,
  stopped: () => boolean = () => false,
  conversationHolds: ConversationHolds = new Map(),
  notOpenHolds: NotOpenHolds = new Map(),
  mergeabilityOwed: () => Map<number, number> = () => new Map(),
): ((pulse: FleetReading) => Promise<void>) => {
  // IN MEMORY, FOR THE DAEMON'S LIFE: a restart loses it, the brief either
  // landed or did not, and the next pass asks again.
  const briefsAsked = new Set<string>();
  // Reset epoch per branch whose brief ask ended at the usage limit; same life.
  const briefWaits = new Map<string, number>();
  // END COUNTS PER BRANCH, AND THE BRANCHES ALREADY SPENT, seeded from the
  // spent files so a restart keeps the bound and does not log a spent branch again.
  const briefEnds = new Map<string, number>();
  const briefSpent = new Set<string>();
  for (const record of readAllBriefSpent(opts.repoRoot)) {
    briefEnds.set(record.branch, record.ends);
    briefSpent.add(record.branch);
  }
  // SLUGS ALREADY LOGGED AS HELD FOR A REJECTION, so a plan held across many
  // passes is named in the log once rather than every tick.
  const deliverHeldLogged = new Set<string>();
  // WHETHER A MERGED BRANCH CARRIED WORK, for the daemon's life: a merge commit cannot change.
  const deliverCarried = new Map<string, boolean>();
  // THE DEFAULT BRANCH'S RESTRICTION READING, reused for 10 minutes under one State branch value.
  const deliverRestriction: RestrictionMemo = { current: null };
  const progressSent = new Map<string, string>();
  // THE (PR, HEAD) PAIRS THE HOST REFUSED TO MERGE, for the daemon's life: a restart asks once more.
  const mergeRefused = new Map<number, string>();
    // THE FIXER REFUSALS ALREADY LOGGED, for the daemon's life: one line per PR, head and reason.
  const fixerLogged = new Set<string>();
  // THE REVIEW START REFUSALS ALREADY LOGGED, for the daemon's life: one line per PR, head and reason.
  const reviewLogged = new Set<string>();
  const reviewLockSeen: ReviewLockSeen = new Map();
  // THE TICKET REFUSALS ALREADY LOGGED, for the daemon's life: one line per PR, head and reason.
  const ticketLogged = new Set<string>();
  const ticketPlanLogged = new Set<string>();
  const shapeRoundLogged = new Set<string>();
  const cycleApprovalLogged = new Set<string>();
  // PER TICKET, when this daemon first saw its decision panel dead with no moderation.
  const cycleApprovalDeadSince = new Map<string, number>();
  const admitLogged = new Set<string>();
  // THE plot/main STATUS LAST WRITTEN PER PR, kept in .plot/state/main-status.json
  // so a restart writes only what changed; the reads it needs are kept for the daemon's life.
  const mainStatus = mainStatusState(opts);
  // THE MERGER-APP HOLDS ALREADY LOGGED, for the daemon's life: one line per PR, head and reason.
  const mergeLogged = new Set<string>();
  // THE MERGER APP CHECK, held for the daemon's life: read again only after
  // the key's directory or the config changed, and before a merge as the App.
  const mergerApp = mergerAppHeld();
  // WHAT THIS DAEMON DISPATCHED, the set it renews each pass. The shared marks
  // on disk are merged in by `maybeAutoDispatch` for the budget arithmetic.
  let own = new Set<string>();
  return async (pulse) => {
    try {
      const controls = await readFleetSettings(opts);
      const { entries } = await readAgentRegistryWithInfo(opts.repoRoot, undefined, {
        scriptsDir: opts.scriptsDir,
        cleanliness: deskCleanliness,
      });
      const machine = readOnce(() => readMachine(opts));
      const headroom = async () => (await machine()).headroom;
      // A STOP THAT ARRIVED DURING THE SCAN STARTS NO NEW AGENT: only dispatch
      // creates one, so only it is skipped (#1577).
      if (!stopped()) {
        // THE MACHINE IS READ FOR AN ELIGIBLE SLICE ONLY: with none, the
        // planner starts nothing whatever the machine reads.
        const eligible = controls.autoDispatch && pulse.plans.some(
          (p) => dispatchPhase(p.phase) && p.slices.some((w) => w.verdict === 'eligible'),
        );
        own = maybeAutoDispatch(opts, pulse, controls, entries, own, eligible ? await machine() : undefined, briefsAsked, briefWaits, undefined, briefEnds, briefSpent, await briefHomeOf(opts), controls.autoDispatch ? await openPrHeadsOf(opts) : new Set(), controls.autoDispatch ? await refusedBranchesOf(opts, pulse) : new Set());
      }
      await runAutoDeliverPass(opts, pulse, undefined, deliverHeldLogged, deliverCarried, deliverRestriction);
      await runAutoProgressPass(opts, pulse, progressSent);
      // A FIXER IS AN AGENT, so a stop skips its start as it skips dispatch.
      if (!stopped()) {
        await runAutoFixerPass(opts, fixerLogged, Date.now(), undefined, undefined, {
          headroom,
          machineOverride: controls.machineOverride,
          held: queueHeld(),
        });
      }
      // A REVIEW IS AN AGENT RUN, so a stop skips its start too. It goes
      // before the merge, because a merge needs `plot/review` success.
      if (!stopped()) await runAutoReviewPass(opts, reviewLogged, undefined, undefined, undefined, reviewLockSeen);
      // A TICKET STARTS NO AGENT: it is a tracker write and a status, so a stop does not skip it.
      await runAutoTicketPass(opts, ticketLogged);
      // A ROUTE LINE IS A RUN-LOG WRITE: a stop does not skip it.
      await runRouteLinesPass(opts).catch((e: unknown) =>
        warn(`plot-fleetd: route-line pass failed: ${e instanceof Error ? e.message : String(e)}`),
      );
      // THE plot/main STATUS STARTS NO AGENT either: a stop does not skip it.
      await runAutoMainStatusPass(opts, mainStatus).catch((e: unknown) =>
        warn(`plot-fleetd: plot/main status pass failed: ${e instanceof Error ? e.message : String(e)}`),
      );
      // ONE MERGE PER PASS, after delivery has read the merges already landed.
      // Under `--once` the scan clock does not run, so this never does either.
      await runAutoMergePass(opts, mergeRefused, undefined, undefined, mergeLogged, mergerApp, conversationHolds, notOpenHolds, mergeabilityOwed());
      // VERIFICATION GOES LAST: it takes an agent slot only when the queue
      // held no slice on `no-free-agent`, and dispatch has just had its turn.
      await runAutoVerifyPass(opts, pulse, {
        headroom,
        machineOverride: controls.machineOverride,
        held: queueHeld(),
      });
      // SPEC RUNS GO LAST, AFTER VERIFICATION: both read the same slot
      // refusals and the fleet runs at most one of either kind at a time, so
      // verification — the longer-standing pass — gets first claim on a free
      // slot each tick.
      await runAutoDesignPass(opts, pulse, {
        headroom,
        machineOverride: controls.machineOverride,
        held: queueHeld(),
        verifying: verifyingCount(opts.repoRoot) > 0 ? new Set(['_verify']) : new Set<string>(),
      });
      // A TICKET'S PLAN RUN IS AN AGENT, so a stop skips the pass; its settle
      // half starts nothing and runs again on the next pass.
      if (!stopped()) {
        await runAutoTicketPlanPass(opts, ticketPlanLogged).catch((e: unknown) =>
          warn(`plot-fleetd: ticket-plan pass failed: ${e instanceof Error ? e.message : String(e)}`),
        );
        // A SHAPE ROUND IS AN AGENT RUN, so a stop skips it with the ticket-plan pass.
        await runAutoShapeRoundPass(opts, shapeRoundLogged).catch((e: unknown) =>
          warn(`plot-fleetd: shape-round pass failed: ${e instanceof Error ? e.message : String(e)}`),
        );
        // A DECISION PANEL IS AN AGENT RUN AND AN APPROVAL MERGES, so a stop skips both.
        await runAutoCycleApprovalPass(opts, cycleApprovalLogged, cycleApprovalDeadSince).catch((e: unknown) =>
          warn(`plot-fleetd: cycle-approval pass failed: ${e instanceof Error ? e.message : String(e)}`),
        );
        // AN ADMISSION PUSHES A SPRINT COMMIT, so a stop skips it with the passes above.
        await runAutoAdmitPass(opts, admitLogged).catch((e: unknown) =>
          warn(`plot-fleetd: admission pass failed: ${e instanceof Error ? e.message : String(e)}`),
        );
      }
    } catch (e) {
      warn(`plot-fleetd: automatic writes failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
};
