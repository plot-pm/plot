import { z } from 'zod';

import type { PlanStatus } from './phase.js';
import { licensedSpike, spikeOf, type SpikeSlice } from './spike.js';
import { awaitsSpike, spikeCardState, type SpikeCardState } from './spike-confirm.js';

/** The controls a plan card offers. Each boolean answers whether the card renders that control. */
export const CardControlsSchema = z.object({
  approve: z.boolean(),
  needsDesign: z.boolean().default(false),
  interrogate: z.boolean(),
  roundsBadge: z.boolean(),
  dispatch: z.boolean(),
  readyToStart: z.boolean(),
  approveSpike: z.boolean().default(false),
  confirmSlices: z.boolean().default(false),
  deliver: z.boolean().default(false),
  // plot-state: reading — where a Design plan stands against its spike; every board build re-reads it from the plan record and the pulse.
  spikeState: z.enum(['spike-not-approved', 'spike-approved', 'spike-merged']).nullable().default(null),
  // plot-state: reading — why a Design plan's spike record licenses no branch; every board build re-reads it from the plan record.
  spikeUnlicensed: z.enum([
    'spike-record-absent', 'spike-record-branchless', 'spike-record-unparseable', 'spike-none', 'spike-marker-moved', 'spike-branch-renamed',
  ]).nullable().default(null),
});
export type CardControls = z.infer<typeof CardControlsSchema>;

/** What `cardControls` reads of one plan. */
export interface CardControlsReadings {
  /** The plan's state as the file spells it, lowercased. */
  state: string;
  /** The plan's measured status. */
  status: PlanStatus;
  /** Whether the plan records a `Started:` entry. */
  started: boolean;
  /** The plan's slices; absent reads as a plan with no spike. */
  slices?: readonly SpikeSlice[];
  /** The `Spike approved:` record as written, or `''`. Absent reads as `''`. */
  spikeApproved?: string;
  /** Whether the host reports the spike branch's PR merged. Absent reads as not merged. */
  spikeMerged?: boolean;
}

/**
 * The controls a plan card offers.
 *
 * `approve` and `interrogate` hold on the `draft` and `design` states.
 * `needsDesign` holds on the `draft` state only. `roundsBadge` holds on the
 * `draft` and `design` states: the interrogation-rounds badge shows on a
 * Draft or Design card. `dispatch` holds where `status` is `approved` or `in-progress`. `readyToStart` holds where
 * `dispatch` holds and the plan records no `Started:` entry. `deliver` holds where
 * `status` is `deliverable` or `proven`.
 *
 * A control answers whether the card renders the button. It does not answer
 * whether the command succeeds: each command keeps its own preconditions.
 *
 * `approveSpike` holds on a `design` plan whose one `<!-- spike -->` branch is the
 * only branch of the first slice and which records no `Spike approved:` line.
 *
 * `spikeState` is the card's spike line (see {@link spikeCardState}), and
 * `spikeUnlicensed` is its reason on `spike-not-approved`, null otherwise. A
 * `design` plan whose spike has not merged offers no Approve at all
 * ({@link awaitsSpike}, the rule the approval's `spike-unmerged` refusal asks),
 * and once the spike has merged `confirmSlices` holds and the plan's Approve
 * control reads *Confirm slices and approve*.
 *
 * @param readings - the plan's state, status, started record, slices, spike record and spike merge reading.
 * @returns the control booleans, the spike state and its unlicensed reason.
 */
export const cardControls = (readings: CardControlsReadings): CardControls => {
  const draft = readings.state === 'draft';
  const underReview = draft || readings.state === 'design';
  const dispatch = readings.status === 'approved' || readings.status === 'in-progress';
  const slices = readings.slices ?? [];
  const spike = spikeOf(slices);
  const approveSpike =
    readings.state === 'design' &&
    !licensedSpike(readings.spikeApproved ?? '', slices).licensed &&
    spike !== undefined &&
    spike.slice === 0 &&
    slices[0].branches.length === 1;
  const spikeCard = spikeCardState(readings);
  const spikeState: SpikeCardState | null = spikeCard?.state ?? null;
  const waits = awaitsSpike(readings.state, slices, readings.spikeMerged === true);
  return {
    approve: underReview && !waits,
    needsDesign: draft,
    interrogate: underReview,
    roundsBadge: underReview,
    dispatch,
    readyToStart: dispatch && !readings.started,
    approveSpike,
    confirmSlices: underReview && spikeState !== null && !waits,
    deliver: readings.status === 'deliverable' || readings.status === 'proven',
    spikeState,
    spikeUnlicensed: spikeCard?.reason ?? null,
  };
};
