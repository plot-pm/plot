// `briefReading` reads every asker's log for the ask, and the recorded exit
// for a failure — never a process.
//
// THE DEFECT THIS COVERS: since `aa1f36296` ("a dispatch names the act it
// started", 2026-09-29) the dispatch controller writes a slice's brief through
// the implement route with `--brief-only`, logging to
// `.worktrees/plot-implement-<plan-slug>.log`. `briefAskLogPaths` named only
// the two older askers, so every brief a dispatch asked for since that date
// read as "nobody has taken it". See docs/plans/2026-10-04-a-brief-the-fleet-
// writes-shows-as-asked.md.
//
// THE ASKER-LIST TEST RUNS EACH ASKER'S OWN PATH FUNCTION, not three strings
// copied by hand — a test that lists its own paths would keep passing when a
// fourth asker logs elsewhere, which is exactly the defect measured above.
import { afterEach, describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  briefAskLogPaths, briefReading, DISPATCH_SCRIPT_ASK_LOG,
} from '../../src/server/brief-ask-log.ts';
import { askForBriefLogPath } from '../../src/server/brief-ask.ts';
import { writeBriefSpent } from '@plot-pm/fleet/shared/brief-spent';
import { markBoardRun } from '../../src/server/board-run.ts';
import {
  implementBranchRecordPath, implementBranchStatePath, implementLogPath, implementStatePath,
} from '../../src/server/implement.ts';
import { rmTree } from '../helpers.mjs';

const BRANCH = 'bug/a-brief-the-fleet-writes-shows-as-asked';
const BRANCH_SLUG = 'a-brief-the-fleet-writes-shows-as-asked';
const PLAN_SLUG = 'a-brief-the-fleet-writes-shows-as-asked';

/** The two halves of one `briefReading`, named for the row fields they fill. */
const briefAskedAt = (root: string, branch: string, planSlug: string): number | null =>
  briefReading(root, branch, planSlug).askedAt;
const briefFailed = (root: string, branch: string, planSlug: string): string | null =>
  briefReading(root, branch, planSlug).failed;

const made: string[] = [];
afterEach(() => {
  while (made.length) {
    const dir = made.pop();
    if (dir) rmTree(dir);
  }
});

/** A repo root under a fresh tmpdir; agent logs live beside it, in its parent. */
const repo = (): string => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-brief-ask-log-'));
  made.push(parent);
  const dir = path.join(parent, 'repo');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const write = (file: string, content = ''): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};

/** Sets a file's mtime to `ms` epoch milliseconds. */
const touchAt = (file: string, ms: number): void => {
  fs.utimesSync(file, ms / 1000, ms / 1000);
};

describe('briefAskLogPaths names every asker, by its own path function', () => {
  it('covers the dispatch script, the board asker, and the implement route', () => {
    const root = repo();
    const paths = briefAskLogPaths(root, BRANCH, PLAN_SLUG);

    expect(paths).toContain(DISPATCH_SCRIPT_ASK_LOG(BRANCH_SLUG));
    expect(paths).toContain(path.relative(root, askForBriefLogPath(root, PLAN_SLUG, BRANCH)));
    expect(paths).toContain(path.relative(root, implementLogPath(root, PLAN_SLUG)));
    expect(paths).toHaveLength(3);
  });

  it('pins the dispatch script constant to the script\'s own line', () => {
    // A shell string a test cannot import, so the literal path is captured from
    // the script's `log="$repo_root/..."` assignment, its slug expression is
    // replaced with a placeholder, and the result is compared with the constant.
    const scriptPath = path.resolve(__dirname, '../../../../skills/plot/scripts/plot-dispatch.sh');
    const script = fs.readFileSync(scriptPath, 'utf8');
    const match = /^\s*log="\$repo_root\/(\.plot\/brief-.*\.log)"$/m.exec(script);
    expect(match).not.toBeNull();

    const literal = match![1].replace(`$(printf '%s' "\${branch##*/}")`, 'SLUG');
    expect(literal).toBe(DISPATCH_SCRIPT_ASK_LOG('SLUG'));
  });
});

describe('briefAskedAt reads the implement route\'s log beside the other two', () => {
  it('returns the implement log\'s mtime while its run is unfinished — no state file', () => {
    const root = repo();
    write(implementLogPath(root, PLAN_SLUG));
    const at = briefAskedAt(root, BRANCH, PLAN_SLUG);
    expect(at).not.toBeNull();
    expect(at).toBe(fs.statSync(implementLogPath(root, PLAN_SLUG)).mtimeMs);
  });

  it('returns the implement log\'s mtime when its run recorded a failure', () => {
    const root = repo();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), '1');
    expect(briefAskedAt(root, BRANCH, PLAN_SLUG)).toBe(fs.statSync(implementLogPath(root, PLAN_SLUG)).mtimeMs);
  });

  it('is null when the implement run recorded 0 and the brief is still missing', () => {
    // The implement log is per PLAN and a `--brief-only` run writes ONE
    // branch's brief: a finished run is not an ask for a sibling slice.
    const root = repo();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), '0');
    expect(briefAskedAt(root, BRANCH, PLAN_SLUG)).toBeNull();
    expect(briefAskedAt(root, 'feature/a-sibling-slice', PLAN_SLUG)).toBeNull();
  });

  it('reports the earliest of several asks', () => {
    const root = repo();
    write(path.join(root, DISPATCH_SCRIPT_ASK_LOG(BRANCH_SLUG)));
    const early = fs.statSync(path.join(root, DISPATCH_SCRIPT_ASK_LOG(BRANCH_SLUG))).mtimeMs;
    // Backdate the dispatch script's log so it is unambiguously earliest,
    // rather than relying on two writes in the same millisecond to order
    // themselves.
    fs.utimesSync(path.join(root, DISPATCH_SCRIPT_ASK_LOG(BRANCH_SLUG)), early / 1000 - 10, early / 1000 - 10);
    write(implementLogPath(root, PLAN_SLUG));

    const at = briefAskedAt(root, BRANCH, PLAN_SLUG);
    expect(at).toBe(fs.statSync(path.join(root, DISPATCH_SCRIPT_ASK_LOG(BRANCH_SLUG))).mtimeMs);
  });

  it('a stale failure does not set the age once another asker re-asked', () => {
    // Day 1: the implement run failed. Day 3: the dispatch script asked again.
    // The row reads the day-3 ask, not "asked 2d ago", and no failure.
    const root = repo();
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), '1');
    touchAt(implementLogPath(root, PLAN_SLUG), now - 2 * day);
    touchAt(implementStatePath(root, PLAN_SLUG), now - 2 * day);
    const dispatchLog = path.join(root, DISPATCH_SCRIPT_ASK_LOG(BRANCH_SLUG));
    write(dispatchLog);
    touchAt(dispatchLog, now);

    const reading = briefReading(root, BRANCH, PLAN_SLUG);
    expect(reading.askedAt).toBe(fs.statSync(dispatchLog).mtimeMs);
    expect(reading.failed).toBeNull();
  });

  it('answers null where none of the three askers left a log', () => {
    const root = repo();
    expect(briefAskedAt(root, BRANCH, PLAN_SLUG)).toBeNull();
  });
});

describe('briefFailed reads the recorded exit, never a process', () => {
  it('holds the log path for a non-zero recorded exit', () => {
    const root = repo();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), '1');

    expect(briefFailed(root, BRANCH, PLAN_SLUG)).toBe(path.relative(root, implementLogPath(root, PLAN_SLUG)));
  });

  it('is null for a running run — a log with no state file', () => {
    const root = repo();
    write(implementLogPath(root, PLAN_SLUG));

    expect(briefFailed(root, BRANCH, PLAN_SLUG)).toBeNull();
  });

  it('is null for a recorded exit of 0', () => {
    const root = repo();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), '0');

    expect(briefFailed(root, BRANCH, PLAN_SLUG)).toBeNull();
  });

  it('is null where no run ever happened', () => {
    const root = repo();
    expect(briefFailed(root, BRANCH, PLAN_SLUG)).toBeNull();
  });

  it('is null for an old failure when the dispatch script\'s log is newer', () => {
    const root = repo();
    const now = Date.now();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), '1');
    touchAt(implementLogPath(root, PLAN_SLUG), now - 200_000);
    touchAt(implementStatePath(root, PLAN_SLUG), now - 100_000);
    const dispatchLog = path.join(root, DISPATCH_SCRIPT_ASK_LOG(BRANCH_SLUG));
    write(dispatchLog);
    touchAt(dispatchLog, now);

    expect(briefFailed(root, BRANCH, PLAN_SLUG)).toBeNull();
  });

  it('is null for an old failure when the board asker\'s log is newer', () => {
    const root = repo();
    const now = Date.now();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), '1');
    touchAt(implementStatePath(root, PLAN_SLUG), now - 100_000);
    write(askForBriefLogPath(root, PLAN_SLUG, BRANCH));
    touchAt(askForBriefLogPath(root, PLAN_SLUG, BRANCH), now);

    expect(briefFailed(root, BRANCH, PLAN_SLUG)).toBeNull();
  });

  it('still reports the failure when the other askers\' logs are older than it', () => {
    // Compared against the LATEST other ask, not the earliest: an old dispatch
    // log does not hide a failure recorded after it.
    const root = repo();
    const now = Date.now();
    const dispatchLog = path.join(root, DISPATCH_SCRIPT_ASK_LOG(BRANCH_SLUG));
    write(dispatchLog);
    touchAt(dispatchLog, now - 300_000);
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), '1');
    touchAt(implementStatePath(root, PLAN_SLUG), now);

    expect(briefFailed(root, BRANCH, PLAN_SLUG)).toBe(path.relative(root, implementLogPath(root, PLAN_SLUG)));
  });
});

describe('a writer given a branch is attributed to that branch only', () => {
  const FIRST = 'feature/the-first-slice';
  const SECOND = 'feature/the-second-slice';

  /** A run that was given FIRST: its record, its log, and its own state. */
  const runGiven = (root: string, state: string): void => {
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), state);
    write(implementBranchRecordPath(root, PLAN_SLUG), FIRST);
    write(implementBranchStatePath(root, PLAN_SLUG, FIRST), state);
  };
  /** A pid that is alive and is not this process: the one that started this test run. */
  const livePid = process.ppid;
  /** A pid that belonged to a process that has ended. */
  const deadPid = (): number => spawnSync(process.execPath, ['-e', '']).pid;

  it('reads a running writer for the first branch and no ask for its sibling', () => {
    const root = repo();
    runGiven(root, `running ${livePid}`);

    expect(briefReading(root, FIRST, PLAN_SLUG).askedAt).not.toBeNull();
    expect(briefReading(root, FIRST, PLAN_SLUG).writing).toBe(true);
    expect(briefReading(root, SECOND, PLAN_SLUG)).toEqual({ askedAt: null, failed: null, writing: false, spent: null });
  });

  it('reads a running writer held by this board as running', () => {
    const root = repo();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementBranchRecordPath(root, PLAN_SLUG), FIRST);
    markBoardRun(implementBranchStatePath(root, PLAN_SLUG, FIRST), implementLogPath(root, PLAN_SLUG));

    expect(briefReading(root, FIRST, PLAN_SLUG).askedAt).not.toBeNull();
    expect(briefReading(root, FIRST, PLAN_SLUG).failed).toBeNull();
    expect(briefReading(root, FIRST, PLAN_SLUG).writing).toBe(true);
    expect(briefReading(root, SECOND, PLAN_SLUG)).toEqual({ askedAt: null, failed: null, writing: false, spent: null });
  });

  it('reads a run that named no branch as an ask on every brief-less sibling, never as writing', () => {
    const root = repo();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementStatePath(root, PLAN_SLUG), `running ${livePid}`);

    expect(briefReading(root, FIRST, PLAN_SLUG).askedAt).not.toBeNull();
    expect(briefReading(root, FIRST, PLAN_SLUG).writing).toBe(false);
    expect(briefReading(root, SECOND, PLAN_SLUG).askedAt).not.toBeNull();
    expect(briefReading(root, SECOND, PLAN_SLUG).writing).toBe(false);
  });

  it('reads `running <pid>` with a dead pid as failed, for that branch only', () => {
    const root = repo();
    runGiven(root, `running ${deadPid()}`);

    expect(briefReading(root, FIRST, PLAN_SLUG).failed).toBe(path.relative(root, implementLogPath(root, PLAN_SLUG)));
    expect(briefReading(root, FIRST, PLAN_SLUG).writing).toBe(false);
    expect(briefReading(root, SECOND, PLAN_SLUG)).toEqual({ askedAt: null, failed: null, writing: false, spent: null });
  });

  it('reads a recorded exit of 0 as no ask for any branch', () => {
    const root = repo();
    runGiven(root, '0');

    expect(briefReading(root, FIRST, PLAN_SLUG)).toEqual({ askedAt: null, failed: null, writing: false, spent: null });
    expect(briefReading(root, SECOND, PLAN_SLUG)).toEqual({ askedAt: null, failed: null, writing: false, spent: null });
  });

  it('keeps the first branch\'s failure after a later run briefed its sibling', () => {
    const root = repo();
    runGiven(root, '1');
    write(implementBranchRecordPath(root, PLAN_SLUG), SECOND);
    write(implementStatePath(root, PLAN_SLUG), '0');

    expect(briefReading(root, FIRST, PLAN_SLUG).failed).toBe(path.relative(root, implementLogPath(root, PLAN_SLUG)));
    expect(briefReading(root, SECOND, PLAN_SLUG).failed).toBeNull();
  });
});

describe('spent reads fleetd\'s spent file for the branch', () => {
  it('reads a spent file as spent, with its end count and a repository-relative log', () => {
    const root = repo();
    const log = askForBriefLogPath(root, PLAN_SLUG, BRANCH);
    writeBriefSpent(root, { branch: BRANCH, slug: PLAN_SLUG, ends: 2, log });
    expect(briefReading(root, BRANCH, PLAN_SLUG).spent).toEqual({ ends: 2, log: path.relative(root, log) });
  });

  it('is null where no spent file exists', () => {
    const root = repo();
    expect(briefReading(root, BRANCH, PLAN_SLUG).spent).toBeNull();
  });

  it('is null where the file names another branch', () => {
    const root = repo();
    writeBriefSpent(root, { branch: 'feature/a-brief-the-fleet-writes-shows-as-asked', slug: PLAN_SLUG, ends: 2, log: '' });
    expect(briefReading(root, BRANCH, PLAN_SLUG).spent).toBeNull();
  });
});

describe('the board asker keeps one log per branch', () => {
  const B = 'feature/the-second-slice';
  const C = 'feature/the-third-slice';

  it('reads no ask for a sibling whose brief the board did not ask for', () => {
    const root = repo();
    write(askForBriefLogPath(root, PLAN_SLUG, B));

    expect(briefReading(root, B, PLAN_SLUG).askedAt).not.toBeNull();
    expect(briefReading(root, C, PLAN_SLUG).askedAt).toBeNull();
  });

  it('keeps a failure of one branch when its sibling is asked later', () => {
    const root = repo();
    const now = Date.now();
    write(implementLogPath(root, PLAN_SLUG));
    write(implementBranchRecordPath(root, PLAN_SLUG), B);
    write(implementBranchStatePath(root, PLAN_SLUG, B), '1');
    touchAt(implementLogPath(root, PLAN_SLUG), now - 60_000);
    touchAt(implementBranchStatePath(root, PLAN_SLUG, B), now - 60_000);
    write(askForBriefLogPath(root, PLAN_SLUG, C));
    touchAt(askForBriefLogPath(root, PLAN_SLUG, C), now);

    expect(briefReading(root, B, PLAN_SLUG).failed).toBe(path.relative(root, implementLogPath(root, PLAN_SLUG)));
    expect(briefReading(root, C, PLAN_SLUG).askedAt).toBe(fs.statSync(askForBriefLogPath(root, PLAN_SLUG, C)).mtimeMs);
  });

  it('keeps two logs and two state files for branches with the same last segment', () => {
    const root = repo();
    expect(askForBriefLogPath(root, PLAN_SLUG, 'feature/x')).not.toBe(askForBriefLogPath(root, PLAN_SLUG, 'bug/x'));
    expect(implementBranchStatePath(root, PLAN_SLUG, 'feature/x')).not.toBe(implementBranchStatePath(root, PLAN_SLUG, 'bug/x'));
    write(askForBriefLogPath(root, PLAN_SLUG, 'feature/x'));

    expect(briefReading(root, 'feature/x', PLAN_SLUG).askedAt).not.toBeNull();
    expect(briefReading(root, 'bug/x', PLAN_SLUG).askedAt).toBeNull();
  });
});

describe('the reading ends when the brief lands', () => {
  const FIRST = 'feature/the-first-slice';
  const NONE = { askedAt: null, failed: null, writing: false, spent: null };
  const deadPid = (): number => spawnSync(process.execPath, ['-e', '']).pid;
  const runGiven = (root: string, state: string): void => {
    write(implementLogPath(root, PLAN_SLUG));
    write(implementBranchRecordPath(root, PLAN_SLUG), FIRST);
    write(implementBranchStatePath(root, PLAN_SLUG, FIRST), state);
  };

  it('reads nothing for a present brief whose writer recorded `running` and died', () => {
    const root = repo();
    runGiven(root, `running ${deadPid()}`);

    expect(briefReading(root, FIRST, PLAN_SLUG, () => true)).toEqual(NONE);
    expect(briefReading(root, FIRST, PLAN_SLUG, () => false).failed).not.toBeNull();
  });

  it('reads nothing for a present brief whose writer recorded 1', () => {
    const root = repo();
    runGiven(root, '1');

    expect(briefReading(root, FIRST, PLAN_SLUG, () => true)).toEqual(NONE);
  });

  it('keeps the reading where the brief was not read', () => {
    const root = repo();
    runGiven(root, '1');

    expect(briefReading(root, FIRST, PLAN_SLUG, () => null).failed).not.toBeNull();
  });

  it('reads no brief for a branch with no ask', () => {
    const root = repo();
    let asked = 0;
    briefReading(root, FIRST, PLAN_SLUG, () => {
      asked += 1;
      return true;
    });

    expect(asked).toBe(0);
  });
});
