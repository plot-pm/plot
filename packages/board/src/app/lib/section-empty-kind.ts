import type { DeliveryMine, DeliveryScopeKind, TicketsSection } from '@plot-pm/domain';

/**
 * What an empty section says: `clear` has nothing to do, `unread` lost a reading, `stopped` has a source that does not
 * run, `none` has no source by design: the repository keeps no tracker, and nothing failed.
 */
export type EmptyKind = 'clear' | 'unread' | 'stopped' | 'none';

/** The frame an open section shows in place of its content. */
export interface SectionEmpty {
  kind: EmptyKind;
  /** The one sentence the frame shows, the scope named in it where the section reads the scope. */
  sentence: string;
  /** The failure or the source's own words under the sentence; `null` where none applies. */
  note: string | null;
  /** The items Mine hides from this section; `null` where Mine is off or hides nothing. */
  hidden: number | null;
}

/** The scope as a sentence names it: its kind and the names of the sprints in scope. */
export interface EmptyScope {
  kind: DeliveryScopeKind;
  sprints: readonly string[];
}

/** The input of the Tickets section. */
export interface TicketsEmptyInput {
  section: 'tickets';
  state: TicketsSection<unknown>['state'];
  count: number;
  /** The tracker read's note, else its error; read for state `failed`. */
  note: string | null;
  /** The tracker's absence reason; read for states `unsupported` and `no-tracker`. */
  absence: string | null;
  scope: EmptyScope;
  mine: DeliveryMine;
  hidden: number;
}

/** The base sentence with the scope named in it under `my-sprint`, with its full stop. */
export const scoped = (base: string, scope: EmptyScope): string => {
  if (scope.kind !== 'my-sprint') return `${base}.`;
  const names = scope.sprints.join(', ');
  const which = scope.sprints.length > 1 ? 'my sprints' : 'my sprint';
  return names === '' ? `${base} in ${which}.` : `${base} in ${which} · ${names}.`;
};

/** The Mine-hidden count the frame shows: `null` where Mine is off or hides nothing. */
export const hiddenOf = (mine: DeliveryMine, hidden: number): number | null => (mine !== 'off' && hidden > 0 ? hidden : null);

/** The sentence of a section whose subjects were not read. */
export const notRead = (n: number): string => `${n} not read.`;

/**
 * The empty kind of the Tickets section.
 *
 * A repository with no tracker and no scope row answers `none`, with no warning mark: no list exists to read, and
 * nothing failed.
 *
 * @param input - the section's state, count and readings.
 * @returns `null` for a section with rows; otherwise the kind, the sentence, the note and the Mine-hidden count.
 */
export const ticketsEmptyKind = (input: TicketsEmptyInput): SectionEmpty | null => {
  const hidden = hiddenOf(input.mine, input.hidden);
  if (input.state === 'failed') return { kind: 'unread', sentence: 'The tracker gave no answer.', note: input.note, hidden };
  if (input.state === 'unsupported') return { kind: 'stopped', sentence: 'The tracker cannot be read here.', note: input.absence, hidden };
  // A scope group's rows keep the folded summary from reading empty, so its chips show beside `no tracker`.
  if (input.state === 'no-tracker') return input.count > 0 ? null : { kind: 'none', sentence: 'No tracker.', note: input.absence, hidden };
  if (input.state === 'unasked') return { kind: 'unread', sentence: 'The tracker has not been read yet.', note: null, hidden };
  return input.count > 0 ? null : { kind: 'clear', sentence: scoped('No ticket waits for a plan', input.scope), note: null, hidden };
};

/** The mark of each empty kind: the clear ✓, the unread !, the stopped ■, the none –. */
export const EMPTY_MARK: Readonly<Record<EmptyKind, string>> = { clear: '✓', unread: '!', stopped: '■', none: '–' };

/** The words of the frame's Mine button. */
export const hiddenByMineWords = (hidden: number): string => `${hidden} hidden by Mine`;

/** The words of the frame's scope button, which sets the scope to the release. */
export const SCOPE_OFF_WORDS = 'show the release';
