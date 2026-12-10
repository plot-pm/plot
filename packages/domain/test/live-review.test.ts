import { describe, expect, it } from 'vitest';
import type { RoleRun } from '../src/rules/agent-roles.js';
import { liveReviewOf } from '../src/rules/live-review.js';

const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';

const reviewer = (pr: number, head?: string): RoleRun => ({
  id: `agent:reviewer:${pr}`,
  role: 'reviewer',
  pr,
  startedAt: 0,
  ...(head === undefined ? {} : { head }),
});

describe('liveReviewOf', () => {
  it('answers pending where the index reads none and a live run names the current head', () => {
    expect(liveReviewOf('none', [reviewer(7, HEAD)], HEAD, 7)).toBe('pending');
  });

  it('answers none where the live run names another head', () => {
    expect(liveReviewOf('none', [reviewer(7, '0123456789')], HEAD, 7)).toBe('none');
  });

  it('answers passed where the index reads passed and a live run names the head', () => {
    expect(liveReviewOf('passed', [reviewer(7, HEAD)], HEAD, 7)).toBe('passed');
  });

  it('answers high where the index reads high and a live run names the head', () => {
    expect(liveReviewOf('high', [reviewer(7, HEAD)], HEAD, 7)).toBe('high');
  });

  it('answers pending where the index reads pending and no run exists', () => {
    expect(liveReviewOf('pending', [], HEAD, 7)).toBe('pending');
  });

  it('answers unread where the index reads unread and a live run names the head', () => {
    expect(liveReviewOf('unread', [reviewer(7, HEAD)], HEAD, 7)).toBe('unread');
  });

  it('matches no PR with a run that carries no head', () => {
    expect(liveReviewOf('none', [reviewer(7)], HEAD, 7)).toBe('none');
    expect(liveReviewOf('none', [reviewer(7, '')], HEAD, 7)).toBe('none');
  });

  it('matches a run whose head is a 7-character prefix of the full head', () => {
    expect(liveReviewOf('none', [reviewer(7, HEAD.slice(0, 7))], HEAD, 7)).toBe('pending');
  });

  it('matches a full run head against a shorter PR head', () => {
    expect(liveReviewOf('none', [reviewer(7, HEAD)], HEAD.slice(0, 12), 7)).toBe('pending');
  });

  it('keeps the word of PR B where the live run acts on PR A', () => {
    expect(liveReviewOf('none', [reviewer(7, HEAD)], HEAD, 8)).toBe('none');
  });

  it('matches nothing where the PR head is unknown', () => {
    expect(liveReviewOf('none', [reviewer(7, HEAD)], undefined, 7)).toBe('none');
    expect(liveReviewOf('none', [reviewer(7, HEAD)], '', 7)).toBe('none');
  });

  it('counts only a reviewer run', () => {
    const fixer: RoleRun = { id: 'agent:fixer:7', role: 'fixer', pr: 7, startedAt: 0, head: HEAD };
    expect(liveReviewOf('none', [fixer], HEAD, 7)).toBe('none');
  });

  it('counts no reviewer run that stopped', () => {
    const stopped: RoleRun = { ...reviewer(7, HEAD), stopped: { reason: 'r', restart: 'c', log: 'l' } };
    expect(liveReviewOf('none', [stopped], HEAD, 7)).toBe('none');
  });
});
