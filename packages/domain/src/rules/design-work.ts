import type { ClaimAnswer } from './claim.ts';
import { SPEC_PLACEHOLDER, specOf } from '../workflows/needs-design.ts';
import type { MergedAnswer, PrLookup } from '../ports/host.ts';

/**
 * Whether a plan's `## Spec` section carries no design work yet: absent, empty,
 * or still the placeholder. A section holding only a link to a `DESIGN-*.md`
 * file counts as written.
 *
 * @param text - the plan's full text.
 * @returns `true` when the section is empty.
 */
export const specIsEmpty = (text: string): boolean => {
  const body = specOf(text);
  return body === '' || body === SPEC_PLACEHOLDER;
};

/** A plan file read from a spec branch: its text, no plan file in the tree, or a read that failed. */
export type SpecPlanRead =
  | { readonly kind: 'read'; readonly text: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable' };

/** What `specRestartArm` reads about one plan's spec branch. */
export interface SpecRestartReadings {
  /** `claimTip`'s answer for `idea/<slug>-spec` on origin. */
  readonly specRef: ClaimAnswer;
  /** Whether a spec run of the plan is going on this machine. */
  readonly runningHere: boolean;
  /** The host's newest PR for the spec branch, or `'unknown'` where the host could not answer. */
  readonly pr: PrLookup | 'unknown';
  /** The plan file on the spec branch. */
  readonly plan: SpecPlanRead;
  /** Whether the host merged any PR for the spec branch. */
  readonly merged: MergedAnswer;
}

/** Why `specRestartArm` performs nothing. */
export type SpecRestartRefusal = 'unknown' | 'running' | 'open-pr' | 'merged' | 'plan-unreadable';

/** What `specRestartArm` answers: the arm to perform, or the refusal. */
export type SpecRestartArm =
  | { readonly arm: 'start' }
  | { readonly arm: 'delete-then-start' }
  | { readonly arm: 'pr-opened' }
  | { readonly arm: 'refused'; readonly reason: SpecRestartRefusal };

/**
 * The arm `plot-design restart` performs for one plan's spec branch.
 *
 * - `unknown` where the spec ref, or for a `work` ref the PR, cannot be read.
 * - `running` where a spec run is going on this machine.
 * - `start` for an `absent` ref; `delete-then-start` for a `claim-only` ref.
 * - For a `work` ref: `open-pr` for an open PR, `merged` for a merged PR;
 *   `pr-opened` for no PR and a written `## Spec`; `plan-unreadable` where
 *   the plan read failed; `merged` where the host does not answer
 *   `not-merged`; `delete-then-start` otherwise. A `missing` plan reads as
 *   an empty spec.
 *
 * @param readings - the spec ref, the run, the PR, the plan and the merge answer.
 * @returns the arm, or the refusal and its reason. Never throws.
 */
export const specRestartArm = (readings: SpecRestartReadings): SpecRestartArm => {
  const refuse = (reason: SpecRestartRefusal): SpecRestartArm => ({ arm: 'refused', reason });
  if (readings.specRef === 'unknown') return refuse('unknown');
  if (readings.runningHere) return refuse('running');
  if (readings.specRef === 'absent') return { arm: 'start' };
  if (readings.specRef === 'claim-only') return { arm: 'delete-then-start' };
  const pr = readings.pr;
  if (pr === 'unknown') return refuse('unknown');
  if (pr !== null && pr.state === 'OPEN') return refuse('open-pr');
  if (pr !== null && pr.state === 'MERGED') return refuse('merged');
  if (readings.plan.kind === 'unreadable') return refuse('plan-unreadable');
  const written = readings.plan.kind === 'read' && !specIsEmpty(readings.plan.text);
  if (pr === null && written) return { arm: 'pr-opened' };
  if (readings.merged !== 'not-merged') return refuse('merged');
  return { arm: 'delete-then-start' };
};

/** What `designWork` answers: start a spec run, retry its PR, or do nothing. */
export type DesignWorkAnswer = 'write-spec' | 'open-pr' | 'none';

/** What `designWork` reads about one Design plan. */
export interface DesignWorkReadings {
  /** The plan's phase, as the default branch reads it. */
  readonly state: string;
  /** The plan's full text, at the default branch. */
  readonly text: string;
  /** `claimTip`'s answer for `idea/<slug>-spec` on origin. */
  readonly specRef: ClaimAnswer;
  /** Whether the plan's failure record under the current `Design:` commit reads `pr-not-opened`. */
  readonly prRetry: boolean;
}

/**
 * What a Design plan's spec needs from the fleet: `write-spec` for a plan with
 * an empty `## Spec` section and no claim on `idea/<slug>-spec`, `open-pr` for
 * a written spec whose last run failed to open a PR, `none` otherwise.
 *
 * Only a `design` plan is read; every other phase answers `none`. `unknown`
 * answers `none`: an unreadable ref must neither start a run nor record a
 * failure.
 *
 * @param readings - the plan's state, text and spec ref.
 * @returns the answer.
 */
export const designWork = (readings: DesignWorkReadings): DesignWorkAnswer => {
  if (readings.state !== 'design') return 'none';
  if (!specIsEmpty(readings.text)) return 'none';
  if (readings.specRef === 'absent') return 'write-spec';
  if (readings.specRef === 'work' && readings.prRetry) return 'open-pr';
  return 'none';
};

/** What `specDeclined` answers about a Design plan's claim branch. */
export type SpecDeclinedAnswer = 'host-unknown' | 'declined' | 'pr-open' | 'start';

/**
 * Reads the host's answer for `idea/<slug>-spec`, after `specStart` answers
 * `ask-host`. A closed PR at or below `answeredPr` is one a person already
 * answered with a restart, so the restart wins over it and this answers
 * `start`; above it, the branch is `declined`. An open PR answers `pr-open`:
 * start nothing, record nothing.
 *
 * @param pr - the host's newest PR for the branch, or `'unknown'` where the
 *   host could not answer.
 * @param answeredPr - the PR number a restart has already answered, or `0`.
 * @returns the answer.
 */
export const specDeclined = (pr: PrLookup | 'unknown', answeredPr: number): SpecDeclinedAnswer => {
  if (pr === 'unknown') return 'host-unknown';
  if (pr === null) return 'start';
  if (pr.state === 'OPEN') return 'pr-open';
  return pr.number <= answeredPr ? 'start' : 'declined';
};

