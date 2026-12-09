import { shapeDisputed, type ArmShape } from './approval-arm.js';

/** Why an approval owes a person. */
export type PersonCause = 'shape-disagree' | 'design' | 'in-session';

/**
 * Answers why a plan on the `person` arm of `approvalArm` owes a person.
 *
 * Where several causes hold, the first of `shape-disagree`, `design`,
 * `in-session` answers.
 *
 * @param plan - the plan's normalized phase and declared review channel.
 * @param shape - the shape reading the arm was decided on.
 * @returns `shape-disagree` where the author letter and the juror letter
 *   disagree under `Shape gates: disagree` or `all`; `design` for a plan in
 *   the Design phase; `in-session` otherwise. Never throws.
 */
export const personCause = (plan: { phase: string; review: string }, shape: ArmShape): PersonCause => {
  if (shapeDisputed(shape)) return 'shape-disagree';
  return plan.phase.trim().toLowerCase() === 'design' ? 'design' : 'in-session';
};

/**
 * The words naming a disputed plan's two letters and where they were read:
 * `author V, juror O on 1a2b3c4`, or `in the checkout` where no commit was named.
 *
 * @param shape - the shape reading of a plan that {@link personCause} answers
 *   `shape-disagree` for.
 * @returns the phrase; `''` for a reading with no disagreement.
 */
export const shapeLetters = (shape: ArmShape): string => {
  if (!shapeDisputed(shape) || shape.gates === 'off' || shape.reading.juror.juror !== 'letter') return '';
  const where = shape.head === undefined || shape.head === '' ? 'in the checkout' : `on ${shape.head.slice(0, 7)}`;
  return `author ${shape.reading.author}, juror ${shape.reading.juror.letter} ${where}`;
};

/**
 * The detail of a `review-human` refusal for an approval that names no
 * reviewer, worded from its cause.
 *
 * @param slug - the plan's slug.
 * @param cause - the cause from {@link personCause}.
 * @param shape - the shape reading, which names the letters for `shape-disagree`.
 * @returns the sentence.
 */
export const personCauseDetail = (slug: string, cause: PersonCause, shape: ArmShape): string => {
  switch (cause) {
    case 'shape-disagree':
      return `plan '${slug}' reads ${shapeLetters(shape)} — a person approves it. Name the reviewer with --who.`;
    case 'design':
      return `plan '${slug}' is in the Design phase — a person approves it. Name the reviewer with --who.`;
    case 'in-session':
      return `plan '${slug}' declares 'Review: in-session' — name the reviewer with --who.`;
  }
};
