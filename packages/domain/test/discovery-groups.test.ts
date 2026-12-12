import { describe, expect, it } from 'vitest';
import {
  discoveryGroups, parseDiscoveryShow, ticketGroupReason, TICKETS_NOT_READ_REASON, TICKETS_READ_FAILED_REASON,
  TICKETS_UNLISTED_REASON, topicCountFor,
} from '../src/rules/discovery-groups.js';
import { lanesForTopic } from '../src/rules/lanes-for-topic.js';
import type { TicketLaneGroups, TicketLaneRow } from '../src/rules/ticket-lanes.js';

const ticket = (id: string): TicketLaneRow => ({
  id,
  title: `Ticket ${id}`,
  url: `https://github.com/plot-pm/plot/issues/${id}`,
  createdAt: null,
  body: null,
  status: 'Open',
  statusCategory: 'To Do',
  closedAt: null,
  type: null,
  owner: null,
  assignees: [],
  source: null,
});
const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

const TICKETS: TicketLaneGroups = {
  open: [ticket('1'), ticket('2')],
  'in-progress': [ticket('3')],
  done: many('d', 8).map(ticket),
  moreCount: 0,
};
const STORIES = [
  { lane: 'Draft', stories: [{ slug: 'a' }, { slug: 'b' }] },
  { lane: 'Done', stories: many('s', 7).map((slug) => ({ slug })) },
];

describe('parseDiscoveryShow', () => {
  it('reads the two words and nothing else as a choice', () => {
    expect(parseDiscoveryShow('tickets')).toBe('tickets');
    expect(parseDiscoveryShow('stories')).toBe('stories');
    for (const other of [null, '', 'all', 'both', 'Tickets', 'STORIES']) expect(parseDiscoveryShow(other)).toBe('both');
  });
});

describe('discoveryGroups', () => {
  const groups = (show: string | null, topic: Parameters<typeof lanesForTopic>[2] = null) => {
    const f = lanesForTopic(STORIES, TICKETS, topic);
    return discoveryGroups(show, f.storyLanes, f.tickets);
  };

  it('shows both groups for an absent or unknown value', () => {
    for (const v of [null, '', 'all', 'Tickets']) {
      const g = groups(v);
      expect([g.show, g.tickets.shows, g.stories.shows]).toEqual(['both', true, true]);
    }
  });

  it('shows one group alone', () => {
    expect(groups('tickets')).toMatchObject({ tickets: { shows: true }, stories: { shows: false } });
    expect(groups('stories')).toMatchObject({ tickets: { shows: false }, stories: { shows: true } });
  });

  it('counts every row of a group, the Done rows past the first five included', () => {
    const g = groups(null);
    expect(g.tickets).toMatchObject({ count: 11, heading: 'Tickets (11)' });
    expect(g.stories).toMatchObject({ count: 9, heading: 'Stories (9)' });
  });

  it('counts after the topic selection, not before it', () => {
    const g = groups(null, { storySlugs: ['a', 's0'], ticketKeys: ['1'] });
    expect(g.tickets.heading).toBe('Tickets (1)');
    expect(g.stories.heading).toBe('Stories (2)');
  });

  it('hides an unread ticket group and gives the generic reason, for every show value', () => {
    const f = lanesForTopic(STORIES, null, null);
    for (const v of [null, 'both', 'tickets']) {
      const g = discoveryGroups(v, f.storyLanes, f.tickets);
      expect(g.tickets).toEqual({ shows: false, heading: 'Tickets', count: null, reason: TICKETS_NOT_READ_REASON });
    }
  });

  it('passes the board absence sentence through unchanged as the reason', () => {
    const f = lanesForTopic(STORIES, null, null);
    const sentence = 'Open issues are not listed: the tracker has no connector.';
    for (const v of [null, 'both', 'tickets']) {
      expect(discoveryGroups(v, f.storyLanes, f.tickets, { issueAbsence: sentence }).tickets).toMatchObject({ shows: false, reason: sentence });
    }
  });

  it('gives an unread ticket group no reason where the reader chose stories alone', () => {
    const g = discoveryGroups('stories', [], null, { issueAbsence: 'Open issues are not listed: x.' });
    expect(g.tickets).toMatchObject({ shows: false, reason: null });
  });

  it('never gives the stories group a reason', () => {
    for (const v of [null, 'both', 'tickets', 'stories']) {
      expect(discoveryGroups(v, [], null, { issueAbsence: 'x' }).stories.reason).toBeNull();
      expect(groups(v).stories.reason).toBeNull();
    }
  });

  it('gives a read ticket group no reason', () => {
    expect(groups(null).tickets.reason).toBeNull();
  });

  it('keeps a group that holds no rows shown, with a zero count', () => {
    const g = discoveryGroups(null, [{ rows: [] }], null);
    expect(g.stories).toEqual({ shows: true, heading: 'Stories (0)', count: 0, reason: null });
  });
});

describe('discoveryGroups with the issue answer', () => {
  const EMPTY: TicketLaneGroups = { open: [], 'in-progress': [], done: [], moreCount: 0 };
  const sentence = 'Open issues are not listed: the tracker has no connector.';
  const failure = 'the issue index was written for another source';
  const lanes = (t: TicketLaneGroups | null) => lanesForTopic(STORIES, t, null);

  it('gives the failure text as the reason where the issue read failed', () => {
    const f = lanes(null);
    for (const v of [null, 'both', 'tickets']) {
      expect(discoveryGroups(v, f.storyLanes, f.tickets, { issueAnswer: 'failed', issueError: failure }).tickets)
        .toEqual({ shows: false, heading: 'Tickets', count: null, reason: failure });
    }
  });

  it('hides three empty lanes read as unsupported and gives the absence sentence', () => {
    const f = lanes(EMPTY);
    expect(discoveryGroups(null, f.storyLanes, f.tickets, { issueAnswer: 'unsupported', issueAbsence: sentence }).tickets)
      .toEqual({ shows: false, heading: 'Tickets', count: null, reason: sentence });
  });

  it('hides lanes read as unsupported whatever they hold', () => {
    const f = lanes(TICKETS);
    expect(discoveryGroups(null, f.storyLanes, f.tickets, { issueAnswer: 'unsupported', issueAbsence: sentence }).tickets)
      .toMatchObject({ shows: false, count: null, reason: sentence });
  });

  it('shows kept lanes under the failure text where the issue read failed', () => {
    const f = lanes(TICKETS);
    expect(discoveryGroups(null, f.storyLanes, f.tickets, { issueAnswer: 'failed', issueError: failure }).tickets)
      .toEqual({ shows: true, heading: 'Tickets (11)', count: 11, reason: failure });
  });

  it('gives no second reason where the plans could not be read', () => {
    const f = lanes(null);
    expect(discoveryGroups(null, f.storyLanes, f.tickets, { plansUnreadable: true }).tickets)
      .toEqual({ shows: false, heading: 'Tickets', count: null, reason: null });
    expect(discoveryGroups(null, f.storyLanes, f.tickets, { plansUnreadable: true, issueAnswer: 'failed', issueError: failure }).tickets.reason)
      .toBeNull();
  });

  it('gives no reason where the reader chose stories alone, whatever the answer', () => {
    for (const issueAnswer of ['failed', 'unsupported', 'answered', null] as const) {
      expect(discoveryGroups('stories', [], null, { issueAnswer, issueError: failure, issueAbsence: sentence }).tickets.reason)
        .toBeNull();
    }
  });
});

describe('ticketGroupReason', () => {
  const sentence = 'Open issues are not listed: x.';

  it('names the failure text where the read failed with a text', () => {
    expect(ticketGroupReason({ issueAnswer: 'failed', issueError: 'boom', issueAbsence: sentence }, false)).toBe('boom');
    expect(ticketGroupReason({ issueAnswer: 'failed', issueError: 'boom' }, true)).toBe('boom');
  });

  it('names the absence sentence, else its own sentence, where the tracker cannot list issues', () => {
    expect(ticketGroupReason({ issueAnswer: 'unsupported', issueAbsence: sentence }, false)).toBe(sentence);
    expect(ticketGroupReason({ issueAnswer: 'unsupported' }, false)).toBe(TICKETS_UNLISTED_REASON);
  });

  it('names a failed read with no text as a failure, never as unread', () => {
    expect(ticketGroupReason({ issueAnswer: 'failed', issueError: '  ' }, false)).toBe(TICKETS_READ_FAILED_REASON);
    expect(ticketGroupReason({ issueAnswer: 'failed', issueError: null, issueAbsence: sentence }, false)).toBe(sentence);
  });

  it('names the unread sentence only where no answer is known', () => {
    expect(ticketGroupReason({}, false)).toBe(TICKETS_NOT_READ_REASON);
    expect(ticketGroupReason({ issueAnswer: null }, false)).toBe(TICKETS_NOT_READ_REASON);
    expect(ticketGroupReason({ issueAnswer: 'answered' }, false)).toBe(TICKETS_NOT_READ_REASON);
  });

  it('names nothing for read lanes that did not fail', () => {
    expect(ticketGroupReason({ issueAnswer: 'answered' }, true)).toBeNull();
    expect(ticketGroupReason({}, true)).toBeNull();
  });

  it('names nothing where the plans could not be read', () => {
    expect(ticketGroupReason({ plansUnreadable: true, issueAnswer: 'failed', issueError: 'boom' }, false)).toBeNull();
  });
});

describe('topicCountFor', () => {
  const topic = { count: 5, storySlugs: ['a', 'b'], ticketKeys: ['1', '2', '3'] };
  it('counts only the groups on screen', () => {
    const at = (show: string) => topicCountFor(topic, discoveryGroups(show, [], null));
    expect(at('both')).toBe(5);
    expect(at('tickets')).toBe(3);
    expect(at('stories')).toBe(2);
  });
});
