import { declaresSpelling, resolvePerson, samePerson, trackerAccountsOf, type PersonDirectory } from '../entities/person.ts';
import type { HostIssueLister, IssueLister, IssueSource } from './issue-source.ts';

/**
 * Whose a row is, as far as the board can tell.
 *
 * - `mine` — the reader owns it.
 * - `theirs` — somebody else owns it.
 * - `unknown` — the owner cannot be determined from what the row carries.
 */
export type Ownership = 'mine' | 'theirs' | 'unknown';

/**
 * Who is reading — the identity fields the board's `ServerInfo` carries.
 *
 * Each is `''` or absent where it could not be read. An older server sends
 * neither, and the client casts rather than parses, so both are optional.
 */
export interface Reader {
  /** The git host login this machine is signed in as. */
  hostUser?: string;
  /** Git's `user.email`. Never compared against a PR author. */
  gitEmail?: string;
  /**
   * The declared spellings of each person, from the `People` config key.
   * Absent or empty where none is declared.
   */
  directory?: PersonDirectory;
}

/**
 * How a ticket's assignees are written, and so how {@link ticketOwnership}
 * matches them to the reader. An adapter supplies every value; the rule
 * compares only `match` and `prefix`.
 *
 * - `host-login` — an assignee is a git-host login, matched as a PR author is.
 * - `tracker-account` — an assignee is a tracker account, matched only through
 *   a declared `People` spelling `<prefix><account>`. Where the reader declares
 *   such a spelling, an assignee of the same shape (email or `accountId`) that
 *   does not match it is somebody else's.
 *
 * `service` is the adapter's word for the service, carried as data so two
 * sources that match alike stay distinguishable to a caller.
 */
export type TicketSource =
  | { readonly service: string; readonly match: 'host-login' }
  | { readonly service: string; readonly match: 'tracker-account'; readonly prefix: string };

/** Where {@link ticketSourceOf} reads how each issue source names its assignees. */
export interface TicketSourceReading {
  /** The declared trackers' listers, as the adapters declare them. */
  readonly listers: readonly IssueLister[];
  /** The git hosts whose own issue list names assignees, as the adapters declare them. */
  readonly hosts: readonly HostIssueLister[];
}

/**
 * What a row carries that says whose it is.
 *
 * - `pr` — a row with a PR; `author` is the host's handle, `''` or absent
 *   where the host did not answer.
 * - `agent` — a registry agent row; `identity` is `manifest` or `synthesized`,
 *   `state` is the agent's state word. Either is absent on an older server.
 * - `plan` — a plan card; `assignee` is the plan's `Assignee:` line, `author`
 *   and `approver` are the people who wrote and approved it. Each is free text,
 *   `''` or absent where the plan names nobody.
 * - `story` — a story card; `author` is the story's author, free text, `''` or
 *   absent where it names nobody.
 * - `ticket` — an issue row; `assignees` is the tracker's assignee list, `[]`
 *   where nobody is assigned; `source` is whose vocabulary the assignees are
 *   written in, `null` where the board could not resolve it.
 * - `other` — a build, or a branch with no PR and no plan that names an
 *   owner. None carries an owner.
 */
export type OwnedRow =
  | { kind: 'pr'; author?: string }
  | { kind: 'agent'; identity?: string; state?: string }
  | { kind: 'plan'; assignee?: string; author?: string; approver?: string }
  | { kind: 'story'; author?: string }
  | { kind: 'ticket'; assignees?: string[]; source?: TicketSource | null }
  | { kind: 'other' };

/** Agent states that say nothing about a desk on this machine. */
const NO_DESK_HERE: readonly string[] = ['elsewhere', 'unknown'];

/**
 * The reader's host login, or `''` where it cannot be compared: absent, empty,
 * or shaped like an email. An email and a login are two spellings of one
 * person, and nothing here bridges them.
 *
 * @param reader - who is reading.
 * @returns the trimmed `hostUser`, or `''` where no ownership rule can match it.
 */
export const comparableLogin = (reader: Reader): string => {
  const login = reader.hostUser?.trim() ?? '';
  return login.includes('@') ? '' : login;
};

/**
 * Whose a PR is, by its author against the reader's host login.
 *
 * Both are host handles, so an author that resolves to another person is
 * somebody else's. Unknown where either side is empty.
 */
const prOwnership = (author: string | undefined, reader: Reader): Ownership => {
  const login = comparableLogin(reader);
  const by = author?.trim() ?? '';
  if (login === '' || by === '') return 'unknown';
  const directory = reader.directory ?? {};
  return samePerson(resolvePerson(login, directory), resolvePerson(by, directory)) ? 'mine' : 'theirs';
};

/**
 * Whose a free-text person field is, against the reader's host login.
 *
 * `mine` where the field resolves to the reader. `theirs` only where the
 * directory declares the field's spelling for another person: the field is free
 * text, so an undeclared spelling that differs from the login may still be the
 * reader, and is unknown. Unknown where either side is empty.
 */
const personFieldOwnership = (field: string | undefined, reader: Reader): Ownership => {
  const login = comparableLogin(reader);
  const by = field?.trim() ?? '';
  if (login === '' || by === '') return 'unknown';
  const directory = reader.directory ?? {};
  if (samePerson(resolvePerson(login, directory), resolvePerson(by, directory))) return 'mine';
  return declaresSpelling(by, directory) ? 'theirs' : 'unknown';
};

/**
 * Whose a row is, from several ownership arms read for it.
 *
 * An arm is one answer of {@link ownership}: the row's own (a PR author, an
 * agent, a ticket's assignees) or the plan's (its assignee, author and
 * approver).
 *
 * @param arms - the answers of the arms read for the row.
 * @returns `mine` where any arm answers `mine`; `theirs` where none answers
 *   `mine` and one answers `theirs`; `unknown` otherwise, including for an
 *   empty list.
 */
export const mineOwnership = (arms: readonly Ownership[]): Ownership => {
  if (arms.includes('mine')) return 'mine';
  return arms.includes('theirs') ? 'theirs' : 'unknown';
};

/**
 * Whose a plan is, by its assignee, author and approver.
 *
 * `mine` where any of the three resolves to the reader. `theirs` only where
 * none does and at least one is a declared spelling of another person, as
 * {@link personFieldOwnership} reads each. Otherwise unknown.
 */
const planOwnership = (
  fields: ReadonlyArray<string | undefined>, reader: Reader,
): Ownership => mineOwnership(fields.map((field) => personFieldOwnership(field, reader)));

/**
 * Whether a `tracker-account` assignee list names the reader, through a
 * declared `<prefix><account>` spelling.
 *
 * @param assignees - the ticket's assignees, as the tracker spells them.
 * @param prefix - the source's spelling prefix, for example `jira:`.
 * @param reader - who is reading.
 * @returns true where a prefixed spelling of any assignee resolves to the reader.
 */
export const accountNamesReader = (assignees: readonly string[], prefix: string, reader: Reader): boolean => {
  const login = comparableLogin(reader);
  if (login === '') return false;
  const directory = reader.directory ?? {};
  const self = resolvePerson(login, directory);
  return assignees.some((assignee) => {
    const spelling = `${prefix}${assignee.trim()}`;
    return declaresSpelling(spelling, directory) && samePerson(resolvePerson(spelling, directory), self);
  });
};

/**
 * The kind of value a tracker writes for a person: `email` where the value
 * holds an `@`, else `account-id`. The Jira adapter writes a person's email,
 * or their `accountId` where their profile hides the email.
 *
 * @param account - one assignee or declared account, trimmed.
 * @returns `email` or `account-id`.
 */
const accountShape = (account: string): 'email' | 'account-id' => (account.includes('@') ? 'email' : 'account-id');

/**
 * Whose a ticket's assignee is, where the source writes tracker accounts:
 * never compared to the reader's host login directly, only through a declared
 * `<prefix><account>` spelling.
 *
 * Every assignee is checked, in this order:
 *
 * 1. `mine` where a prefixed spelling of the reader's handle names any one of them.
 * 2. `unknown` where the reader has no comparable login.
 * 3. `theirs` where the directory declares a `<prefix>` spelling for the
 *    reader and a non-blank assignee has the same shape (email or
 *    `accountId`, see {@link accountShape}) as one of those spellings: the
 *    reader's own spelling of that shape did not match, so the assignee names
 *    another account. An assignee of the other shape can be the reader's own
 *    account and does not count here.
 * 4. `theirs` where a prefixed spelling of another handle names one, else
 *    `unknown` — including where the directory declares none at all, and
 *    where every assignee is blank.
 */
const accountTicketOwnership = (assignees: string[], prefix: string, reader: Reader): Ownership => {
  if (accountNamesReader(assignees, prefix, reader)) return 'mine';
  const login = comparableLogin(reader);
  if (login === '') return 'unknown';
  const directory = reader.directory ?? {};
  const tracker = prefix.replace(/:$/, '');
  const declaredShapes = new Set(trackerAccountsOf(resolvePerson(login, directory).handle, tracker, directory).map(accountShape));
  if (assignees.some((assignee) => assignee.trim() !== '' && declaredShapes.has(accountShape(assignee.trim())))) return 'theirs';
  const sawTheirs = assignees.some((assignee) => declaresSpelling(`${prefix}${assignee.trim()}`, directory));
  return sawTheirs ? 'theirs' : 'unknown';
};

/**
 * Whose a ticket is, by its assignees against the reader's host login.
 *
 * A `host-login` assignee is matched as {@link prOwnership} matches a PR
 * author: an exact match counts even with no declared spelling. A
 * `tracker-account` assignee only resolves through a declared spelling with
 * the source's prefix, as {@link accountTicketOwnership}; where the reader
 * declares such a spelling, any other non-blank assignee of the same shape
 * (email or `accountId`) is `theirs`. A `null` source, or
 * an empty assignee list, is `unknown` — unassigned is not `theirs`.
 *
 * Every assignee is checked; any match is `mine`.
 */
const ticketOwnership = (
  assignees: string[] | undefined, source: TicketSource | null | undefined, reader: Reader,
): Ownership => {
  const list = assignees ?? [];
  if (list.length === 0 || source === null || source === undefined) return 'unknown';
  if (source.match === 'tracker-account') return accountTicketOwnership(list, source.prefix, reader);
  const login = comparableLogin(reader);
  if (login === '') return 'unknown';
  const directory = reader.directory ?? {};
  const self = resolvePerson(login, directory);
  let sawTheirs = false;
  for (const assignee of list) {
    const by = assignee.trim();
    if (by === '') continue;
    if (samePerson(resolvePerson(by, directory), self)) return 'mine';
    sawTheirs = true;
  }
  return sawTheirs ? 'theirs' : 'unknown';
};

/**
 * A ticket, as the ownership rule reads it: every assignee, and how the
 * source writes them.
 *
 * The Discovery lanes and the Delivery tickets both build their `OwnedRow`
 * here, so both answer through {@link ticketOwnership} over the full
 * assignee list.
 *
 * @param assignees - the ticket's assignees, as the tracker spells them; `[]` where nobody is assigned.
 * @param source - how the source writes assignees; `null` where it could not be determined.
 * @returns the `ticket` arm of {@link OwnedRow}.
 */
export const ownedTicket = (assignees: readonly string[], source: TicketSource | null): OwnedRow =>
  ({ kind: 'ticket', assignees: [...assignees], source });

/**
 * Maps a resolved `IssueSource` and git-host backend to how a ticket's
 * assignees are written.
 *
 * A declared tracker answers its lister's `assignees`. A repository with no
 * declared tracker asks its git host, so it answers the host lister whose
 * `backend` equals the resolved backend. A scheme or backend no lister
 * describes, an unresolved backend, and `nobody` answer `null`.
 *
 * @param source - who answers the open-issue list, from `issueSource`.
 * @param backend - the git host's resolved backend word; ignored for `tracker`.
 * @param reading - the listers the adapters declare, with how each names its
 *   assignees.
 * @returns how a ticket's assignees are compared to the reader, or `null`
 *   where it cannot be determined.
 */
export const ticketSourceOf = (
  source: IssueSource, backend: string, reading: TicketSourceReading,
): TicketSource | null => {
  if (source.ask === 'tracker') {
    return reading.listers.find((l) => l.scheme === source.scheme)?.assignees ?? null;
  }
  if (source.ask === 'git-host') {
    return reading.hosts.find((h) => h.backend === backend)?.assignees ?? null;
  }
  return null;
};

/**
 * How a ticket's assignees are written, read from the issue index's own
 * `source` and `connector` fields rather than from the `Tracker` config key.
 *
 * A `tracker` index answers the lister whose `assignees.service` equals the
 * connector. A `git-host` index answers the host lister whose `backend` equals
 * the connector, because a git host's issue read names that host's backend
 * word as its connector.
 *
 * @param index - the index file's `source` and `connector`.
 * @param reading - the listers the adapters declare, with how each names its
 *   assignees.
 * @returns how a ticket's assignees are compared to the reader, or `null`
 *   where no lister names the connector.
 */
export const ticketSourceOfIndex = (
  index: { readonly source: 'tracker' | 'git-host'; readonly connector: string },
  reading: TicketSourceReading,
): TicketSource | null =>
  index.source === 'tracker'
    ? reading.listers.find((l) => l.assignees?.service === index.connector)?.assignees ?? null
    : reading.hosts.find((h) => h.backend === index.connector)?.assignees ?? null;

/**
 * Whose an agent row is, by the machine's own record.
 *
 * `mine` where the state shows a desk is on this machine, whether a manifest
 * declared the agent or the registry synthesized it from that desk — the
 * board's machine is the reader's machine either way. Unknown where the state
 * is absent, empty, or says no desk is here ({@link NO_DESK_HERE}).
 */
const agentOwnership = (state: string | undefined): Ownership =>
  state !== undefined && state !== '' && !NO_DESK_HERE.includes(state) ? 'mine' : 'unknown';

/**
 * Whose a row is.
 *
 * @param row - what the row carries that names an owner.
 * @param reader - who is reading.
 * @returns `mine`, `theirs`, or `unknown` where the row names no determinable
 *   owner.
 */
export const ownership = (row: OwnedRow, reader: Reader): Ownership => {
  switch (row.kind) {
    case 'pr':
      return prOwnership(row.author, reader);
    case 'agent':
      return agentOwnership(row.state);
    case 'plan':
      return planOwnership([row.assignee, row.author, row.approver], reader);
    case 'story':
      return personFieldOwnership(row.author, reader);
    case 'ticket':
      return ticketOwnership(row.assignees, row.source, reader);
    default:
      return 'unknown';
  }
};

/**
 * Whether a row stays in view under the stricter «Mine» mode.
 *
 * True only where {@link ownership} answers `mine`. Unlike the lenient
 * `ownership(row, reader) !== 'theirs'` test, a row whose owner cannot be
 * determined is hidden.
 *
 * @param row - what the row carries that names an owner.
 * @param reader - who is reading.
 * @returns true only where the row is the reader's.
 */
export const isMineStrict = (row: OwnedRow, reader: Reader): boolean => ownership(row, reader) === 'mine';

/**
 * Whether the board can place this reader at all.
 *
 * True where either {@link Reader.hostUser} or {@link Reader.gitEmail} is
 * non-empty. Both absent or empty is the honest "not configured" answer — an
 * unreadable `hosts.yml`, every Bitbucket repository, or a client that has not
 * yet received its first board payload.
 *
 * @param reader - who is reading.
 * @returns false only where the board names no identity for this reader.
 */
export const readerIsKnown = (reader: Reader): boolean =>
  (reader.hostUser ?? '') !== '' || (reader.gitEmail ?? '') !== '';
