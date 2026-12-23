import type { TrackerReading } from './issue-source.ts';
import { youCaseOf, type ItemKind, type YouMarker, type YouReason, type ItemPlacement } from './delivery-placement.ts';
import type { ReleaseTodoEntry } from './release-card.ts';
import { TICKETS_ANCHOR } from './tickets-section.ts';
import { linkIconKind, type LinkIconKind } from './link-icon.ts';

/** The verb a You row leads with, by its reason: the DO column, the row's action link and the to-do list's lines all show it. */
export const REASON_VERB: Record<YouReason, string> = {
  'draft-plan': 'Interrogate',
  'plan-approval': 'Approve',
  'spike-approval': 'Approve spike',
  'release-approval': 'Approve release',
  'test-delivered-plan': 'Test',
  'review-pr': 'Review',
  'blocked-marker': 'Answer',
  'fleet-stuck': 'Unblock',
  'merge-conflict': 'Resolve',
  'person-comment': 'Answer',
  'pr-held': 'Lift',
  'agent-died': 'Restart',
  'no-actor': 'Take over',
  loose: 'Release or delete',
  'slice-refused': 'Dispatch',
  unbooked: 'Book as Released',
  'main-run-blocked': 'Open run',
};

/** The verb a You row leads with, which the DO column and the to-do list's lines also show. */
export const reasonVerb = (reason: YouReason): string => REASON_VERB[reason];

/**
 * The word the Kind cell of a You row shows for an item kind: `PR` for a PR, the kind itself otherwise.
 *
 * @param kind - the placed item's kind.
 */
export const youKindWord = (kind: ItemKind): string => (kind === 'pr' ? 'PR' : kind);

/** A line's marker: a You marker, or `waits` for a release approval that cannot run yet. */
export type TodoMarker = YouMarker | 'waits';

/** The marker words a line carries as text; a marker is never colour alone. */
export const TODO_MARKER_WORDS: Record<TodoMarker, string> = {
  'blocks-delivery': 'blocks delivery',
  input: 'input',
  'clean-up': 'clean up',
  waits: 'waits',
};

/** Most urgent first: the markers' order in the list. */
const MARKER_ORDER: readonly TodoMarker[] = ['blocks-delivery', 'input', 'clean-up', 'waits'];

/** The fixed order of reasons within one marker, declared once. */
const REASON_ORDER: readonly YouReason[] = [
  'release-approval',
  'plan-approval',
  'spike-approval',
  'merge-conflict',
  'fleet-stuck',
  'no-actor',
  'agent-died',
  'blocked-marker',
  'person-comment',
  'pr-held',
  'review-pr',
  'test-delivered-plan',
  'draft-plan',
  'loose',
];

/** An item of the You section with what the line needs to name and link it. */
export interface TodoItem {
  placement: ItemPlacement;
  /** The label a link to the item shows. */
  label: string;
  /** The DOM id the line's name scrolls to. */
  anchor: string;
}

export interface TodoListInput {
  /** The placed items; only those under You make a line. */
  items: readonly TodoItem[];
  /** Whether the tracker answered, or `no-tracker` where the repository has none; `null` where nobody asked. */
  ticketAnswer: TrackerReading | null;
  /** The tickets the placement gave the Tickets section. */
  tickets: readonly { ownership: string }[];
  /** The releases the release cards owe an approval for (`releaseTodoEntries`); absent reads as none. */
  releases?: readonly ReleaseTodoEntry[];
}

export interface TodoLine {
  id: string;
  /** `${verb} ${label}`, then ` · ${reason}` where `reason` is not empty: `Approve release 2.35.2 · CI is still running on abc123456`. */
  text: string;
  /** The verb alone, capitalised: `Approve`. */
  verb: string;
  /** The name the verb acts on: `my-plan`. */
  label: string;
  /** Why a `waits` line cannot run; empty on every other line. */
  reason: string;
  marker: TodoMarker;
  /** The marker as words. */
  markerWords: string;
  anchor: string;
  /** The kind of item the line's name leads to: the placed item's kind, or `release` for a release approval. */
  icon: LinkIconKind | null;
}

export interface TodoList {
  /** One line per You item, most urgent first. */
  lines: TodoLine[];
  /** Lines per marker; the four sum to `lines.length`. */
  counts: Record<TodoMarker, number>;
  /** `You block 1 delivery · the fleet waits for 2 inputs · 2 to clean up`, or `You block nothing`. */
  header: string;
  /** Tickets assigned to the reader with no plan; `null` where the tracker has not answered. */
  tickets: number | null;
  /** The triage line; says the count is not read where it is `null`. */
  triageText: string;
  /** The DOM id the triage link scrolls to. */
  triageAnchor: string;
  /** The kind of item the triage link leads to. */
  triageIcon: LinkIconKind;
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * The Delivery tab's to-do list: one line per You item, verb first, most urgent on top.
 *
 * A line's marker is the placement's own; no second reason-to-marker map exists. A clean-up line
 * names the item's kind (`youKindWord`) in place of a verb, because a loose item offers no single act. The order is
 * marker (blocks delivery, input, clean up), then `REASON_ORDER`, then item id, and does not read age.
 * A release a release card binds adds one `release-approval` line. It carries the `blocks-delivery` marker
 * only where the entry `blocks`; otherwise it carries `waits`, its text names the entry's reason, and it sorts last.
 * The header counts the three You markers from the same lines and prints only non-zero parts; it never counts `waits`;
 * with no line it reads `You block nothing`. The triage count is the tickets with ownership `mine`,
 * the figure the Tickets section shows as "assigned to you with no plan", and is `null` unless the tracker answered.
 *
 * @param input - the placed items, the releases owed an approval, the tracker answer and the placed tickets.
 */
export const todoList = (input: TodoListInput): TodoList => {
  const release = youCaseOf('release-approval');
  const entries = [
    ...input.items.flatMap((i) => (i.placement.section === 'you'
      ? [{ id: i.placement.id, reason: i.placement.reason, kind: i.placement.kind as ItemKind | undefined, marker: i.placement.marker as TodoMarker, label: i.label, anchor: i.anchor, why: '' }]
      : [])),
    ...(input.releases ?? []).map((r) => ({
      id: r.id, reason: release.reason, kind: undefined, marker: (r.blocks ? release.marker : 'waits') as TodoMarker,
      label: r.label, anchor: r.anchor, why: r.blocks ? '' : r.reason,
    })),
  ];
  const rank = (e: (typeof entries)[number]): [number, number] => [MARKER_ORDER.indexOf(e.marker), REASON_ORDER.indexOf(e.reason)];
  entries.sort((a, b) => {
    const [am, ar] = rank(a);
    const [bm, br] = rank(b);
    if (am !== bm) return am - bm;
    if (ar !== br) return ar - br;
    return a.id < b.id ? -1 : 1;
  });
  const word = (e: (typeof entries)[number]): string =>
    capital(e.reason === 'loose' && e.kind !== undefined ? youKindWord(e.kind) : reasonVerb(e.reason));
  const lines: TodoLine[] = entries.map((e) => ({
    id: e.id,
    text: e.why === '' ? `${word(e)} ${e.label}` : `${word(e)} ${e.label} · ${e.why}`,
    verb: word(e),
    label: e.label,
    reason: e.why,
    marker: e.marker,
    markerWords: TODO_MARKER_WORDS[e.marker],
    anchor: e.anchor,
    icon: linkIconKind(e.kind ?? 'release'),
  }));
  const counts: Record<TodoMarker, number> = { 'blocks-delivery': 0, input: 0, 'clean-up': 0, waits: 0 };
  for (const l of lines) counts[l.marker] += 1;
  const parts = [
    counts['blocks-delivery'] > 0 ? `You block ${plural(counts['blocks-delivery'], 'delivery', 'deliveries')}` : null,
    counts.input > 0 ? `the fleet waits for ${plural(counts.input, 'input', 'inputs')}` : null,
    counts['clean-up'] > 0 ? `${counts['clean-up']} to clean up` : null,
  ].filter((s): s is string => s !== null);
  const tickets = input.ticketAnswer === 'answered' ? input.tickets.filter((t) => t.ownership === 'mine').length : null;
  return {
    lines,
    counts,
    header: parts.length === 0 ? 'You block nothing' : parts.join(' · '),
    tickets,
    triageText: input.ticketAnswer === 'no-tracker'
      ? 'Tickets assigned to you with no plan: no tracker'
      : tickets === null ? 'Tickets assigned to you with no plan: not read' : `${plural(tickets, 'ticket', 'tickets')} assigned to you with no plan`,
    triageAnchor: TICKETS_ANCHOR,
    triageIcon: 'ticket',
  };
};
