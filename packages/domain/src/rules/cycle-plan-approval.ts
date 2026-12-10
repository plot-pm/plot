/**
 * Whether fleetd tries to approve a cycle plan after its decision panel.
 *
 * @module
 */
import { approvalArm } from './approval-arm.js';
import { readJuror, readPanel, type Commitment } from './panel.js';
import { shapeRefusal, type ApproveShape } from './shape-refusal.js';

/** The commitment a cycle plan's decision panel writes: `Position: <proceed|amend|reject>`. */
export const CYCLE_PLAN_COMMITMENT: Commitment = { label: 'Position', positions: ['proceed', 'amend', 'reject'] };

/** One file of a plan's panel directory. */
export interface CyclePanelFile {
  readonly name: string;
  readonly text: string | null;
}

/** The readings {@link cyclePlanApproval} decides from. */
export interface CyclePlanApprovalInput {
  /** The plan's slug. */
  readonly slug: string;
  /** The decision panel's juror files, from {@link cycleJurorFiles}. */
  readonly jurors: readonly CyclePanelFile[];
  /** The text of the panel's `panel.md`; `null` where the head holds none. */
  readonly moderation: string | null;
  /** Whether the panel run has ended; read only where `moderation` is `null`. */
  readonly ended: boolean;
  /** The plan's normalized phase and declared review channel. */
  readonly plan: { readonly phase: string; readonly review: string };
  /** The shape reading at the plan PR's head, as `approve` reads it. */
  readonly shape: ApproveShape;
  /** The plan's branches from the plan parser. */
  readonly branches: readonly string[];
}

/** The answer of {@link cyclePlanApproval}. */
export type CyclePlanApproval =
  | { readonly decision: 'approve' }
  | { readonly decision: 'unapproved'; readonly why: string }
  | { readonly decision: 'wait' };

const MODERATION = /^(?:.*-)?panel(?:-r\d+)?\.md$/;
const OTHER_ROUND = /^(?:shape|verify)-/;

/**
 * Selects the decision panel's juror files from a panel directory.
 *
 * @param files - the directory's files.
 * @returns the `.md` files that are no moderation (`panel.md`, `*-panel.md`,
 *   `panel-r<N>.md`) and no shape or verify round (`shape-*`, `verify-*`), in
 *   the order given.
 */
export const cycleJurorFiles = <F extends { readonly name: string }>(files: readonly F[]): F[] =>
  files.filter((f) => f.name.endsWith('.md') && !MODERATION.test(f.name) && !OTHER_ROUND.test(f.name));

const lensOf = (name: string): string => name.replace(/\.md$/, '');

/**
 * Decides whether fleetd tries to approve a cycle plan.
 *
 * @param input - the panel files, the run's state, the plan and its shape reading.
 * @returns `wait` where the head holds no moderation and the run has not
 *   ended; `approve` where the moderation and every juror file name `proceed`,
 *   no shape refusal holds and the approval arm is `pr`; `unapproved` with the
 *   reason otherwise: no moderation after the run ended, a juror file that names
 *   no position, a juror or moderation naming `amend` or `reject`, an empty
 *   panel, a shape refusal, or an arm of `person` or `ballot`. Never throws.
 */
export const cyclePlanApproval = (input: CyclePlanApprovalInput): CyclePlanApproval => {
  if (input.moderation === null) {
    return input.ended ? { decision: 'unapproved', why: 'the panel ended and wrote no panel.md' } : { decision: 'wait' };
  }
  const panel = readPanel(input.jurors.map((f) => readJuror(lensOf(f.name), f.text, CYCLE_PLAN_COMMITMENT)));
  if (panel.panel === 'refused') {
    const named = panel.refusals.map((r) => (r.lens === '' ? r.why : `${r.lens}: ${r.why}`));
    return { decision: 'unapproved', why: `a juror named no position (${named.join('; ')})` };
  }
  if (panel.panel === 'divided') {
    const split = Object.entries(panel.positions).map(([p, lenses]) => `${p}: ${lenses.join(', ')}`);
    return { decision: 'unapproved', why: `the panel is divided (${split.join('; ')})` };
  }
  if (panel.position !== 'proceed') {
    return { decision: 'unapproved', why: `the panel names ${panel.position}` };
  }
  const moderation = readJuror('panel', input.moderation, CYCLE_PLAN_COMMITMENT);
  if (moderation.read !== 'committed') {
    return { decision: 'unapproved', why: `the moderation names no position (${moderation.why})` };
  }
  if (moderation.position !== 'proceed') {
    return { decision: 'unapproved', why: `the moderation names ${moderation.position}` };
  }
  const refusal = shapeRefusal(input.slug, input.shape, input.branches);
  if (refusal !== undefined) return { decision: 'unapproved', why: `${refusal.reason}: ${refusal.detail}` };
  if (input.shape.gates === 'unrecognised') return { decision: 'unapproved', why: 'shape-gates-unrecognised' };
  const arm = approvalArm(input.plan, input.shape);
  if (arm !== 'pr') return { decision: 'unapproved', why: `the approval arm is ${arm}` };
  return { decision: 'approve' };
};
