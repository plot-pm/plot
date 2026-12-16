import { isMineStrict, mineOwnership, ownedTicket, ownership, readerIsKnown, type MineMode, type OwnedRow, type Ownership, type Reader } from '@plot-pm/domain';
import { type AgentEntry, type AgentRow, type Card, type DraftPlan, type IssueRow, type TicketSourceShape } from '../../../contract/schema.ts';
import { ownedFromCard, ownsLeniently } from '../mine-preference.ts';

export {
  boardForReader,
  MINE_ONLY_BY_DEFAULT,
  ownedFromCard,
  readerFrom,
  readMineOnly,
  readMineStrict,
  writeMineOnly,
  writeMineStrict,
} from '../mine-preference.ts';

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
