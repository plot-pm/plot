import { describe, expect, it } from 'vitest';

import { githubIssueRow } from '../src/rules/github-issue-row.ts';

describe('githubIssueRow projects an exported issue as the issue-list arm prints it', () => {
  it('an open read takes the asked state, and carries no closedAt, labels, updatedAt or type', () => {
    expect(
      githubIssueRow(
        { number: 7, title: 'T', url: 'u', createdAt: 'c', assignees: [{ login: 'ada' }, {}], issueType: null, milestone: null },
        'open',
      ),
    ).toEqual({ number: 7, title: 'T', url: 'u', createdAt: 'c', status: 'open', statusCategory: 'To Do', assignees: ['ada', null], releases: [] });
  });

  it('a closed read adds closedAt, an empty one where GitHub said null, and the label names', () => {
    expect(githubIssueRow({ number: 1, title: 'T', closedAt: null, labels: [{ name: 'bug' }, {}] }, 'closed')).toEqual({
      number: 1, title: 'T', url: '', createdAt: '', status: 'closed', statusCategory: 'Done', assignees: [], releases: [], closedAt: '', labels: ['bug', null],
    });
    expect(githubIssueRow({ number: 1, title: 'T', closedAt: 'z', labels: null }, 'closed').closedAt).toBe('z');
  });

  it("a changed read reads each row's own state, in lower case, and keeps updatedAt", () => {
    const open = githubIssueRow({ number: 2, title: 'T', state: 'OPEN', updatedAt: 'u', closedAt: null }, 'changed');
    expect(open).toMatchObject({ status: 'open', statusCategory: 'To Do', updatedAt: 'u' });
    expect(open).not.toHaveProperty('closedAt');
    expect(githubIssueRow({ number: 3, title: 'T', state: 'CLOSED', updatedAt: null, closedAt: 'c' }, 'changed')).toMatchObject({ status: 'closed', closedAt: 'c' });
  });

  it('an empty state is kept, as jq keeps an empty string, and reads Done', () => {
    expect(githubIssueRow({ number: 4, title: 'T', state: '' }, 'changed')).toMatchObject({ status: '', statusCategory: 'Done' });
  });

  it('a milestone title and an issue type name are taken where jq reads them as true', () => {
    expect(githubIssueRow({ number: 5, title: 'T', milestone: { title: 'v1' }, issueType: { name: 'Bug' } }, 'open')).toMatchObject({ releases: ['v1'], type: 'Bug' });
    const empty = githubIssueRow({ number: 5, title: 'T', milestone: { title: '' }, issueType: { name: '' } }, 'open');
    expect(empty).toMatchObject({ releases: [''], type: '' });
    const none = githubIssueRow({ number: 5, title: 'T', milestone: { title: null }, issueType: { name: false } }, 'open');
    expect(none.releases).toEqual([]);
    expect(none).not.toHaveProperty('type');
  });
});
