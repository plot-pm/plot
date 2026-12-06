import { isMineStrict, mineOwnership, ownedTicket, ownership, readerIsKnown, type MineMode, type OwnedRow, type Ownership, type Reader } from '@plot-pm/domain';
import { type AgentEntry, type AgentRow, type Board, type Card, type DraftPlan, type IssueRow, type TicketSourceShape } from '../../../contract/schema.js';
import { boardScoped } from '../board-path.js';

/**
 * The lenient «Mine» match: true for `mine` and for `unknown`, false only
 * where {@link ownership} answers `theirs`. The domain dropped its own
 * `isMine` export once every production caller but this file's switched to
 * {@link isMineStrict} alone — this file still needs the lenient arm at every
 * `mode === 'mine' ? isMineStrict : …` site, so the comparison is inlined here
 * rather than re-exported from the domain under a new name.
 */
const ownsLeniently = (row: OwnedRow, reader: Reader): boolean => ownership(row, reader) !== 'theirs';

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
 * A branch row as the ownership rule reads it.
 *
 * A row with a PR is a `pr` row and matches on the author's handle, whatever
 * its plan fields say — the PR author is a host handle compared exactly, the
 * plan fields are free text resolved through `People`. This is the one arm the
 * strict mode reads; the lenient mode reads both arms through
 * {@link rowMineOwnership}. A row without a PR but with a plan naming an
 * assignee, author or approver is a `plan` row, resolved the same way the
 * Discovery card's `assignee`/`author`/`approver` fields are. A row with
 * neither — including a `build` row: a build of `main` belongs to nobody in
 * particular, and a build of a branch is owned by whoever owns the branch,
 * which no fact on the row says — names no owner at all. **The branch name is
 * deliberately not consulted** — `feature/jw-something` looks like a claim of
 * ownership and is not one, and guessing from it would invent an owner the
 * row never carried; a row without a PR and without a plan owner still names
 * none.
 *
 * Every field here is `''` where the plan (or the host, for `pr.author`) did
 * not answer, and `undefined` on a payload the client cast from an older
 * server. Both reach the rule as unknown, which the lenient mode shows —
 * so the values are passed through here rather than normalised, the way
 * {@link ownedFromCard} already does.
 */
export const ownedFromRow = (row: Pick<AgentRow, 'pr' | 'assignee' | 'author' | 'approver'>): OwnedRow => {
  if (row.pr) return { kind: 'pr', author: row.pr.author };
  return row.assignee || row.author || row.approver
    ? { kind: 'plan', assignee: row.assignee, author: row.author, approver: row.approver }
    : { kind: 'other' };
};

/**
 * A registry agent as the ownership rule reads it.
 *
 * `identity` says whether a manifest declared the agent or the registry
 * inferred it from a desk, and `state` says whether that desk is on this
 * machine. The rule wants both; neither is re-derived here.
 */
export const ownedFromAgent = (agent: Pick<AgentEntry, 'identity' | 'state'>): OwnedRow =>
  ({ kind: 'agent', identity: agent.identity, state: agent.state });

/**
 * A plan card as the ownership rule reads it — its assignee, author and
 * approver.
 *
 * Each is `''` or absent where the plan names nobody. The rule resolves all
 * three through the reader's directory; nothing is resolved here.
 */
export const ownedFromCard = (card: Pick<Card, 'assignee' | 'author' | 'approver'>): OwnedRow =>
  ({ kind: 'plan', assignee: card.assignee, author: card.author, approver: card.approver });

/** The fields of a plan that name its owners: a card, a Draft plan, or the plan fields of a branch row. */
export type PlanOwners = Pick<Card, 'assignee' | 'author' | 'approver'>;

/**
 * Whose a branch row is under the lenient «Mine» mode: its PR author's arm and
 * its plan's arm, combined by `mineOwnership`.
 *
 * A row with no PR contributes no PR arm. A plan that names nobody answers
 * `unknown`, so a row of unknown owner on such a plan stays `unknown`.
 *
 * @param row - the row's PR and the assignee, author and approver of its plan.
 * @param reader - who is reading.
 * @returns `mine` where either arm is the reader's, `theirs` where neither is
 *   and one is another person's, `unknown` otherwise.
 */
export const rowMineOwnership = (
  row: Pick<AgentRow, 'pr' | 'assignee' | 'author' | 'approver'>,
  reader: Reader,
): Ownership => mineOwnership([
  ...(row.pr ? [ownership({ kind: 'pr', author: row.pr.author }, reader)] : []),
  ownership(ownedFromCard(row), reader),
]);

/**
 * Whose a ticket is under the lenient «Mine» mode: its assignees' arm and the
 * arm of each plan whose `Issue:` names it, combined by `mineOwnership`.
 *
 * @param ticket - the ticket's assignees.
 * @param source - how this read's tickets name their assignees, or `null`.
 * @param plans - the owners of the plans that name the ticket; empty where none does.
 * @param reader - who is reading.
 * @returns `mine` where any arm is the reader's, `theirs` where none is and
 *   one is another person's, `unknown` otherwise.
 */
export const ticketMineOwnership = (
  ticket: Pick<IssueRow, 'assignees'>,
  source: TicketSourceShape | null,
  plans: readonly PlanOwners[],
  reader: Reader,
): Ownership => mineOwnership([
  ownership(ownedFromTicket(ticket, source), reader),
  ...plans.map((plan) => ownership(ownedFromCard(plan), reader)),
]);

/** A ticket key with no leading `#`, the spelling the fleet payload's `plans` carry. */
const issueKeyOf = (key: string): string => key.replace(/^#/, '');

/**
 * The owners of the plans that name each ticket, keyed by ticket key.
 *
 * @param plans - the fleet payload's `plans`: each plan's file and the tickets its `Issue:` names.
 * @param cardOf - the plan card of a plan file, or `null`/`undefined` where none is read.
 * @returns per ticket key without a leading `#`, the owners of each plan whose
 *   card was read. A plan with no card adds nothing.
 */
export const ticketPlanOwners = (
  plans: Readonly<Record<string, { file: string; issues?: readonly string[] }>>,
  cardOf: (planFile: string) => PlanOwners | null | undefined,
): ReadonlyMap<string, readonly PlanOwners[]> => {
  const owners = new Map<string, PlanOwners[]>();
  for (const plan of Object.values(plans)) {
    const card = cardOf(plan.file);
    if (!card) continue;
    for (const issue of plan.issues ?? []) {
      const key = issueKeyOf(issue);
      if (key !== '') (owners.get(key) ?? owners.set(key, []).get(key)!).push(card);
    }
  }
  return owners;
};

/**
 * The owners of the plans that name one ticket.
 *
 * @param planOwners - the map {@link ticketPlanOwners} builds, or `undefined` where none was given.
 * @param number - the ticket's key.
 * @returns the owners, or `[]` where no plan names the ticket.
 */
export const plansOfTicket = (
  planOwners: ReadonlyMap<string, readonly PlanOwners[]> | undefined,
  number: string,
): readonly PlanOwners[] => planOwners?.get(issueKeyOf(number)) ?? [];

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

// RE-EXPORTED, not redefined. `AgentList` renders the "no identity configured"
// hint from this, and importing it alongside `readerFrom` keeps the reader's
// construction and its known-ness in one place rather than reaching back into
// `@plot-pm/domain` a second time for a single function.
export { readerIsKnown };

/**
 * The rows that stay in view, given the reader and the effective «Mine» mode.
 *
 * **`all` RETURNS THE ARRAY UNTOUCHED**, not a copy filtered by a predicate
 * that happens to admit everything: the identity of the array is what lets the
 * caller's `rowsBySection` memoise, and an unfiltered view must cost nothing.
 *
 * `mine-and-unknown` hides a row only where {@link rowMineOwnership} answers
 * `theirs`: neither the PR nor the plan is the reader's, and one is another
 * person's. A row whose owner cannot be determined stays. `mine` keeps only a
 * row {@link isMineStrict} answers true for over {@link ownedFromRow}.
 */
export const rowsForReader = <T extends Pick<AgentRow, 'pr' | 'assignee' | 'author' | 'approver'>>(
  rows: T[],
  reader: Reader,
  mode: MineMode,
): T[] => {
  if (mode === 'all') return rows;
  if (mode === 'mine') return rows.filter((r) => isMineStrict(ownedFromRow(r), reader));
  return rows.filter((r) => rowMineOwnership(r, reader) !== 'theirs');
};

/**
 * The Draft plan rows that stay in view, given the reader and the effective
 * «Mine» mode.
 *
 * `all` returns the array untouched, for the reason {@link rowsForReader}
 * gives. A Draft plan carries the same `assignee`/`author`/`approver` shape a
 * Discovery card does, so it goes through {@link ownedFromCard} rather than a
 * fourth variant of the mapping. `mine-and-unknown` hides a plan only where
 * {@link ownsLeniently} answers false, so a plan naming nobody stays visible;
 * `mine` keeps only a plan {@link isMineStrict} answers true for.
 */
export const draftsForReader = (drafts: DraftPlan[], reader: Reader, mode: MineMode): DraftPlan[] => {
  if (mode === 'all') return drafts;
  const owns = mode === 'mine' ? isMineStrict : ownsLeniently;
  return drafts.filter((d) => owns(ownedFromCard(d), reader));
};

/**
 * The registry agents that stay in view, given the reader and the effective
 * «Mine» mode.
 *
 * `all` returns the array untouched, for the reason {@link rowsForReader}
 * gives. `mine-and-unknown` hides an agent only where neither the agent arm
 * ({@link ownedFromAgent}) nor the plan of the row its `branch` joins is the
 * reader's and one is another person's, combined by `mineOwnership`. An agent
 * whose branch joins no row reads its agent arm alone. `mine` keeps only an
 * agent {@link isMineStrict} answers true for over its agent arm.
 *
 * @param rowByBranch - the branch rows by branch name, the join the caller
 *   already holds; absent where the caller has none.
 */
export const agentsForReader = <T extends Pick<AgentEntry, 'identity' | 'state'> & Partial<Pick<AgentEntry, 'branch'>>>(
  agents: T[],
  reader: Reader,
  mode: MineMode,
  rowByBranch?: ReadonlyMap<string, PlanOwners>,
): T[] => {
  if (mode === 'all') return agents;
  if (mode === 'mine') return agents.filter((a) => isMineStrict(ownedFromAgent(a), reader));
  return agents.filter((a) => {
    const row = a.branch ? rowByBranch?.get(a.branch) : undefined;
    const arms = [ownership(ownedFromAgent(a), reader), ...(row ? [ownership(ownedFromCard(row), reader)] : [])];
    return mineOwnership(arms) !== 'theirs';
  });
};

/**
 * A ticket row as the ownership rule reads it, through the domain's
 * `ownedTicket` — the mapping Discovery's `lanesForReader` uses too.
 *
 * `source` is `null` where the board could not resolve how this read's
 * tickets name their assignees — the rule then sees
 * `{ source: null }` on the `ticket` arm, which `ticketOwnership` answers
 * `unknown` for, same as an unassigned row. Either way the row stays visible
 * with the filter on.
 */
export const ownedFromTicket = (row: Pick<IssueRow, 'assignees'>, source: TicketSourceShape | null): OwnedRow =>
  ownedTicket(row.assignees, source);

/**
 * The tickets that stay in view, given the reader, how this read's tickets
 * name their assignees, and the effective «Mine» mode.
 *
 * `all` returns the array untouched, for the reason {@link rowsForReader}
 * gives. `mine-and-unknown` hides a ticket only where
 * {@link ticketMineOwnership} answers `theirs`: neither its assignees nor a
 * plan whose `Issue:` names it is the reader's, and one is another person's.
 * An unassigned ticket, or one whose owner cannot be determined because
 * `source` is `null`, stays visible in that mode.
 *
 * `mine` keeps a ticket only where {@link isMineStrict} accepts its assignees
 * through {@link ownedFromTicket}; a plan that names the ticket does not count.
 * The Tickets section's scope groups read the same rule in this mode. *Waiting
 * on you*'s own inbox logic (hide and count an unassigned ticket) lives
 * separately in the domain's `waitingTickets`, applied upstream by the server;
 * this filter narrows what `waitingTickets` already chose to show, the same way
 * `rowsForReader` narrows the sprint-filtered rows.
 */
export const ticketsForReader = <T extends Pick<IssueRow, 'assignees'> & Partial<Pick<IssueRow, 'number'>>>(
  tickets: T[],
  reader: Reader,
  source: TicketSourceShape | null,
  mode: MineMode,
  planOwners?: ReadonlyMap<string, readonly PlanOwners[]>,
): T[] => {
  if (mode === 'all') return tickets;
  if (mode === 'mine') return tickets.filter((t) => isMineStrict(ownedFromTicket(t, source), reader));
  return tickets.filter((t) => ticketMineOwnership(t, source, plansOfTicket(planOwners, t.number ?? ''), reader) !== 'theirs');
};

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
