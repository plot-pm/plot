/**
 * The `Shape gates` config word, read into the level of shape gates a
 * repository turns on.
 *
 * @concept plan-shape
 */

/** The shape gates a repository turns on, or the word that names none of the levels. */
export type ShapeGates =
  | { readonly gates: 'off' | 'on' | 'disagree' | 'all' }
  | { readonly gates: 'unrecognised'; readonly word: string };

const LEVELS: Readonly<Record<string, 'off' | 'on' | 'disagree' | 'all'>> = {
  '': 'off',
  off: 'off',
  false: 'off',
  on: 'on',
  true: 'on',
  disagree: 'disagree',
  all: 'all',
};

/**
 * Reads the `Shape gates` config value.
 *
 * The value is trimmed and compared case-insensitively. `on` and `true` read
 * `on`; `disagree` and `all` read themselves; an absent key, an empty value,
 * `off`, `false` and an unread config read `off`.
 *
 * @param value - the config value; `undefined` for an absent key, `null` for a
 *   config that could not be read.
 * @returns the level, or `unrecognised` with the trimmed word as written.
 *   Never throws.
 */
export const shapeGatesOf = (value: string | null | undefined): ShapeGates => {
  if (value === null || value === undefined) return { gates: 'off' };
  const word = value.trim();
  const level = Object.hasOwn(LEVELS, word.toLowerCase()) ? LEVELS[word.toLowerCase()] : undefined;
  return level === undefined ? { gates: 'unrecognised', word } : { gates: level };
};
