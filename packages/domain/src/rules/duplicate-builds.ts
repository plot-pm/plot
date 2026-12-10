/**
 * The `builds:` names that two or more slices of one plan share.
 *
 * A slice's `<!-- builds: <design element>, <words to search for> -->`
 * annotation names the element the slice builds. The name is the text before
 * the first comma, trimmed; a value with no comma is its whole name. Names are
 * compared case-sensitively.
 *
 * @concept duplicate-builds
 */

/** One slice of a plan, as `plot-plan-meta.sh` reports it. */
export interface SliceBuilds {
  /** The slice's branch. */
  readonly branch: string;
  /** The slice's `builds:` value as written; absent where the slice carries none. */
  readonly builds?: string;
}

/** One name that two or more slices share. */
export interface SharedBuilds {
  /** The shared name. */
  readonly name: string;
  /** Every slice branch that names it, in input order. */
  readonly branches: readonly string[];
}

/**
 * Reads the name of a `builds:` value.
 *
 * @param value - the value as written.
 * @returns the text before the first comma, trimmed; `''` where that text is empty.
 */
export const buildsName = (value: string): string => value.split(',', 1)[0]!.trim();

/**
 * Finds the `builds:` names that two or more slices share.
 *
 * @param slices - the slices of one plan, in file order.
 * @returns one entry per shared name, in the order of the name's first slice,
 *   with every branch that names it; `[]` where no name is shared. A slice with
 *   no value, or with an empty name, takes no part. Never throws.
 */
export const duplicateBuilds = (slices: readonly SliceBuilds[]): SharedBuilds[] => {
  const byName = new Map<string, string[]>();
  for (const slice of slices) {
    const name = slice.builds === undefined ? '' : buildsName(slice.builds);
    if (name === '') continue;
    byName.set(name, [...(byName.get(name) ?? []), slice.branch]);
  }
  return [...byName].filter(([, branches]) => branches.length > 1).map(([name, branches]) => ({ name, branches }));
};
