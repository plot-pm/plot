/**
 * The shape refusal a plan's shape reading calls for, asked by `approve` and
 * by the plan card in one order.
 *
 * @concept plan-shape
 */
import type { ArmShape } from './approval-arm.ts';
import type { SliceShape } from './plan-shape.ts';
import { planLetter, shapeSliceRefusal, type ShapeSliceRefusal } from './shape-slice-refusal.ts';

/**
 * The shape reading an approval takes: {@link ArmShape}, or the `Shape gates`
 * word that names none of the levels.
 */
export type ApproveShape = ArmShape | { readonly gates: 'unrecognised'; readonly word: string };

/** The shape refusals, in the order `approve` asks them. */
export type ShapeRefusal =
  | 'shape-gates-unrecognised'
  | 'shape-juror-ambiguous'
  | 'shape-juror-unreadable'
  | 'shape-h'
  | ShapeSliceRefusal;

/**
 * The shape refusal a plan's shape reading calls for, or `undefined`.
 *
 * A slice is one branch of `branches`, in the parser's order, so the count
 * covers the `### <name> (Branch: <branch>)` heading format and the bullet
 * format alike. A slice's letter comes from the shape reading's bullet line for
 * that branch. `planShape` takes any backticked `x/y` bullet as a branch line,
 * so a bullet whose path the parser does not name as a branch is no slice.
 *
 * @param slug - the plan's slug.
 * @param shape - the shape reading.
 * @param branches - the plan's branches from the plan parser.
 * @returns `shape-gates-unrecognised` naming the word and the six accepted
 *   words; `shape-juror-ambiguous` naming the newest round's juror files;
 *   `shape-juror-unreadable` naming the file; `shape-h` where the author
 *   letter or the juror letter reads H, naming which letter reads H and the
 *   split into separate plans; `shape-i-slices`, `shape-slice-letter-on-i`,
 *   `shape-slice-letter-invalid` and `shape-slice-exception-not-first` from
 *   {@link shapeSliceRefusal}, naming the plan and the next step; `undefined`
 *   under `off` and for every other reading.
 */
export const shapeRefusal = (
  slug: string,
  shape: ApproveShape,
  branches: readonly string[],
): { reason: ShapeRefusal; detail: string } | undefined => {
  if (shape.gates === 'unrecognised') {
    return {
      reason: 'shape-gates-unrecognised',
      detail: `the 'Shape gates' config key reads '${shape.word}', which is none of on, true, disagree, all, off, false — set it to one of the six.`,
    };
  }
  if (shape.gates === 'off') return undefined;
  const juror = shape.reading.juror;
  if (juror.juror === 'ambiguous') {
    return {
      reason: 'shape-juror-ambiguous',
      detail: `round ${juror.round} of '${slug}' holds ${juror.files.length} juror files: ${juror.files.join(', ')} — remove the extra juror file from round ${juror.round}, or run /challenge-the-plan again, which writes round ${juror.round + 1}; the gate reads only the newest round.`,
    };
  }
  if (juror.juror === 'unreadable') {
    return {
      reason: 'shape-juror-unreadable',
      detail: `the juror file ${juror.file} of round ${juror.round} of '${slug}' names no shape letter (${juror.why}) — run the shape round again, which writes round ${juror.round + 1}; plot-panel.mjs check names the defect.`,
    };
  }
  const authorH = shape.reading.author === 'H';
  const jurorH = juror.juror === 'letter' && juror.letter === 'H' ? juror : undefined;
  if (authorH || jurorH !== undefined) {
    const which = [authorH ? 'author H' : '', jurorH ? 'juror H' : ''].filter((w) => w !== '').join(', ');
    const amend =
      jurorH !== undefined
        ? ` Where the juror's H is wrong, amend the plan and run the shape round again, which writes round ${jurorH.round + 1}.`
        : '';
    return {
      reason: 'shape-h',
      detail: `plan '${slug}' reads ${which} — an H plan carries UI, domain and integration complexity at once, and no single agent holds its slice list. Replace it with separate plans, one shape each: run /plot-idea once per part.${amend}`,
    };
  }
  const slices = [...new Set(branches)].map(
    (branch): SliceShape =>
      shape.reading.slices.find((s) => s.branch === branch && s.shape !== undefined) ?? { branch },
  );
  const slice = shapeSliceRefusal(planLetter(shape.reading), slices);
  if (slice !== undefined) return { reason: slice.reason, detail: `plan '${slug}': ${slice.detail}` };
  return undefined;
};
