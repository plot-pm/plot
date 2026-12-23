import { describe, expect, it } from 'vitest';

import { jiraIssueRow } from '../src/rules/jira-issue-row.ts';
import { jiraPageSize, jiraProjects, jiraQuery, jiraRelativeMinutes } from '../src/rules/jira-jql.ts';

const BASE = 'https://example.atlassian.net';

describe('jiraIssueRow', () => {
  it('projects an issue with every field present', () => {
    const row = jiraIssueRow(
      {
        key: 'PLOT-1',
        fields: {
          summary: 'Title',
          created: '2026-11-01T10:00:00.000+0000',
          updated: '2026-11-02T10:00:00.000+0000',
          status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
          assignee: { emailAddress: 'a@example.test', accountId: 'acc-1' },
          issuetype: { name: 'Bug' },
          fixVersions: [{ name: '1.0' }, {}],
        },
      },
      BASE,
      'open',
    );
    expect(row).toEqual({
      number: 'PLOT-1',
      title: 'Title',
      url: `${BASE}/browse/PLOT-1`,
      createdAt: '2026-11-01T10:00:00.000+0000',
      status: 'Done',
      statusCategory: 'Done',
      assignees: ['a@example.test'],
      releases: ['1.0', null],
      type: 'Bug',
      updatedAt: '2026-11-02T10:00:00.000+0000',
    });
  });

  it('falls back to the account id where Jira returns no e-mail address', () => {
    const row = jiraIssueRow({ key: 'PLOT-2', fields: { assignee: { accountId: 'acc-2' } } }, BASE, 'open');
    expect(row.assignees).toEqual(['acc-2']);
  });

  it('reads an assignee with neither address nor id as unassigned', () => {
    const row = jiraIssueRow({ key: 'PLOT-3', fields: { assignee: {} } }, BASE, 'open');
    expect(row.assignees).toEqual([]);
  });

  it('reads an issue with no fields as empty strings and no optional keys', () => {
    expect(jiraIssueRow({ key: 'PLOT-4' }, BASE, 'open')).toEqual({
      number: 'PLOT-4',
      title: '',
      url: `${BASE}/browse/PLOT-4`,
      createdAt: '',
      status: '',
      statusCategory: '',
      assignees: [],
      releases: [],
    });
    expect(jiraIssueRow({ key: 'PLOT-5', fields: null }, BASE, 'open').assignees).toEqual([]);
  });

  it('adds closedAt on every closed row and on a closed changed row only', () => {
    const done = { key: 'PLOT-6', fields: { status: { statusCategory: { key: 'done', name: 'Done' } }, resolutiondate: '2026-11-03' } };
    const open = { key: 'PLOT-7', fields: { status: { statusCategory: { key: 'new', name: 'To Do' } } } };
    expect(jiraIssueRow(done, BASE, 'closed').closedAt).toBe('2026-11-03');
    expect(jiraIssueRow(open, BASE, 'closed').closedAt).toBe('');
    expect(jiraIssueRow(done, BASE, 'changed').closedAt).toBe('2026-11-03');
    expect(jiraIssueRow({ key: 'PLOT-8', fields: { status: { statusCategory: { key: 'done', name: 'Done' } } } }, BASE, 'changed').closedAt).toBe('');
    expect(jiraIssueRow(open, BASE, 'changed')).not.toHaveProperty('closedAt');
    expect(jiraIssueRow(done, BASE, 'inbox')).not.toHaveProperty('closedAt');
  });

  it('reads the category from its key and a resolution as Done, whatever the localised name', () => {
    const fertig = { key: 'PLOT-9', fields: { status: { name: 'Fertig', statusCategory: { key: 'done', name: 'Fertig' } }, resolutiondate: '2026-11-04' } };
    const arbeit = { key: 'PLOT-10', fields: { status: { name: 'In Arbeit', statusCategory: { key: 'indeterminate', name: 'In Arbeit' } } } };
    const offen = { key: 'PLOT-11', fields: { status: { name: 'Offen', statusCategory: { key: 'new', name: 'Offen' } }, resolution: { name: 'Erledigt' }, resolutiondate: '2026-11-05' } };
    expect(jiraIssueRow(fertig, BASE, 'changed')).toMatchObject({ statusCategory: 'Done', closedAt: '2026-11-04' });
    expect(jiraIssueRow(arbeit, BASE, 'changed').statusCategory).toBe('In Progress');
    expect(jiraIssueRow(arbeit, BASE, 'changed')).not.toHaveProperty('closedAt');
    expect(jiraIssueRow(offen, BASE, 'changed')).toMatchObject({ statusCategory: 'Done', closedAt: '2026-11-05' });
    expect(jiraIssueRow({ key: 'PLOT-12', fields: { status: { statusCategory: { key: 'new', name: 'Offen' } } } }, BASE, 'open').statusCategory).toBe('To Do');
    expect(jiraIssueRow({ key: 'PLOT-13', fields: { status: { statusCategory: { key: 'undefined', name: 'Keine' } } } }, BASE, 'open').statusCategory).toBe('');
    expect(jiraIssueRow({ key: 'PLOT-14', fields: { status: { statusCategory: { key: 'toString' } } } }, BASE, 'open').statusCategory).toBe('');
  });
});

describe('jiraQuery', () => {
  const nowMs = Date.parse('2026-11-12T12:00:00Z');

  it('refuses a closed or changed read with no since as a since refusal', () => {
    expect(jiraQuery({ state: 'closed', projects: ['A'], override: '', nowMs })).toEqual({ ok: false, refusal: 'since' });
    expect(jiraQuery({ state: 'changed', projects: ['A'], override: '', nowMs })).toEqual({ ok: false, refusal: 'since' });
  });

  it('refuses an unscoped closed or changed read', () => {
    expect(jiraQuery({ state: 'closed', since: '2026-11-01', projects: [], override: '', nowMs })).toEqual({ ok: false, refusal: 'unscoped' });
  });
});

describe('jiraProjects', () => {
  it('trims keys and drops empties', () => {
    expect(jiraProjects(' A, ,B ,')).toEqual(['A', 'B']);
  });
});

describe('jiraRelativeMinutes', () => {
  it('adds the skew and never answers under it', () => {
    expect(jiraRelativeMinutes('2026-11-12T11:00', Date.parse('2026-11-12T12:00:00Z'))).toBe(65);
    expect(jiraRelativeMinutes('2026-11-13', Date.parse('2026-11-12T12:00:00Z'))).toBe(5);
  });
});

describe('jiraPageSize', () => {
  it('asks the rows wanted up to one page', () => {
    expect(jiraPageSize(30)).toBe(30);
    expect(jiraPageSize(100)).toBe(100);
    expect(jiraPageSize(250)).toBe(100);
  });
});
