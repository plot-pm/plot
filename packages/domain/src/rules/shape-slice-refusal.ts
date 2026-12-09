/**
 * The refusals that read a letter on a slice: an `I` plan holds two slices at
 * most and no slice letter, and an `A` or `O` exception sits on the first
 * slice only.
 *
 * @concept plan-shape
 */
import type { ShapeLetter, SliceShape } from './plan-shape.js';
import type { ShapeReading } from './shape-reading.js';

/** The slice letter refusals, in the order {@link shapeSliceRefusal} asks them. */
export type ShapeSliceRefusal =
  | 'shape-i-slices'
  | 'shape-slice-letter-on-i'
  | 'shape-slice-letter-invalid'
  | 'shape-slice-exception-not-first';

/**
 * The letter a plan's slice rules read: the author's letter, or the juror's
 * letter where the author's reads `NONE` or `UNKNOWN`.
 *
 * @param reading - the two letters from `shapeReadingAt`.
 * @returns the letter, or `undefined` where neither the author nor the juror
 *   names one. Never throws.
 */
export const planLetter = (reading: ShapeReading): ShapeLetter | undefined => {
  if (reading.author !== 'NONE' && reading.author !== 'UNKNOWN') return reading.author;
  return reading.juror.juror === 'letter' ? reading.juror.letter : undefined;
};

const branchList = (slices: readonly SliceShape[]): string => slices.map((s) => s.branch).join(', ');

/**
 * The first slice letter refusal a plan calls for, with its next step.
 *
 * In order: `shape-i-slices` for an `I` plan with more than two slices;
 * `shape-slice-letter-on-i` for an `I` plan with any slice letter;
 * `shape-slice-letter-invalid` for a slice letter that is not `A` or `O`, or
 * equals the plan's letter, including an annotation that reads `NONE` or
 * `UNKNOWN`; `shape-slice-exception-not-first` for a slice letter on any slice
 * but the first. A slice is one branch line, so the count and the first slice
 * follow the branch lines in file order, deferred lines included.
 *
 * @param letter - the plan's letter from {@link planLetter}; `undefined` skips
 *   every rule.
 * @param slices - the plan's branch lines from `planShape(text).slices`.
 * @returns the reason and a detail naming the next step, or `undefined`.
 *   Never throws.
 */
export const shapeSliceRefusal = (
  letter: ShapeLetter | undefined,
  slices: readonly SliceShape[],
): { reason: ShapeSliceRefusal; detail: string } | undefined => {
  if (letter === undefined) return undefined;
  const lettered = slices.filter((s) => s.shape !== undefined);
  if (letter === 'I' && slices.length > 2) {
    return {
      reason: 'shape-i-slices',
      detail: `an I plan holds two slices at most, and this plan names ${slices.length} (${branchList(slices)}) — merge the slices to two, or change the letter and run the shape round again.`,
    };
  }
  if (letter === 'I' && lettered.length > 0) {
    return {
      reason: 'shape-slice-letter-on-i',
      detail: `an I plan carries no slice letter, and ${branchList(lettered)} carries one — remove the slice letter, or change the plan's letter.`,
    };
  }
  const invalid = lettered.find((s) => (s.shape !== 'A' && s.shape !== 'O') || s.shape === letter);
  if (invalid !== undefined) {
    const why = invalid.shape === letter ? `equals the plan's letter ${letter}` : 'is not A or O';
    return {
      reason: 'shape-slice-letter-invalid',
      detail: `the slice letter of ${invalid.branch} reads ${invalid.shape}, which ${why} — write A or O, or remove it.`,
    };
  }
  const late = slices.slice(1).find((s) => s.shape !== undefined);
  if (late !== undefined) {
    return {
      reason: 'shape-slice-exception-not-first',
      detail: `the slice letter ${late.shape} sits on ${late.branch}, and an exception belongs to the first slice only — move the lettered slice first, or split the plan.`,
    };
  }
  return undefined;
};
