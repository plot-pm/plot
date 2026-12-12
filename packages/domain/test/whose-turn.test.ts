import { describe, expect, it } from 'vitest';

import type { RunLogLine } from '../src/ports/run-log.ts';
import { nobodyEpisodeKey, nobodyEpisodesOf, whoseTurn, type TurnTick } from '../src/rules/whose-turn.ts';

const HEAD = 'a'.repeat(40);

const held = (reason: string): TurnTick => ({ step: { step: 'hold', reason } });
const refused = (why: string): TurnTick => ({
  step: { step: 'fixer', head: HEAD, evidence: 'ci-red' },
  started: { started: false, why },
});

describe('whoseTurn', () => {
  it.each(['conflict-attempts-spent', 'ci-red-attempts-spent', 'route-next-sprint'])('answers nobody for a %s hold', (reason) => {
    expect(whoseTurn(held(reason))).toEqual({ turn: 'nobody', cause: reason });
  });

  it.each([
    'fixer-start-failed',
    'role-files-failed',
    'role-command-refused',
    'findings-unread',
    'findings-empty',
    'worktree-leftover',
    'worktree-failed',
  ])('answers nobody for a fixer start refused as %s', (why) => {
    expect(whoseTurn(refused(why))).toEqual({ turn: 'nobody', cause: why });
  });

  it.each(['lock-held', 'pr-not-open', 'head-moved', 'not-conflicting', 'unaskable', 'fixer-busy', 'queue-unread', 'no-free-agent', 'starved'])(
    'answers fleet for a fixer start refused as %s, which the next tick can clear',
    (why) => {
      expect(whoseTurn(refused(why))).toEqual({ turn: 'fleet' });
    },
  );

  it.each(['no-branch', 'no-head', 'append-failed', 'command-exited-unstarted', 'failed', 'a-refusal-added-later'])(
    'answers fleet for a fixer start refused as %s, which the plan does not name',
    (why) => {
      expect(whoseTurn(refused(why))).toEqual({ turn: 'fleet' });
    },
  );

  it('answers unread for an unread hold, never nobody', () => {
    expect(whoseTurn(held('unread'))).toEqual({ turn: 'unread' });
  });

  it.each(['conflict-attempted', 'fixer-in-flight', 'rerun-running', 'edit-held', 'ci-runner-failure'])('answers fleet for a %s hold', (reason) => {
    expect(whoseTurn(held(reason))).toEqual({ turn: 'fleet' });
  });

  it('answers fleet for a started fixer, a rerun and a none step', () => {
    expect(whoseTurn({ step: { step: 'fixer', head: HEAD, evidence: 'high' }, started: { started: true, pid: 4 } })).toEqual({ turn: 'fleet' });
    expect(whoseTurn({ step: { step: 'rerun', head: HEAD } })).toEqual({ turn: 'fleet' });
    expect(whoseTurn({ step: { step: 'none', why: 'desk-alive' } })).toEqual({ turn: 'fleet' });
  });

  it('answers fleet for a fixer step that tried no start', () => {
    expect(whoseTurn({ step: { step: 'fixer', head: HEAD, evidence: 'conflict' } })).toEqual({ turn: 'fleet' });
  });
});

describe('nobodyEpisodesOf', () => {
  const line = (step: RunLogLine['step'], outcome: string, head = HEAD): RunLogLine => ({
    plan: 'p',
    branch: 'feature/x',
    pr: '7',
    head,
    step,
    outcome,
    at: '2026-12-08T10:00:00.000Z',
  });

  it('keys each nobody line by branch, head and the cause after the status', () => {
    const keys = nobodyEpisodesOf([
      line('nobody', 'sent: ci-red-attempts-spent'),
      line('nobody', 'failed 2: fixer-start-failed', 'b'.repeat(40)),
      line('fixer-start', 'failed: lock-held'),
    ]);
    expect(keys).toEqual(
      new Set([nobodyEpisodeKey('feature/x', HEAD, 'ci-red-attempts-spent'), nobodyEpisodeKey('feature/x', 'b'.repeat(40), 'fixer-start-failed')]),
    );
  });

  it('skips a nobody line whose outcome names no cause', () => {
    expect(nobodyEpisodesOf([line('nobody', 'sent')]).size).toBe(0);
  });
});
