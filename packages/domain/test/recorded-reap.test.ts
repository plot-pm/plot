import { describe, expect, it } from 'vitest';

import { answered, failed } from '../src/port-result.ts';
import type { ReapRecordRow, ReapRecordSnapshot } from '../src/ports/reap-record.ts';
import {
  recordedBranchVerdict,
  recordedWorktreeVerdict,
  recordOutcome,
  recordRefusal,
  tipUnread,
  type BranchRowCheck,
} from '../src/rules/recorded-reap.ts';
import type { TreeReadings } from '../src/rules/reapable.ts';

const branchRow = (overrides: Partial<ReapRecordRow> = {}): ReapRecordRow => ({
  kind: 'branch',
  identity: 'bug/one',
  tipSha: 'abc1234',
  reason: 'pr merged',
  ...overrides,
});

const check = (overrides: Partial<BranchRowCheck> = {}): BranchRowCheck => ({
  tipSha: 'abc1234',
  checkedOut: false,
  defaultBranch: 'main',
  ...overrides,
});

describe('recordedBranchVerdict', () => {
  it('acts when the tip is unchanged, not checked out, and not the default branch', () => {
    const verdict = recordedBranchVerdict(branchRow(), check());
    expect(verdict).toEqual({ identity: 'bug/one', act: true, refusals: [] });
  });

  it('keeps a row whose tip moved since the dry run', () => {
    const verdict = recordedBranchVerdict(branchRow(), check({ tipSha: 'def5678' }));
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toContain('tip-changed');
  });

  it('keeps a row checked out in a new worktree since the dry run', () => {
    const verdict = recordedBranchVerdict(branchRow(), check({ checkedOut: true }));
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toContain('now-checked-out');
  });

  it('keeps a row that is now the default branch', () => {
    const verdict = recordedBranchVerdict(branchRow({ identity: 'main' }), check({ defaultBranch: 'main' }));
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toContain('default-branch');
  });

  it('keeps a branch a person removed from the record by hand', () => {
    const verdict = recordedBranchVerdict(undefined, check());
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toEqual(['not-recorded']);
  });
});

const liveTree = (overrides: Partial<TreeReadings & { tipSha: string }> = {}): TreeReadings & { tipSha: string } => ({
  branch: 'bug/one',
  defaultBranch: 'main',
  isMain: false,
  workerPid: null,
  dirtyPath: '',
  blockedMarker: false,
  merge: 'merged',
  tipSha: 'abc1234',
  ...overrides,
});

describe('recordedWorktreeVerdict', () => {
  it('acts when the tip is unchanged and every live gate passes', () => {
    const verdict = recordedWorktreeVerdict(branchRow({ kind: 'worktree', identity: '/tree/one' }), liveTree());
    expect(verdict).toEqual({ identity: '/tree/one', act: true, refusals: [] });
  });

  it('keeps a row whose tip moved, even though the live gate alone would pass', () => {
    const verdict = recordedWorktreeVerdict(
      branchRow({ kind: 'worktree', identity: '/tree/one' }),
      liveTree({ tipSha: 'def5678' }),
    );
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toContain('tip-changed');
  });

  it('keeps a row that gained a dirty path since the dry run, with the live refusal', () => {
    const verdict = recordedWorktreeVerdict(
      branchRow({ kind: 'worktree', identity: '/tree/one' }),
      liveTree({ dirtyPath: 'src/file.ts' }),
    );
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toContain('uncommitted-changes');
  });

  it('keeps a row that gained a live worker pid since the dry run', () => {
    const verdict = recordedWorktreeVerdict(
      branchRow({ kind: 'worktree', identity: '/tree/one' }),
      liveTree({ workerPid: '4242' }),
    );
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toContain('live-worker');
  });

  it('keeps a worktree not in the record at all', () => {
    const verdict = recordedWorktreeVerdict(undefined, liveTree());
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toEqual(['not-recorded']);
  });
});

describe('tipUnread', () => {
  it('is true for a tip no read returned', () => {
    expect(tipUnread('')).toBe(true);
  });

  it('is false for a sha', () => {
    expect(tipUnread('abc1234')).toBe(false);
  });
});

describe('a recorded tip that could not be read', () => {
  it('keeps a branch row recorded with no tip as tip-unread, not tip-changed', () => {
    const verdict = recordedBranchVerdict(branchRow({ tipSha: '' }), check());
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toEqual(['tip-unread']);
  });

  it('keeps a branch row recorded with no tip even where the live tip is also unread', () => {
    const verdict = recordedBranchVerdict(branchRow({ tipSha: '' }), check({ tipSha: '' }));
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toEqual(['tip-unread']);
  });

  it('keeps tip-unread first and appends the other branch refusals after it', () => {
    const verdict = recordedBranchVerdict(
      branchRow({ identity: 'main', tipSha: '' }),
      check({ checkedOut: true }),
    );
    expect(verdict.refusals).toEqual(['tip-unread', 'now-checked-out', 'default-branch']);
  });

  it('keeps a worktree row recorded with no tip as tip-unread, not tip-changed', () => {
    const verdict = recordedWorktreeVerdict(branchRow({ kind: 'worktree', identity: '/tree/one', tipSha: '' }), liveTree());
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toEqual(['tip-unread']);
  });

  it('keeps a worktree row recorded with no tip even where the live tip is also unread', () => {
    const verdict = recordedWorktreeVerdict(
      branchRow({ kind: 'worktree', identity: '/tree/one', tipSha: '' }),
      liveTree({ tipSha: '' }),
    );
    expect(verdict.act).toBe(false);
    expect(verdict.refusals).toEqual(['tip-unread']);
  });
});

describe('recordOutcome', () => {
  it('answers recorded where the identity was read and the write answered', () => {
    expect(recordOutcome('/repo/.git', answered(undefined))).toBe('recorded');
  });

  it('answers no-repo-identity where the identity could not be read', () => {
    expect(recordOutcome(null, null)).toBe('no-repo-identity');
  });

  it('answers write-failed where the write did not answer', () => {
    expect(recordOutcome('/repo/.git', failed('EISDIR'))).toBe('write-failed');
  });

  it('answers write-failed where no write ran despite an identity', () => {
    expect(recordOutcome('/repo/.git', null)).toBe('write-failed');
  });
});

const snap = (overrides: Partial<ReapRecordSnapshot> = {}): ReapRecordSnapshot => ({
  repoIdentity: '/repo/.git',
  defaultBranch: 'main',
  defaultBranchSha: 'abc1234',
  at: '2026-10-28T12:00:00.000Z',
  rows: [],
  ...overrides,
});

const NOW = Date.parse('2026-10-28T12:30:00.000Z');
const CHECKS_WAIT_MS = 3600 * 1000;

describe('recordRefusal', () => {
  it('allows a record from this repo, within the staleness bound', () => {
    expect(recordRefusal(snap(), '/repo/.git', NOW, CHECKS_WAIT_MS)).toBeNull();
  });

  it('refuses a record written for a different repository', () => {
    expect(recordRefusal(snap(), '/other/.git', NOW, CHECKS_WAIT_MS)).toBe('foreign-repo');
  });

  it('refuses a record older than the staleness bound', () => {
    const tooOld = Date.parse('2026-10-28T12:00:00.000Z') + CHECKS_WAIT_MS + 1;
    expect(recordRefusal(snap(), '/repo/.git', tooOld, CHECKS_WAIT_MS)).toBe('stale');
  });

  it('refuses a record whose timestamp does not parse', () => {
    expect(recordRefusal(snap({ at: 'not-a-date' }), '/repo/.git', NOW, CHECKS_WAIT_MS)).toBe('stale');
  });
});
