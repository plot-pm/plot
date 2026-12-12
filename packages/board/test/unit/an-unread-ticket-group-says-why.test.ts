import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { discoveryGroups, TICKETS_NOT_READ_REASON } from '@plot-pm/domain';
import type { TicketLaneGroups } from '../../src/contract/schema.ts';
import { StoriesTab, type StoriesTabProps } from '../../src/app/components/StoriesTab.tsx';

const render = (over: Partial<StoriesTabProps> = {}): string =>
  renderToStaticMarkup(
    createElement(StoriesTab, {
      storyLaneGroups: [],
      tickets: null,
      plansUnreadable: false,
      topics: [],
      showArchived: false,
      onShowArchived: () => {},
      show: 'both',
      onShow: () => {},
      onOpenStory: () => {},
      idea: { available: false, reason: 'x' },
      story: { available: false, reason: 'x' },
      issueAnswer: 'unsupported',
      ...over,
    }),
  );

describe('an unread ticket group', () => {
  it('renders the board absence sentence the domain returned, and no Tickets heading', () => {
    const sentence = 'Open issues are not listed: the tracker has no connector.';
    const html = render({ issueAbsence: sentence });
    expect(html).toContain('data-discovery-reason="tickets"');
    expect(html).toContain(discoveryGroups('both', [], null, { issueAnswer: 'unsupported', issueAbsence: sentence }).tickets.reason);
    expect(html).not.toContain('data-discovery-group="tickets"');
  });

  it('renders the generic reason where no answer is known', () => {
    expect(render({ issueAnswer: null })).toContain(TICKETS_NOT_READ_REASON);
  });

  it('renders the failure text for an issue index from another source, not the unread sentence', () => {
    const failure = 'the issue index was written for another source';
    const html = render({ issueAnswer: 'failed', issueError: failure });
    expect(html).toContain(failure);
    expect(html).not.toContain(TICKETS_NOT_READ_REASON);
  });

  it('renders the absence sentence and no Tickets (0) for empty lanes read as unsupported', () => {
    const sentence = 'Open issues are not listed: the tracker has no connector.';
    const empty: TicketLaneGroups = { open: [], 'in-progress': [], done: [], moreCount: 0 };
    const html = render({ tickets: empty, issueAnswer: 'unsupported', issueAbsence: sentence });
    expect(html).toContain(sentence);
    expect(html).not.toContain('Tickets (0)');
    expect(html).not.toContain('data-discovery-group="tickets"');
  });

  it('renders the plans-unreadable line and no second reason', () => {
    const html = render({ plansUnreadable: true, issueAnswer: null });
    expect(html).toContain('Plans could not be read');
    expect(html).not.toContain('data-discovery-reason');
  });

  it('renders no reason where the reader chose stories alone', () => {
    expect(render({ show: 'stories' })).not.toContain('data-discovery-reason');
  });
});
