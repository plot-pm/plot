import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { refreshIssues, freshCacheEntry } from '../../src/server/fleet.js';
import { rmTree } from '../helpers.mjs';

// #1131: the issue poll asks the source the domain names. A declared tracker no
// connector lists is not asked at all, and an adapter that cannot be asked
// hands the board its reason.

const UNASKABLE = 'plot-host: issues are disabled for this repository';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmTree(dir);
});

/**
 * A scripts directory whose `plot-config.sh` declares `tracker` and whose
 * `plot-host.sh` records each call in `host.calls`, then exits `exitCode`
 * with `stderr`.
 */
function scripts(tracker: string, exitCode: number, stderr = ''): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-issue-source-'));
  dirs.push(dir);
  const write = (name: string, body: string) => {
    fs.writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}`);
    fs.chmodSync(path.join(dir, name), 0o755);
  };
  // Single-quoted for bash: the reason carries backticks, which double quotes
  // would run as a command substitution.
  const quoted = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;
  // An empty plan directory, so the success path answers rather than failing
  // on plans it cannot read.
  fs.mkdirSync(path.join(dir, 'docs', 'plans'), { recursive: true });
  write('plot-config.sh', `if [ "$2" = Tracker ]; then printf '%s\\n' ${JSON.stringify(tracker)}; else printf '%s\\n' "$3"; fi\n`);
  write('plot-host.sh', `printf '%s\\n' "$*" >> ${JSON.stringify(path.join(dir, 'host.calls'))}\nprintf '%s\\n' ${quoted(stderr)} >&2\nexit ${exitCode}\n`);
  write('plot-plan-meta.sh', 'exit 0\n');
  return dir;
}

/** The `issue-list` calls only: the tracker's `spend-rate` read is a separate, local question. */
const hostCalls = (dir: string): string[] => {
  const file = path.join(dir, 'host.calls');
  return fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').trim().split('\n').filter((call) => call.startsWith('issue-list'))
    : [];
};

describe('the issue poll asks the source the domain names', () => {
  it('asks nobody for a declared tracker no connector lists, and says why', async () => {
    const dir = scripts('linear https://linear.app/acme', 0);
    const entry = freshCacheEntry();
    entry.backend = 'bitbucket';

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    expect(hostCalls(dir)).toEqual([]);
    expect(entry.issueAnswer).toBe('unsupported');
    expect(entry.issueError).toBeNull();
    expect(entry.issueAbsence).toBe(
      'Open issues are not listed: no connector lists issues from the declared tracker `linear`, and the git host is not asked in its place',
    );
  });

  it('asks nobody for a Bitbucket repository with no tracker, and names the `Tracker` key', async () => {
    const dir = scripts('', 0);
    const entry = freshCacheEntry();
    entry.backend = 'bitbucket';

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    expect(hostCalls(dir)).toEqual([]);
    expect(entry.issueAnswer).toBe('unsupported');
    expect(entry.issueError).toBeNull();
    expect(entry.issueAbsence).toBe(
      'Open issues are not listed: the git host `bitbucket` has no issue list to read; declare the issue tracker with the `Tracker` config key',
    );
  });

  // `Tracker: plot` says the repository keeps no external tracker. On a git host with no issue list nothing exists to
  // read: the poll records the absence as `no-tracker`, so the board does not report a read that never happened.
  it('records `no-tracker` for `Tracker: plot` on a Bitbucket repository, and asks nobody', async () => {
    const dir = scripts('plot', 0);
    const entry = freshCacheEntry();
    entry.backend = 'bitbucket';

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    expect(hostCalls(dir)).toEqual([]);
    expect(entry.issueAnswer).toBe('unsupported');
    expect(entry.issueError).toBeNull();
    expect(entry.issueAbsenceKind).toBe('no-tracker');
    expect(entry.issueAbsence).toContain('the git host `bitbucket` has no issue list to read');
  });

  it('asks the git host for `Tracker: plot` on GitHub, and records no absence', async () => {
    const dir = scripts('plot', 0);
    const entry = freshCacheEntry();
    entry.backend = 'github';

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    expect(hostCalls(dir)[0]).toBe('issue-list --paged --limit 1000');
    expect(entry.issueAnswer).toBe('answered');
    expect(entry.issueAbsence).toBeNull();
    expect(entry.issueAbsenceKind).toBeNull();
    expect(entry.issueAbsenceKind).toBeNull();
  });

  it('records `not-listed`, not `no-tracker`, for a declared tracker no connector lists', async () => {
    const dir = scripts('linear https://linear.app/acme', 0);
    const entry = freshCacheEntry();
    entry.backend = 'bitbucket';

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    expect(entry.issueAnswer).toBe('unsupported');
    expect(entry.issueAbsenceKind).toBe('not-listed');
  });

  it('records `not-listed` for a Bitbucket repository that declared no tracker at all', async () => {
    const dir = scripts('', 0);
    const entry = freshCacheEntry();
    entry.backend = 'bitbucket';

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    expect(entry.issueAbsenceKind).toBe('not-listed');
  });

  it('records `not-listed` where the host adapter cannot be asked (exit 4), and keeps the failure a failure', async () => {
    const unaskable = freshCacheEntry();
    unaskable.backend = 'github';
    const dir = scripts('', 4, UNASKABLE);
    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, unaskable);
    expect(unaskable.issueAnswer).toBe('unsupported');
    expect(unaskable.issueAbsenceKind).toBe('not-listed');

    // A declared Jira tracker whose read fails is a failed read, and it carries no absence kind.
    const failing = freshCacheEntry();
    failing.backend = 'bitbucket';
    const broken = scripts('jira https://acme.atlassian.net', 1, 'plot-host: the tracker did not answer');
    await refreshIssues({ repoRoot: broken, scriptsDir: broken }, failing);
    expect(failing.issueAnswer).toBe('failed');
    expect(failing.issueAbsence).toBeNull();
    expect(failing.issueAbsenceKind).toBeNull();
  });

  it('keeps the adapter’s reason where the git host cannot be asked (exit 4)', async () => {
    const dir = scripts('', 4, UNASKABLE);
    const entry = freshCacheEntry();
    entry.backend = 'github';

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    expect(hostCalls(dir)).toEqual(['issue-list --paged --limit 1000']);
    expect(entry.issueAnswer).toBe('unsupported');
    expect(entry.issueError).toBeNull();
    expect(entry.issueAbsence).toBe('Open issues are not listed: issues are disabled for this repository');
    expect(entry.issueAbsence).not.toMatch(/could not be read/);
  });

  it('asks the adapter where Jira is declared, and clears an earlier absence', async () => {
    const dir = scripts('jira https://acme.atlassian.net', 0);
    const entry = freshCacheEntry();
    entry.backend = 'bitbucket';
    entry.issueAbsence = 'Open issues are not listed: stale';
    entry.issueAbsenceKind = 'no-tracker';

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    expect(hostCalls(dir)).toEqual([
      'issue-list --paged --limit 1000',
      expect.stringMatching(/^issue-list --state closed --since \S+ --limit 1000$/),
    ]);
    expect(entry.issueAnswer).toBe('answered');
    expect(entry.issueAbsence).toBeNull();
  });
});

describe('the no-fleet issue read keeps its own gate in memory', () => {
  it('stamps the connector, requests and next due time, and writes no file under .plot/state', async () => {
    const dir = scripts('', 0);
    const entry = freshCacheEntry();
    const before = Date.now();

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    // `entry.backend` was never resolved (null), so the connector this read
    // names is '' — unresolved, not a guessed 'github'.
    expect(entry.issueConnector).toBe('');
    // One open page and one closed page.
    expect(entry.issueRequests).toBe(2);
    expect(entry.issueBackoffUntil).toBeNull();
    expect(entry.issueNextIsBackoff).toBe(false);
    expect(entry.issueNextAt).toBeGreaterThanOrEqual(before + 240_000);
    expect(fs.existsSync(path.join(dir, '.plot'))).toBe(false);
  });

  it('records a rate limit as the issue gate backoff', async () => {
    const dir = scripts('', 1, 'API rate limit exceeded. Please wait 300 seconds before retrying.');
    const entry = freshCacheEntry();
    const before = Date.now();

    await refreshIssues({ repoRoot: dir, scriptsDir: dir }, entry);

    expect(entry.issueAnswer).toBe('failed');
    expect(entry.issueNextIsBackoff).toBe(true);
    expect(entry.issueBackoffUntil).toBeGreaterThanOrEqual(before + 300_000);
    expect(entry.issueNextAt).toBe(entry.issueBackoffUntil);
  });
});
