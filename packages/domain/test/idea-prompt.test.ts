import { describe, expect, it } from 'vitest';

import { ideaPrompt, issueFieldOf } from '../src/rules/idea-prompt.js';
import { issuesOf } from '../src/rules/state-transition.js';

const input = {
  ticket: '12',
  title: 'Review finding on #4074',
  pr: 4074,
  head: 'abc1234def',
  findings: ['F1 HIGH auto-ticket.ts:120 — the open call runs twice after a crash'],
};

describe('ideaPrompt', () => {
  it('carries Type: bug and the git host issue as #12', () => {
    const lines = ideaPrompt(input).split('\n');
    expect(lines).toContain('Type: bug');
    expect(lines).toContain('Issue: #12');
  });

  it('carries the finding head, severity and text', () => {
    const text = ideaPrompt(input);
    expect(text).toContain('abc1234def');
    expect(text).toContain('PR #4074');
    expect(text).toContain('F1 HIGH auto-ticket.ts:120 — the open call runs twice after a crash');
  });

  it('carries a Done-when instruction', () => {
    expect(ideaPrompt(input).split('\n').some((line) => line.startsWith('Done when:'))).toBe(true);
  });

  it('has no line starting with Design:', () => {
    const text = ideaPrompt({ ...input, findings: ['Design: yes — a finding that quotes the field'] });
    expect(text.split('\n').some((line) => line.startsWith('Design:'))).toBe(false);
  });

  it('passes a Jira key verbatim as Issue: PROJ-123', () => {
    expect(ideaPrompt({ ...input, ticket: 'PROJ-123' }).split('\n')).toContain('Issue: PROJ-123');
  });

  it('writes an Issue value the plan reader matches back to the ticket key', () => {
    const status = (ticket: string): string => `## Status\n\n- **Issue:** ${issueFieldOf(ticket)}\n`;
    expect(issuesOf(status('12'))).toEqual(['12']);
    expect(issuesOf(status('#12'))).toEqual(['12']);
    expect(issuesOf(status('PROJ-123'))).toEqual(['PROJ-123']);
  });
});
