import { describe, it, expect } from 'vitest';
import {
  ReapRefusalSchema,
  holdsUnlandedWork,
  isOrphan,
  type Worktree,
} from '../src/entities/worktree.ts';

/**
 * The agent's desk — the only entity that exists as bytes on a disk.
 *
 * Its physicality is what makes it authoritative: *a shared file is a
 * prediction, but a desk somebody is sitting at is a measurement*. And it is
 * why dispatch alone can see it — the fleet scan derives from `origin/<branch>`,
 * so two implemented, green branches whose work was never pushed both read
 * `eligible` with no claim to contradict them.
 */

const desk: Worktree = {
  path: '/tmp/wt-feature-x',
  branch: 'feature/x',
  detached: false,
  isMain: false,
  clean: true,
  agentSession: 'sess-1',
  prunable: false,
};

describe('the worktree vocabularies are closed sets', () => {
  it('names the eight reap refusals', () => {
    // `unpushed-commits` joined the set when the reaper gained its agent-liveness
    // reading: widening what counts as "not live" widens what is removed, and a
    // desk whose agent finished may hold the only copy of committed work.
    // `open-pr` joined when a given-up branch's desk became reapable: an open
    // PR is the sign somebody still treats the branch as live.
    // `continue-lock-held` joined when `desk_dirt` began excusing the lock file.
    expect(ReapRefusalSchema.options).toEqual([
      'live-worker', 'continue-lock-held', 'uncommitted-changes', 'unpushed-commits', 'blocked-marker',
      'on-default-branch', 'no-merged-pr', 'open-pr',
    ]);
  });
});

describe('clean is two questions, and an uncheckable tree is not clean', () => {
  it('reads an unclean tree as holding work', () => {
    // No uncommitted changes AND no unpushed commits. A tree that cannot be
    // checked returns false, so the entry stays visible rather than being
    // silently dropped.
    expect(holdsUnlandedWork({ ...desk, clean: false })).toBe(true);
    expect(holdsUnlandedWork(desk)).toBe(false);
  });
});

describe('a tree with no agent is an orphan, not a free desk', () => {
  it('distinguishes owned from orphaned', () => {
    // The ownership runs one way: the worktree is the agent's desk. An orphan
    // is a different thing to report, not an unoccupied one to take.
    expect(isOrphan(desk)).toBe(false);
    expect(isOrphan({ ...desk, agentSession: null })).toBe(true);
  });
});

