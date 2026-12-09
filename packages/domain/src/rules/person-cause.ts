import { shapeDisputed, shapeOwed, type ArmShape } from './approval-arm.js';

/** Why an approval owes a person. */
export type PersonCause = 'shape-disagree' | 'shape-o' | 'design' | 'in-session';

/**
 * Answers why a plan on the `person` arm of `approvalArm` owes a person.
 *
 * Where several causes hold, the first of `shape-disagree`, `shape-o`,
 * `design`, `in-session` answers.
 *
 * @param plan - the plan's normalized phase and declared review channel.
 * @param shape - the shape reading the arm was decided on.
 * @returns `shape-disagree` where the author letter and the juror letter
 *   disagree under `Shape gates: disagree` or `all`; `shape-o` where the
 *   author letter, the juror letter or a slice letter is O under
 *   `Shape gates: all`; `design` for a plan in
 *   the Design phase; `in-session` otherwise. Never throws.
 */
export const personCause = (plan: { phase: string; review: string }, shape: ArmShape): PersonCause => {
  if (shapeDisputed(shape)) return 'shape-disagree';
  if (shapeOwed(shape)) return 'shape-o';
  return plan.phase.trim().toLowerCase() === 'design' ? 'design' : 'in-session';
};

/**
 * The words naming a plan's letters and where they were read:
 * `author V, juror O on 1a2b3c4`, or `in the checkout` where no commit was
 * named. A missing letter reads `no author letter` or `no juror letter`, and
 * each O slice line adds `slice <branch> O`.
 *
 * @param shape - the shape reading of a plan that {@link personCause} answers
 *   `shape-disagree` or `shape-o` for.
 * @returns the phrase; `''` for the gates off, and for a reading with neither
 *   a disagreement of two letters nor an O under `all`.
 */
export const shapeLetters = (shape: ArmShape): string => {
  if (shape.gates === 'off') return '';
  const { author, juror, slices } = shape.reading;
  const disputed = juror.juror === 'letter' && shapeDisputed(shape);
  if (!disputed && !shapeOwed(shape)) return '';
  const where = shape.head === undefined || shape.head === '' ? 'in the checkout' : `on ${shape.head.slice(0, 7)}`;
  const parts = [
    author === 'NONE' || author === 'UNKNOWN' ? 'no author letter' : `author ${author}`,
    juror.juror === 'letter' ? `juror ${juror.letter}` : 'no juror letter',
    ...(shape.gates === 'all' ? slices.filter((s) => s.shape === 'O').map((s) => `slice ${s.branch} O`) : []),
  ];
  return `${parts.join(', ')} ${where}`;
};

/**
 * The detail of a `review-human` refusal for an approval that names no
 * reviewer, worded from its cause.
 *
 * @param slug - the plan's slug.
 * @param cause - the cause from {@link personCause}.
 * @param shape - the shape reading, which names the letters for `shape-disagree` and `shape-o`.
 * @returns the sentence.
 */
export const personCauseDetail = (slug: string, cause: PersonCause, shape: ArmShape): string => {
  switch (cause) {
    case 'shape-disagree':
      return `plan '${slug}' reads ${shapeLetters(shape)} — a person approves it. Name the reviewer with --who.`;
    case 'shape-o':
      return `plan '${slug}' reads ${shapeLetters(shape)} — a person approves it, and the plan names a domain expert and domain examples. Name the reviewer with --who.`;
    case 'design':
      return `plan '${slug}' is in the Design phase — a person approves it. Name the reviewer with --who.`;
    case 'in-session':
      return `plan '${slug}' declares 'Review: in-session' — name the reviewer with --who.`;
  }
};
