/**
 * Whether a plan's shape letters changed between its approval and now.
 *
 * @concept plan-shape
 */
import type { ShapeLetter, ShapeRead } from './plan-shape.js';
import type { ShapeReading } from './shape-reading.js';

/** A letter, or `none` where the reading holds no letter in that place. */
export type DriftLetter = ShapeLetter | 'none';

/** One place whose letter differs between the two readings. */
export type ShapeChange =
  | { readonly what: 'author'; readonly from: DriftLetter; readonly to: DriftLetter }
  | { readonly what: 'juror'; readonly from: DriftLetter; readonly to: DriftLetter }
  | { readonly what: 'slice'; readonly branch: string; readonly from: DriftLetter; readonly to: DriftLetter };

/** What {@link shapeDrift} answers. */
export type ShapeDrift =
  | { readonly drift: 'clean' }
  | { readonly drift: 'no-reading' }
  | { readonly drift: 'drift'; readonly changes: readonly ShapeChange[] };

const letterOf = (read: ShapeRead | undefined): DriftLetter =>
  read === undefined || read === 'NONE' || read === 'UNKNOWN' ? 'none' : read;

/** The juror letter; `unread` for an `ambiguous` or `unreadable` reading, which holds no letter and no absence. */
const jurorOf = (reading: ShapeReading): DriftLetter | 'unread' => {
  const juror = reading.juror;
  if (juror.juror === 'letter') return juror.letter;
  return juror.juror === 'absent' ? 'none' : 'unread';
};

/** Each branch's slice letter, in file order; a branch named twice keeps its first line. */
const slicesOf = (reading: ShapeReading): Map<string, DriftLetter> => {
  const out = new Map<string, DriftLetter>();
  for (const slice of reading.slices) if (!out.has(slice.branch)) out.set(slice.branch, letterOf(slice.shape));
  return out;
};

/**
 * Compares the shape letters a plan held at its approval with the letters it holds now.
 *
 * An author letter of `NONE` or `UNKNOWN`, an `absent` juror reading, a slice
 * line with no letter, and a branch the reading does not name all count as no
 * letter (`none`). A place that holds a letter on one side and no letter on
 * the other is a change, so a letter that appears after approval and a letter
 * that disappears both answer `drift`. Two sides with no letter are equal.
 * A juror reading of `ambiguous` or `unreadable` holds no letter, and the
 * juror place is never a change while either side reads one of the two.
 *
 * @param atApproval - the reading of the tree that wrote the plan's `Approved:` line.
 * @param now - the reading of the tree to compare, such as `origin/<default>`.
 * @returns `no-reading` where `atApproval` holds no author, juror or slice
 *   letter; `drift` with each changed place, author first, then juror, then
 *   every slice by branch in `atApproval`'s order followed by branches only
 *   `now` names; `clean` otherwise. Never throws.
 */
export const shapeDrift = (atApproval: ShapeReading, now: ShapeReading): ShapeDrift => {
  const thenSlices = slicesOf(atApproval);
  const nowSlices = slicesOf(now);
  const thenAuthor = letterOf(atApproval.author);
  const thenJuror = jurorOf(atApproval);
  if (thenAuthor === 'none' && (thenJuror === 'none' || thenJuror === 'unread') && [...thenSlices.values()].every((l) => l === 'none')) {
    return { drift: 'no-reading' };
  }
  const changes: ShapeChange[] = [];
  const nowAuthor = letterOf(now.author);
  if (thenAuthor !== nowAuthor) changes.push({ what: 'author', from: thenAuthor, to: nowAuthor });
  const nowJuror = jurorOf(now);
  if (thenJuror !== 'unread' && nowJuror !== 'unread' && thenJuror !== nowJuror) changes.push({ what: 'juror', from: thenJuror, to: nowJuror });
  for (const branch of new Set([...thenSlices.keys(), ...nowSlices.keys()])) {
    const from = thenSlices.get(branch) ?? 'none';
    const to = nowSlices.get(branch) ?? 'none';
    if (from !== to) changes.push({ what: 'slice', branch, from, to });
  }
  return changes.length === 0 ? { drift: 'clean' } : { drift: 'drift', changes };
};
