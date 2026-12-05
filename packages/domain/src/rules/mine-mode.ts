import { comparableLogin, ownership, type OwnedRow, type Reader } from './ownership.js';

/**
 * How «Mine» filters the board.
 *
 * - `all` — every row shows. «Mine» is off, or the reader has no login the
 *   board can compare against a row's owner.
 * - `mine-and-unknown` — a row hides only where its owner is somebody else's.
 *   Today's view.
 * - `mine` — only a row the reader owns stays.
 */
export type MineMode = 'all' | 'mine-and-unknown' | 'mine';

/**
 * The board surface a «Mine» mode is computed for.
 *
 * Discovery holds only tickets and stories; Planning holds plans; Delivery holds
 * branches, pull requests and agents. The surface decides only what an absent
 * strict key means — see {@link mineMode}.
 */
export type MineSurface = 'discovery' | 'planning' | 'delivery';

/**
 * The two stored strings the effective «Mine» mode reads.
 *
 * Each is read exactly as the `localStorage` key holds it: `undefined` where
 * the key is absent. An absent strict key is not the same input as `'0'`: `'0'`
 * is a reader's choice, and absence is the surface's default.
 */
export interface MineModeStorage {
  /** The existing key, `plot-board:agents:mine-only`. `'1'` is on; anything else, including absence, is off. */
  readonly mineOnly: string | undefined;
  /**
   * The strict-mode key, `plot-board:agents:mine-strict`. `'1'` is on and any
   * other stored value is off, on every surface. `undefined` (the key is absent)
   * is on for `discovery` and off for `planning` and `delivery`.
   */
  readonly strict: string | undefined;
}

/**
 * The effective «Mine» mode, from the reader and the two stored strings.
 *
 * Gated on {@link comparableLogin}, not `readerIsKnown`: a reader with only a
 * git email has no login any ownership arm can match, so the mode is `all`
 * whatever either key holds — a disabled chip must never sit beside a filter
 * that empties the board.
 *
 * With «Mine» on, a stored strict key decides on every surface: `'1'` is
 * `mine`, any other stored value is `mine-and-unknown`. An absent strict key is
 * `mine` on `discovery` and `mine-and-unknown` on `planning` and `delivery`.
 *
 * @param reader - who is reading.
 * @param storage - the two stored strings, read verbatim.
 * @param surface - the board surface the mode is for.
 * @returns `all`, `mine-and-unknown`, or `mine`.
 */
export const mineMode = (reader: Reader, storage: MineModeStorage, surface: MineSurface): MineMode => {
  if (comparableLogin(reader) === '' || storage.mineOnly !== '1') return 'all';
  if (storage.strict === undefined) return surface === 'discovery' ? 'mine' : 'mine-and-unknown';
  return storage.strict === '1' ? 'mine' : 'mine-and-unknown';
};

/**
 * A row as the «Mine» counts read it: its ownership reading and, where it has
 * one, the branch it sits on.
 *
 * Entries that name the same non-empty branch count as one, so a branch row
 * and the registry agent on that branch never count twice. An entry with no
 * branch counts on its own.
 */
export type BranchOwnedRow = OwnedRow & { readonly branch?: string | null };

/** How many rows «Mine» hides, by the reason it hides them. */
export interface MineCounts {
  /** Rows somebody else owns. Every mode except `all` hides them. */
  readonly theirs: number;
  /** Rows with no known owner. Only the `mine` mode hides them. */
  readonly unknown: number;
}

/**
 * Counts rows by ownership, one per branch.
 *
 * A branch counts as `theirs` where any of its entries answers `theirs`, and
 * as `unknown` where none does and any answers `unknown`.
 *
 * @param rows - the rows before the «Mine» filter, each with its branch where it has one.
 * @param reader - who is reading.
 * @returns the `theirs` and `unknown` counts.
 */
export const mineCounts = (rows: readonly BranchOwnedRow[], reader: Reader): MineCounts => {
  const byKey = new Map<string, Set<string>>();
  rows.forEach((row, index) => {
    const key = row.branch ? `branch:${row.branch}` : `entry:${index}`;
    const answers = byKey.get(key) ?? new Set<string>();
    answers.add(ownership(row, reader));
    byKey.set(key, answers);
  });
  const answers = [...byKey.values()];
  return {
    theirs: answers.filter((a) => a.has('theirs')).length,
    unknown: answers.filter((a) => !a.has('theirs') && a.has('unknown')).length,
  };
};

/**
 * How many rows a mode hides.
 *
 * @param counts - the rows by ownership, from {@link mineCounts}.
 * @param mode - the effective «Mine» mode.
 * @returns `theirs` plus `unknown` in `mine`, otherwise `theirs`.
 */
export const mineHiddenCount = (counts: MineCounts, mode: MineMode): number =>
  mode === 'mine' ? counts.theirs + counts.unknown : counts.theirs;

/**
 * Why the `Mine` chip is disabled, naming `hostUser` as the fix.
 *
 * @param reader - a reader with no comparable host login.
 * @returns the reason for an email-shaped `hostUser`, for a `gitEmail`-only
 *   reader, or for a reader with neither.
 */
export const mineDisabledReason = (reader: Reader): string => {
  if (reader.hostUser?.trim()) {
    return 'hostUser is an email, not a host login — set hostUser to the host login.';
  }
  if (reader.gitEmail?.trim()) {
    return 'No host login configured — gitEmail cannot be matched to a PR or ticket author; set hostUser.';
  }
  return 'No identity configured — set hostUser.';
};

/** The control beside «Mine» that hides or shows the rows with no known owner. */
export interface MineStrictControl {
  /** What the control reads: `hide N unknown` unless the mode is `mine`, `show N unknown` in `mine`. */
  readonly label: string;
  /** Whether the stricter mode is on, i.e. the mode is `mine`. */
  readonly pressed: boolean;
  /** How many rows have no known owner. */
  readonly unknownCount: number;
  /** Why the control cannot act, naming the fix; `null` where it can. */
  readonly disabled: string | null;
}

/** What {@link mineStrictControl} reads. */
export interface MineStrictControlReadings {
  /** Who is reading. */
  readonly reader: Reader;
  /** Whether the reader turned «Mine» on. */
  readonly mineOnly: boolean;
  /** The effective «Mine» mode. */
  readonly mode: MineMode;
  /** How many rows have no known owner. */
  readonly unknownCount: number;
}

/** The reason {@link mineStrictControl} gives while «Mine» is off. */
export const MINE_STRICT_MINE_OFF = 'Mine is off — turn Mine on to hide or show the rows with no known owner.';

/** The reason {@link mineStrictControl} gives where no row has an unknown owner. */
export const MINE_STRICT_NO_UNKNOWN = 'No row has an unknown owner.';

/**
 * The hide/show-unknown control, in every mode.
 *
 * The control is disabled, with the first reason that holds: the reader has
 * no comparable login ({@link mineDisabledReason}), «Mine» is off
 * ({@link MINE_STRICT_MINE_OFF}), or no row has an unknown owner
 * ({@link MINE_STRICT_NO_UNKNOWN}). The label and `pressed` follow `mode`
 * whether or not the control is disabled.
 *
 * @param readings - the reader, the «Mine» on/off state, the effective mode and the unknown count.
 * @returns the control's label, state and disabled reason.
 */
export const mineStrictControl = (readings: MineStrictControlReadings): MineStrictControl => {
  const { reader, mineOnly, mode, unknownCount } = readings;
  const pressed = mode === 'mine';
  const disabled =
    comparableLogin(reader) === ''
      ? mineDisabledReason(reader)
      : !mineOnly || mode === 'all'
        ? MINE_STRICT_MINE_OFF
        : unknownCount <= 0
          ? MINE_STRICT_NO_UNKNOWN
          : null;
  return { label: `${pressed ? 'show' : 'hide'} ${unknownCount} unknown`, pressed, unknownCount, disabled };
};
