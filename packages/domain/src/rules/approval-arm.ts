import { shapeAgreement, type ShapeReading } from './shape-reading.ts';

/**
 * Whether fleetd wrote a plan, read from its ticket's start record: `yes` for
 * a record, `no` for no record, `unread` for a record that does not decode or
 * a read that failed.
 */
export type FleetdWrote = 'yes' | 'no' | 'unread';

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
      /** Whether fleetd wrote the plan, read from its ticket's start record; absent reads `no`. */
      readonly fleetdWrote?: FleetdWrote;
      /** The ticket whose start record answered `yes`; absent where none did or none was read. */
      readonly ticket?: string;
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
/**
 * Whether the shape reading owes the plan a person because fleetd wrote it and
 * no juror has read it: under `Shape gates: disagree` or `all`, a start record
 * names the plan's ticket (`yes`) or cannot be read (`unread`), and the newest
 * shape round holds no juror letter.
 *
 * An `ambiguous` or `unreadable` juror reading does not count: a juror file
 * exists there, and the caller refuses it first.
 *
 * @param shape - the shape reading.
 * @returns true for `yes` or `unread` with an `author-only` or `unread`
 *   agreement under `disagree` or `all`; false otherwise.
 */
export const jurorAbsentOwed = (shape: ArmShape): boolean => {
  if (shape.gates !== 'disagree' && shape.gates !== 'all') return false;
  const wrote = shape.fleetdWrote ?? 'no';
  if (wrote === 'no') return false;
  const juror = shape.reading.juror.juror;
  if (juror === 'ambiguous' || juror === 'unreadable') return false;
  const agreement = shapeAgreement(shape.reading);
  return agreement === 'author-only' || agreement === 'unread';
};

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
 *   `all`, under `all` a plan whose author letter, juror letter or any
 *   slice letter is O ({@link shapeOwed}), and a plan that fleetd wrote and
 *   no juror letter reads under `disagree` or `all` ({@link jurorAbsentOwed}).
 *   `--who` must name a handle in `People`.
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
  if (shapeDisputed(shape) || shapeOwed(shape) || jurorAbsentOwed(shape)) return 'person';
  if (plan.phase.trim().toLowerCase() !== 'design') return 'pr';
  return review === 'pr' || review === 'none' || review === '' ? 'person' : 'pr';
};
