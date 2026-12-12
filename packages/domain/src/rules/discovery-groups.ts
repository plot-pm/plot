import type { IssueAnswer } from '../entities/issue.ts';
import type { FilteredTicketLanes } from './lanes-for-topic.ts';

/** Which Discovery lane groups the reader asked to see. */
export type DiscoveryShow = 'tickets' | 'stories' | 'both';

/** One Discovery lane group: whether it shows, its heading and its row count. */
export interface DiscoveryGroup {
  readonly shows: boolean;
  /** The heading text: `Tickets (3)`, or `Tickets` alone where `count` is null. */
  readonly heading: string;
  /** Every row the group holds after the topic selection, or null where the group was not read. */
  readonly count: number | null;
  /** Why a group the reader asked for has no lanes, or null where nothing needs saying. */
  readonly reason: string | null;
}

/** Both Discovery lane groups. */
export interface DiscoveryGroups {
  readonly show: DiscoveryShow;
  readonly tickets: DiscoveryGroup;
  readonly stories: DiscoveryGroup;
}

/**
 * Reads the `show` query value.
 *
 * @param value - the raw `?show=` value, or null where the parameter is absent.
 * @returns `tickets` or `stories` for exactly those two lowercase words; `both` for everything else.
 */
export const parseDiscoveryShow = (value: string | null): DiscoveryShow =>
  value === 'tickets' || value === 'stories' ? value : 'both';

const group = (shows: boolean, label: string, count: number | null, reason: string | null = null): DiscoveryGroup => ({
  shows,
  heading: count === null ? label : `${label} (${count})`,
  count,
  reason,
});

/** The reason shown for an unread ticket group where no issue answer is known. */
export const TICKETS_NOT_READ_REASON = 'Tickets have not been read yet.';

/** The reason shown where the tracker cannot list issues and the board names no absence. */
export const TICKETS_UNLISTED_REASON = 'Tickets are not listed: the tracker cannot list issues.';

/** The reason shown where the issue read failed and named no cause. */
export const TICKETS_READ_FAILED_REASON = 'Tickets could not be read: the issue read failed and named no cause.';

/** What the ticket group's reason reads beside the lanes. Every field is optional; absent reads as unknown. */
export interface TicketGroupReading {
  /** The issue source's answer, or absent or `null` where no answer is known. */
  readonly issueAnswer?: IssueAnswer | null;
  /** The failure text where `issueAnswer` is `failed`; absent or `null` where none is known. */
  readonly issueError?: string | null;
  /** The board's sentence for an issue source that cannot be listed, or absent or `null`. */
  readonly issueAbsence?: string | null;
  /** True where the plans could not be read; the tab then shows its own line. */
  readonly plansUnreadable?: boolean;
}

/**
 * The reason the ticket group carries.
 *
 * - `plansUnreadable` true: `null`, because the tab shows its own line.
 * - `issueAnswer` `failed` with a non-blank `issueError`: that text, whether or not lanes were read.
 * - lanes read: `null`.
 * - `issueAnswer` `unsupported`: `issueAbsence`, else {@link TICKETS_UNLISTED_REASON}.
 * - `issueAnswer` `failed` with no text: `issueAbsence`, else {@link TICKETS_READ_FAILED_REASON}.
 * - otherwise: `issueAbsence`, else {@link TICKETS_NOT_READ_REASON}.
 *
 * @param reading - the issue answer, the failure text, the absence sentence and the plans flag.
 * @param read - whether the group has lanes to show.
 * @returns the sentence to show, or `null` where nothing needs saying.
 */
export const ticketGroupReason = (reading: TicketGroupReading, read: boolean): string | null => {
  if (reading.plansUnreadable === true) return null;
  const error = reading.issueError?.trim() ?? '';
  if (reading.issueAnswer === 'failed' && error !== '') return error;
  if (read) return null;
  const absence = reading.issueAbsence ?? null;
  if (reading.issueAnswer === 'unsupported') return absence ?? TICKETS_UNLISTED_REASON;
  if (reading.issueAnswer === 'failed') return absence ?? TICKETS_READ_FAILED_REASON;
  return absence ?? TICKETS_NOT_READ_REASON;
};

/**
 * Decides what the Discovery tab shows: which groups, under which heading, with which count.
 *
 * A count covers every row of its group after the topic selection, including
 * the Done rows behind *Show all done*. The ticket group is unread where
 * `tickets` is null or `reading.issueAnswer` is `unsupported`, whatever the
 * lanes hold: it then has a null count and does not show. Its reason is
 * {@link ticketGroupReason}'s, so a `failed` read shows its kept lanes under
 * the failure text. Where the reader chose `stories` alone the ticket group
 * carries no reason.
 *
 * @param show - the raw `?show=` value, or null.
 * @param storyLanes - the story lanes as `lanesForTopic` returns them.
 * @param tickets - the ticket lanes as `lanesForTopic` returns them, or null where none were read.
 * @param reading - the issue answer, the failure text, the absence sentence and the plans flag; absent reads as none known.
 * @returns visibility, heading text, count and reason for each group.
 */
export const discoveryGroups = (
  show: string | null,
  storyLanes: readonly { readonly rows: readonly unknown[] }[],
  tickets: FilteredTicketLanes | null,
  reading: TicketGroupReading = {},
): DiscoveryGroups => {
  const chosen = parseDiscoveryShow(show);
  const read = tickets !== null && reading.issueAnswer !== 'unsupported' ? tickets : null;
  const ticketCount = read ? read.open.rows.length + read['in-progress'].rows.length + read.done.rows.length : null;
  const storyCount = storyLanes.reduce((sum, lane) => sum + lane.rows.length, 0);
  const reason = chosen === 'stories' ? null : ticketGroupReason(reading, read !== null);
  return {
    show: chosen,
    tickets: read === null ? group(false, 'Tickets', null, reason) : group(chosen !== 'stories', 'Tickets', ticketCount, reason),
    stories: group(chosen !== 'tickets', 'Stories', storyCount),
  };
};

/**
 * The count a tag-cloud chip shows while only some groups are on screen.
 *
 * @param topic - the chip's topic: its total `count` and the keys it names per group.
 * @param groups - the result of `discoveryGroups`.
 * @returns the topic's total with both groups on screen, else the keys of the group that shows.
 */
export const topicCountFor = (
  topic: { readonly count: number; readonly storySlugs: readonly string[]; readonly ticketKeys: readonly string[] },
  groups: DiscoveryGroups,
): number => {
  if (groups.show === 'tickets') return topic.ticketKeys.length;
  if (groups.show === 'stories') return topic.storySlugs.length;
  return topic.count;
};
