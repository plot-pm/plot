import { shapeAgreement, type ShapeReading } from './shape-reading.js';

/** Who or what approves a plan. */
export type ApprovalArm = 'person' | 'pr' | 'ballot';

/**
 * The shape reading an approval takes: the `Shape gates` level, and where the
 * gates are on, the plan's two letters and the commit they were read at.
 */
export type ArmShape =
  | { readonly gates: 'off' }
  | {
      readonly gates: 'on' | 'disagree' | 'all';
      readonly reading: ShapeReading;
      /** The commit the reading was taken at; absent where it was read from a working tree. */
      readonly head?: string;
    };

/**
 * Whether the shape reading owes the plan a person: the author letter and the
 * blind juror letter disagree under `Shape gates: disagree` or `all`.
 *
 * @param shape - the shape reading.
 * @returns true for a disagreement under `disagree` or `all`; false for `off`,
 *   for `on`, and for `agree`, `juror-only`, `author-only` and `unread`.
 */
export const shapeDisputed = (shape: ArmShape): boolean =>
  (shape.gates === 'disagree' || shape.gates === 'all') && shapeAgreement(shape.reading) === 'disagree';

/**
 * Whether the shape reading owes the plan a person for an O: under
 * `Shape gates: all`, the author letter is O, the juror letter is O, or a slice
 * line carries the letter O.
 *
 * @param shape - the shape reading.
 * @returns true for an O letter or an O slice letter under `all`, also where
 *   the two letters agree; false for every other level and every reading with
 *   no O.
 */
export const shapeOwed = (shape: ArmShape): boolean =>
  shape.gates === 'all' &&
  (shape.reading.author === 'O' ||
    (shape.reading.juror.juror === 'letter' && shape.reading.juror.letter === 'O') ||
    shape.reading.slices.some((s) => s.shape === 'O'));

/**
 * The arm an approval takes.
 *
 * Keyed on the phase, the review channel and the shape reading, never on a
 * record alone: a record can be edited away by hand, and the phase is a value
 * the state gate holds.
 *
 * - `ballot`: `Review: ballot`, in every phase and every shape. The tally is
 *   the act of named people, and `approve` refuses it.
 * - `person`: a `design` plan on any other channel (`pr`, `in-session`, `NONE`
 *   or an empty field), an `in-session` plan in any phase, a plan whose
 *   author letter and juror letter disagree under `Shape gates: disagree` or
 *   `all`, and under `all` a plan whose author letter, juror letter or any
 *   slice letter is O ({@link shapeOwed}). `--who` must name a handle in
 *   `People`.
 * - `pr`: every other plan. The plan PR's merge is the approval.
 *
 * @param plan - the plan's normalized phase and declared review channel.
 * @param shape - the shape reading; `{ gates: 'off' }` where the config reads `off`.
 * @returns the arm.
 */
export const approvalArm = (plan: { phase: string; review: string }, shape: ArmShape): ApprovalArm => {
  const review = plan.review.trim().toLowerCase();
  if (review === 'ballot') return 'ballot';
  if (review === 'in-session') return 'person';
  if (shapeDisputed(shape) || shapeOwed(shape)) return 'person';
  if (plan.phase.trim().toLowerCase() !== 'design') return 'pr';
  return review === 'pr' || review === 'none' || review === '' ? 'person' : 'pr';
};
