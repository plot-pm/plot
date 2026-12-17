import { isMineStrict, ownership, type MineMode, type OwnedRow, type Reader } from '@plot-pm/domain';
import { type Board, type Card } from '../../contract/schema.ts';
import { boardScoped } from './board-path.ts';

/**
 * The lenient «Mine» match: true for `mine` and for `unknown`, false only
 * where {@link ownership} answers `theirs`. The domain dropped its own
 * `isMine` export once every production caller but this file's switched to
 * {@link isMineStrict} alone — this file still needs the lenient arm at every
 * `mode === 'mine' ? isMineStrict : …` site, so the comparison is inlined here
 * rather than re-exported from the domain under a new name.
 */
export const ownsLeniently = (row: OwnedRow, reader: Reader): boolean => ownership(row, reader) !== 'theirs';

/**
 * Where the "only my work" preference lives.
 *
 * `localStorage`, in the same namespace as the collapse set, and for the reason
 * `collapse.ts` states at length: **a URL is shareable, and this is not worth
 * sharing.** A link carrying `?mine=1` would hide rows belonging to whoever
 * opened it — the reader's own work vanishing as a side effect of "have a look
 * at this", which is worse than a link that remembers nothing.
 *
 * Persistence itself is not optional. This board is left running and reloaded
 * several times an hour, and a filter that forgets teaches the reader not to
 * use it.
 */
const MINE_KEY = 'plot-board:agents:mine-only';

/**
 * Where the stricter "hide unknown too" preference lives.
 *
 * The sibling of {@link MINE_KEY}: same `localStorage` namespace, same
 * silent-failure discipline, same `'1'`-is-on convention. An absent key is not
 * off: `mineMode` reads it as the surface's default, which is strict on
 * Discovery and lenient on Planning and Delivery. Only a click writes the key.
 */
const MINE_STRICT_KEY = 'plot-board:agents:mine-strict';

/**
 * Whether the filter starts on.
 *
 * **OFF, and the asymmetry with `COLLAPSED_BY_DEFAULT` is the design rather
 * than an inconsistency beside it.** Collapse defaults to *collapsed* because a
 * first visit should not ship the crowded view, and folding hides a count the
 * header still prints. This hides ROWS, and a board that withholds somebody
 * else's work from a reader who never asked is a board that lies by omission —
 * the reader cannot tell a quiet estate from a filtered one.
 *
 * So a first visit shows everything, and hiding is only ever something the
 * reader did.
 *
 * Exported for test: a mechanism copied wholesale from `collapse.ts` would
 * arrive with that module's default, and every assertion about the control
 * working would still pass.
 */
export const MINE_ONLY_BY_DEFAULT = false;

/**
 * Read the stored preference, falling back to {@link MINE_ONLY_BY_DEFAULT}.
 *
 * Every failure path yields the default rather than throwing, the discipline
 * `readCollapsed` establishes: `localStorage` throws outright on access in a
 * blocked-cookie context, and a board that renders nothing because it could not
 * remember a checkbox is the worse answer. Here the stakes are higher than they
 * are for a fold — the default is *show everything*, so a storage failure costs
 * the reader nothing at all.
 *
 * Only the string `'1'` reads as on. A stored value from a renamed key, a
 * half-written value, or anything else is stale state, and treating it as on
 * would hide rows nobody asked to hide.
 *
 * Exported for test.
 */
export const readMineOnly = (storage?: Pick<Storage, 'getItem'>): boolean => {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(boardScoped(MINE_KEY)) ?? null;
    if (raw === null) return MINE_ONLY_BY_DEFAULT;
    return raw === '1';
  } catch {
    return MINE_ONLY_BY_DEFAULT;
  }
};

/** Persist the preference. Silent on failure — see {@link readMineOnly}. */
export const writeMineOnly = (on: boolean, storage?: Pick<Storage, 'setItem'>): void => {
  try {
    (storage ?? globalThis.localStorage)?.setItem(boardScoped(MINE_KEY), on ? '1' : '0');
  } catch {
    // A reader who cannot persist still gets a working checkbox this session.
  }
};

/**
 * Read the stored strict-mode string verbatim, the shape `MineModeStorage.strict`
 * declares.
 *
 * Returns `undefined` where the key is absent or storage throws, and the stored
 * string otherwise. It never collapses the string to a boolean: `mineMode`
 * reads an absent key as the surface's default and a stored `'0'` as the
 * reader's choice, and a boolean cannot carry that difference.
 *
 * Exported for test.
 */
export const readMineStrict = (storage?: Pick<Storage, 'getItem'>): string | undefined => {
  try {
    return (storage ?? globalThis.localStorage)?.getItem(boardScoped(MINE_STRICT_KEY)) ?? undefined;
  } catch {
    return undefined;
  }
};

/** Persist the strict-mode preference. Silent on failure — see {@link readMineStrict}. */
export const writeMineStrict = (on: boolean, storage?: Pick<Storage, 'setItem'>): void => {
  try {
    (storage ?? globalThis.localStorage)?.setItem(boardScoped(MINE_STRICT_KEY), on ? '1' : '0');
  } catch {
    // A reader who cannot persist still gets a working checkbox this session.
  }
};

/**
 * A plan card as the ownership rule reads it — its assignee, author and
 * approver.
 *
 * Each is `''` or absent where the plan names nobody. The rule resolves all
 * three through the reader's directory; nothing is resolved here.
 */
export const ownedFromCard = (card: Pick<Card, 'assignee' | 'author' | 'approver'>): OwnedRow =>
  ({ kind: 'plan', assignee: card.assignee, author: card.author, approver: card.approver });

/**
 * Who is reading, as the ownership rule wants it — the identity fields
 * `ServerInfo` carries, and the `People` directory beside them.
 *
 * All are optional on {@link Reader} because the client CASTS the board
 * payload rather than parsing it, so a server from before those fields
 * delivers `undefined` where the schema promises a value. The rule treats
 * absent and empty alike; this passes them through rather than normalising, so
 * it cannot disagree with the rule about what empty means.
 */
export const readerFrom = (
  server?: { hostUser?: string; gitEmail?: string; people?: Record<string, string> },
): Reader => ({ hostUser: server?.hostUser, gitEmail: server?.gitEmail, directory: server?.people });

/**
 * The board with only the plan cards that stay in view, how many cards the
 * effective mode hides, and how many cards have no known owner.
 *
 * `all` returns the board untouched and `hiddenCount` `0`. `unknownCount`
 * counts every card answering `unknown`, before the filter, so it is the
 * same in every mode, `all` included. Otherwise each column
 * keeps the cards {@link ownsLeniently} (`mine-and-unknown`) or
 * {@link isMineStrict} (`mine`) keeps for {@link ownedFromCard}; a card whose
 * assignee is empty or undeclared stays only under the lenient rule. Nothing
 * but the columns' cards changes.
 */
export const boardForReader = (
  board: Board,
  reader: Reader,
  mode: MineMode,
): { board: Board; hiddenCount: number; unknownCount: number } => {
  const unknownCount = board.columns.reduce(
    (sum, column) => sum + column.cards.filter((card) => ownership(ownedFromCard(card), reader) === 'unknown').length,
    0,
  );
  if (mode === 'all') return { board, hiddenCount: 0, unknownCount };
  const owns = mode === 'mine' ? isMineStrict : ownsLeniently;
  let hiddenCount = 0;
  const columns = board.columns.map((column) => {
    const cards = column.cards.filter((card) => owns(ownedFromCard(card), reader));
    hiddenCount += column.cards.length - cards.length;
    return { ...column, cards };
  });
  return { board: { ...board, columns }, hiddenCount, unknownCount };
};
