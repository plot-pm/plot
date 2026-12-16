/** The board's built-in tabs, in display order: discovery → planning. */
export type BuiltInBoardTab = 'discovery' | 'planning';

/** A board tab: a built-in tab, or the id of an installed board extension. */
export type BoardTab = BuiltInBoardTab | (string & {});

/** The answer to a `?tab=` value: the tab to open and, where the URL needs a rewrite, the value to write. */
export interface BoardTabAnswer {
  tab: BoardTab;
  /** The `?tab=` value that replaces the current one; `null` when the URL needs no rewrite. */
  redirect: BoardTab | null;
}

/** The built-in tabs, in display order. */
export const BUILT_IN_BOARD_TABS: readonly BuiltInBoardTab[] = ['discovery', 'planning'];

const LEGACY: Readonly<Record<string, BoardTab>> = {
  stories: 'discovery',
  plans: 'planning',
  board: 'planning',
  agents: 'delivery',
};

/** Values that name the Delivery tab, which an extension now provides. */
const DELIVERY_NAMES: ReadonlySet<string> = new Set(['delivery', 'agents']);

/**
 * Resolves the `?tab=` URL parameter to a tab.
 *
 * @param param - the raw parameter value, or `null` when absent.
 * @param extensionIds - the ids of the installed board extensions.
 * @returns the built-in tab or the installed extension id the value names, and
 *   the replacement value for a legacy name (`stories`, `plans`, `board`,
 *   `agents`). `delivery` and `agents` answer `planning` with the redirect
 *   `planning` where no installed extension has the id `delivery`. Any other
 *   absent, unknown or uninstalled value answers `planning` with no redirect.
 */
export const boardTabOf = (param: string | null, extensionIds: readonly string[]): BoardTabAnswer => {
  if (param === null) return { tab: 'planning', redirect: null };
  if ((BUILT_IN_BOARD_TABS as readonly string[]).includes(param) || extensionIds.includes(param)) {
    return { tab: param, redirect: null };
  }
  if (Object.prototype.hasOwnProperty.call(LEGACY, param)) {
    const tab = LEGACY[param]!;
    if (tab === 'planning' || tab === 'discovery' || extensionIds.includes(tab)) return { tab, redirect: tab };
  }
  if (DELIVERY_NAMES.has(param)) return { tab: 'planning', redirect: 'planning' };
  return { tab: 'planning', redirect: null };
};

/**
 * Whether the answer for a `?tab=` value depends on the installed board extensions.
 *
 * @param param - the raw parameter value, or `null` when absent.
 * @returns `false` for an absent value, a built-in tab, and a legacy name of a
 *   built-in tab; `true` for every other value, whose answer {@link boardTabOf}
 *   gives only once the extension ids are known.
 */
export const boardTabWaits = (param: string | null): boolean => {
  if (param === null || (BUILT_IN_BOARD_TABS as readonly string[]).includes(param)) return false;
  if (!Object.prototype.hasOwnProperty.call(LEGACY, param)) return true;
  const tab = LEGACY[param]!;
  return tab !== 'planning' && tab !== 'discovery';
};

/**
 * Whether the board shows a waiting line in place of tab `tab`.
 *
 * @param tab - the tab the board holds, as `?tab=` names it.
 * @param extensionIds - the ids of the installed board extensions, or `null`
 *   while `/api/extensions` has not answered. An unread list is unknown, not
 *   empty.
 * @returns `true` where the answer for `tab` depends on the extensions
 *   ({@link boardTabWaits}) and the list is unread or does not hold `tab`;
 *   `false` where the board can draw `tab`.
 */
export const boardTabPending = (tab: string, extensionIds: readonly string[] | null): boolean =>
  boardTabWaits(tab) && (extensionIds === null || !extensionIds.includes(tab));
