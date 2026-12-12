/**
 * The author's and the blind juror's shape letters of one plan, read from one
 * tree, and whether they agree.
 *
 * @concept plan-shape
 */
import { planShape, type ShapeLetter, type ShapeRead, type SliceShape } from './plan-shape.ts';
import { readJuror } from './panel.ts';
import { planDomain, type PlanDomain } from './plan-domain.ts';
import { newestShapeRound, SHAPE_COMMITMENT, type PanelFile } from './shape-tally.ts';

/** The juror letter of a plan's newest shape round. */
export type JurorReading =
  | { readonly juror: 'letter'; readonly letter: ShapeLetter; readonly round: number; readonly file: string }
  /** No juror file; `round` is the newest round where a moderation-only round exists. */
  | { readonly juror: 'absent'; readonly round?: number }
  | { readonly juror: 'ambiguous'; readonly round: number; readonly files: readonly string[] }
  | { readonly juror: 'unreadable'; readonly round: number; readonly file: string; readonly why: string };

/** One plan's two shape letters. */
export interface ShapeReading {
  /** The author's letter from {@link planShape}; `NONE` and `UNKNOWN` count as no letter. */
  readonly author: ShapeRead;
  readonly juror: JurorReading;
  /** Every branch line under `## Slices` or `## Branches`, in file order, from {@link planShape}. */
  readonly slices: readonly SliceShape[];
  /**
   * The plan's domain expert and domain examples from {@link planDomain}.
   * Absent reads as no expert and no examples.
   */
  readonly domain?: PlanDomain;
}

/** Whether the two letters agree, or which of them exists. */
export type LetterAgreement = 'agree' | 'disagree' | 'juror-only' | 'author-only' | 'unread';

/** The lens a juror file names: its name without the `shape-r<N>-` prefix and `.md`. */
const lensOf = (name: string): string => name.replace(/^shape-r\d+-/, '').replace(/\.md$/, '');

/**
 * Reads the author letter and the juror letter of one plan.
 *
 * The juror letter comes from the newest shape round that
 * {@link newestShapeRound} selects; an older round is never read, and the
 * round's moderation is never a juror file. The juror file is read through
 * `readJuror` with {@link SHAPE_COMMITMENT}, so only what the panel's gate
 * accepts is a letter.
 *
 * @param planText - the plan's text, read from the same tree as `panelFiles`.
 * @param panelFiles - the names and texts of the files directly in the plan's
 *   panel directory; `[]` where the directory is absent or empty.
 * @returns the author letter, the plan's branch lines with their slice
 *   letters, the domain record, and the juror letter: `letter`; `absent` where
 *   the newest round holds no juror file or no round exists; `ambiguous` with
 *   every file name where the newest round holds two or more juror files;
 *   `unreadable` with the file name and the gate's reason where the file
 *   commits to no letter. Never throws.
 */
export const shapeReadingAt = (planText: string, panelFiles: readonly PanelFile[]): ShapeReading => {
  const { shape: author, slices } = planShape(planText);
  const domain = planDomain(planText);
  const round = newestShapeRound(panelFiles);
  if (round === undefined) return { author, juror: { juror: 'absent' }, slices, domain };
  const [only, ...rest] = round.jurors;
  if (only === undefined) return { author, juror: { juror: 'absent', round: round.round }, slices, domain };
  if (rest.length > 0) {
    return { author, juror: { juror: 'ambiguous', round: round.round, files: round.jurors.map((f) => f.name) }, slices, domain };
  }
  const read = readJuror(lensOf(only.name), only.text, SHAPE_COMMITMENT);
  return read.read === 'committed'
    ? { author, juror: { juror: 'letter', letter: read.position as ShapeLetter, round: round.round, file: only.name }, slices, domain }
    : { author, juror: { juror: 'unreadable', round: round.round, file: only.name, why: read.why }, slices, domain };
};

/**
 * Answers whether a plan's two shape letters agree.
 *
 * An author letter of `NONE` or `UNKNOWN` counts as absent. A juror reading of
 * `ambiguous` or `unreadable` counts as absent here; a caller that refuses
 * those two reads them before it reads the agreement.
 *
 * @param reading - the two letters from {@link shapeReadingAt}.
 * @returns `agree` or `disagree` where both letters exist, `juror-only` or
 *   `author-only` where one does, and `unread` where neither does. Never throws.
 */
export const shapeAgreement = (reading: ShapeReading): LetterAgreement => {
  const author = reading.author === 'NONE' || reading.author === 'UNKNOWN' ? undefined : reading.author;
  const juror = reading.juror.juror === 'letter' ? reading.juror.letter : undefined;
  if (author !== undefined && juror !== undefined) return author === juror ? 'agree' : 'disagree';
  if (juror !== undefined) return 'juror-only';
  return author !== undefined ? 'author-only' : 'unread';
};
