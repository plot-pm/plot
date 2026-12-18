import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { scopeTickets } from '@plot-pm/domain';
import { ScopeTicketGroups } from '../../src/app/components/ScopeTicketGroups.tsx';
import type { PlanTicketRow } from '../../src/contract/schema.ts';
import { TicketsSectionView, type TicketsSectionViewProps } from '../../src/app/components/TicketsSection.tsx';

// A repository that declares `Tracker: plot` on a git host with no issue list has no tracker to read. The Delivery
// tab says "no tracker" there, in a neutral mark, and keeps its unread words for a read that failed.

const ABSENCE = 'Open issues are not listed: the git host `bitbucket` has no issue list to read';

const section = (over: Partial<TicketsSectionViewProps> = {}): string =>
  renderToStaticMarkup(createElement(TicketsSectionView, {
    issueAnswer: 'unsupported',
    assigned: [], others: [], unassigned: null, hidden: 0, showAll: false, onToggleShowAll: () => {},
    hiddenSentence: null, notice: null, absence: ABSENCE,
    idea: { available: false, reason: 'x' }, story: { available: false, reason: 'x' },
    folded: false, onToggleFold: () => {}, foldOpen: false, onToggleFoldOpen: () => {},
    ...over,
  }));

describe('the Tickets section of a repository with no tracker', () => {
  it('says "no tracker" in a neutral frame, and keeps the reason as its note', () => {
    const html = section({ trackerAbsence: 'no-tracker' });
    expect(html).toContain('data-tickets-state="no-tracker"');
    expect(html).toContain('data-empty-kind="none"');
    expect(html).toContain('No tracker.');
    expect(html).toContain('has no issue list to read');
  });

  it('draws no warning mark and no stopped mark, and never says the tracker was not read', () => {
    const html = section({ trackerAbsence: 'no-tracker' });
    expect(html.match(/data-empty-mark[^>]*>([^<]*)</)?.[1]).toBe('–');
    expect(html).not.toContain('!');
    expect(html).not.toContain('■');
    expect(html).not.toMatch(/cannot be read|gave no answer|not been read|unread/i);
  });

  it('keeps a bare unsupported answer stopped: the tracker cannot be read here', () => {
    for (const trackerAbsence of [null, undefined, 'not-listed'] as const) {
      const html = section({ trackerAbsence });
      expect(html).toContain('data-empty-kind="stopped"');
      expect(html).toContain('The tracker cannot be read here.');
      expect(html).toContain('data-tickets-state="unsupported"');
    }
  });

  it('keeps a failed read unread, even where a stale absence says no-tracker', () => {
    const html = section({ issueAnswer: 'failed', trackerAbsence: 'no-tracker', absence: 'the tracker did not answer' });
    expect(html).toContain('data-empty-kind="unread"');
    expect(html).toContain('The tracker gave no answer.');
    expect(html).not.toContain('No tracker.');
  });
});

describe('the scope groups of a repository with no tracker', () => {
  const groups = (answer: Parameters<typeof scopeTickets>[0]['answer']): string =>
    renderToStaticMarkup(createElement(ScopeTicketGroups, {
      scope: scopeTickets<PlanTicketRow>({
        sprints: [{ members: [{ slug: 'a' }] }], cards: [], rows: [], ticketPlans: {}, waiting: null, answer,
        reader: { hostUser: 'acme' }, source: null, mine: 'off', ticketHref: () => undefined,
      }),
      folded: () => false, onToggle: () => {}, planFileOf: () => '', prUrlOf: () => '',
      unreadNote: 'the tracker did not answer',
      idea: { available: false, reason: 'x' }, story: { available: false, reason: 'x' },
      issueAnswer: 'unsupported',
    }));

  it('counts both groups, and marks neither as unread', () => {
    const html = groups('no-tracker');
    expect(html).toContain('Delivered by the sprint · 0');
    expect(html).toContain('Found during the sprint · 0');
    expect(html).not.toContain('· ?');
    expect(html).not.toContain('data-group-unread');
    expect(html).not.toContain('data-tickets-group-unread');
  });

  it('keeps `?` and the unread mark for a tracker that gave no answer', () => {
    for (const answer of ['failed', 'unsupported', null] as const) {
      const html = groups(answer);
      expect(html).toContain('Delivered by the sprint · ?');
      expect(html).toContain('data-group-unread');
    }
  });
});
