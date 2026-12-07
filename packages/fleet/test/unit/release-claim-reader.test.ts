import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { PR_INDEX_VERSION } from '@plot-pm/domain';
import { gatherReadingsAndRelease } from '../../src/shared/release-claim-reader.js';

// A REPO WITH NO MATCHING BRANCH AND NO MANIFEST: `releaseClaim` answers
// `hadClaim: false` and returns before `claimReleaseShell` ever runs, so the
// only host calls in play are `prReading`'s own `prState`/`prMerged` — the
// ones `tally` is being checked against here.
const repoWithStubbedHost = (prStateBody: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-claim-reader-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  writeFileSync(
    join(dir, 'plot-host.sh'),
    `#!/usr/bin/env bash\ncase "$1" in\n  pr-state) ${prStateBody} ;;\n  pr-merged) echo not-merged; exit 0 ;;\nesac\n`,
  );
  chmodSync(join(dir, 'plot-host.sh'), 0o755);
  return dir;
};

describe('gatherReadingsAndRelease counts the host calls prReading makes', () => {
  it('adds 2 to tally when prState answers — one for prState, one for the prMerged it then asks', async () => {
    const dir = repoWithStubbedHost('echo \'{"state":"NONE"}\'; exit 0');
    try {
      const tally = { calls: 0 };
      await gatherReadingsAndRelease('feature/untracked', { repoRoot: dir, scriptDir: dir }, tally);
      expect(tally.calls).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adds 1 to tally when prState does not answer, asking prMerged nothing', async () => {
    const dir = repoWithStubbedHost('exit 1');
    try {
      const tally = { calls: 0 };
      await gatherReadingsAndRelease('feature/untracked', { repoRoot: dir, scriptDir: dir }, tally);
      expect(tally.calls).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('defaults to a no-op tally where the caller tracks none, the board\'s own callers', async () => {
    const dir = repoWithStubbedHost('echo \'{"state":"NONE"}\'; exit 0');
    try {
      const { result } = await gatherReadingsAndRelease('feature/untracked', { repoRoot: dir, scriptDir: dir });
      expect(result.released).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// A CLAIMED BRANCH: `refs/remotes/origin/<branch>` makes `listBranches(true)`
// list it, so `claimed` is true and the decision is reached. The stub
// `plot-dispatch.sh` records its arguments, so a test can tell whether the
// release ran and with which flags.
const CLAIMED = 'feature/claimed';

const repoWithClaim = (prStateBody: string, prMergedBody: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-claim-reader-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir });
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'claim');
  git('update-ref', `refs/remotes/origin/${CLAIMED}`, 'HEAD');
  writeFileSync(
    join(dir, 'plot-host.sh'),
    `#!/usr/bin/env bash\ncase "$1" in\n  pr-state) ${prStateBody} ;;\n  pr-merged) ${prMergedBody} ;;\nesac\n`,
  );
  chmodSync(join(dir, 'plot-host.sh'), 0o755);
  writeFileSync(
    join(dir, 'plot-dispatch.sh'),
    `#!/usr/bin/env bash\necho "$@" > "${join(dir, 'dispatch-ran')}"\necho "Released ${CLAIMED}."\n`,
  );
  chmodSync(join(dir, 'plot-dispatch.sh'), 0o755);
  return dir;
};

const dispatchArgs = (dir: string): string | null =>
  existsSync(join(dir, 'dispatch-ran')) ? readFileSync(join(dir, 'dispatch-ran'), 'utf8').trim() : null;

const CLOSED = 'echo \'{"state":"CLOSED","number":7}\'; exit 0';
const PARTIAL =
  "the host answered feature/claimed's pull request (#7, CLOSED) but could not say whether the branch ever merged";

describe('gatherReadingsAndRelease on a claimed branch whose PR the host partly answered', () => {
  it('refuses an OPEN PR after one host call, asking prMerged nothing and running no release', async () => {
    const dir = repoWithClaim('echo \'{"state":"OPEN","number":7}\'; exit 0', 'echo not-merged; exit 0');
    try {
      const tally = { calls: 0 };
      const { status, result } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, tally);
      expect(tally.calls).toBe(1);
      expect(status).toBe(409);
      expect(result.released).toBe(false);
      expect(result.detail).toMatch(/^pr-open: /);
      expect(dispatchArgs(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses an OPEN PR with claim-only evidence too', async () => {
    const dir = repoWithClaim('echo \'{"state":"OPEN","number":7}\'; exit 0', 'echo not-merged; exit 0');
    try {
      const { status } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, { calls: 0 }, 'claim-only');
      expect(status).toBe(409);
      expect(dispatchArgs(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a CLOSED PR whose pr-merged answers unknown, naming the partial reading in the 409 detail', async () => {
    const dir = repoWithClaim(CLOSED, 'echo unknown; exit 0');
    try {
      const tally = { calls: 0 };
      const { status, result } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, tally);
      expect(tally.calls).toBe(2);
      expect(status).toBe(409);
      expect(result.released).toBe(false);
      expect(result.detail).toBe(
        `pr-open: plot-dispatch: ${PARTIAL} — a release deletes a ref that cannot be re-created; the next attempt asks again.`,
      );
      expect(dispatchArgs(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a CLOSED PR whose pr-merged exits 1, rather than reading the host as silent', async () => {
    const dir = repoWithClaim(CLOSED, 'echo broke >&2; exit 1');
    try {
      const { status, result } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir });
      expect(status).toBe(409);
      expect(result.detail).toContain(PARTIAL);
      expect(dispatchArgs(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('releases a CLOSED PR whose pr-merged exits 1 on claim-only evidence, with --claim-only', async () => {
    const dir = repoWithClaim(CLOSED, 'echo broke >&2; exit 1');
    try {
      const { status, result } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, { calls: 0 }, 'claim-only');
      expect(status).toBe(200);
      expect(result.released).toBe(true);
      expect(dispatchArgs(dir)).toBe(`--release ${CLAIMED} --claim-only`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// THE PR INDEX, SEEDED: `PLOT_PR_INDEX_HOME` points the store at a private
// directory, and the stub host names its backend so the reader can find the
// connector's file. `pr-state` fails, so the host gives no answer.
const withIndexedClaim = async (
  rows: readonly { number: number; state: string; draft?: boolean }[],
  run: (dir: string) => Promise<void>,
  backend: 'github' | 'bitbucket' = 'github',
  file: 'github' | 'bitbucket' = backend,
) => {
  const dir = repoWithClaim('echo broke >&2; exit 1', 'echo broke >&2; exit 1');
  const home = mkdtempSync(join(tmpdir(), 'release-claim-index-'));
  const host = readFileSync(join(dir, 'plot-host.sh'), 'utf8');
  writeFileSync(join(dir, 'plot-host.sh'), host.replace('case "$1" in\n', `case "$1" in\n  backend) echo ${backend} ;;\n`));
  writeFileSync(
    join(home, `${file}.json`),
    JSON.stringify({
      v: PR_INDEX_VERSION,
      connector: file,
      watermark: null,
      complete: false,
      at: '2026-12-07T00:00:00Z',
      rows: rows.map((row) => ({ draft: false, ...row, head: CLAIMED, checks: 'none', review: '', url: '' })),
    }),
  );
  const before = process.env.PLOT_PR_INDEX_HOME;
  process.env.PLOT_PR_INDEX_HOME = home;
  try {
    await run(dir);
  } finally {
    if (before === undefined) delete process.env.PLOT_PR_INDEX_HOME;
    else process.env.PLOT_PR_INDEX_HOME = before;
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
};

describe('gatherReadingsAndRelease on claim-only evidence asks the PR index where the host did not answer', () => {
  it('refuses with the index sentence and runs no release where the index records an OPEN PR', async () => {
    await withIndexedClaim([{ number: 12, state: 'OPEN' }], async (dir) => {
      const { status, result } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, { calls: 0 }, 'claim-only');
      expect(status).toBe(409);
      expect(result.released).toBe(false);
      expect(result.detail).toBe(
        `pr-open: plot-dispatch: the PR index records ${CLAIMED}'s pull request #12 as OPEN, and the host could not be asked — an open PR is work under review; the next attempt asks again.`,
      );
      expect(dispatchArgs(dir)).toBeNull();
    });
  });

  it('releases with --claim-only where the index holds only a CLOSED row for the branch', async () => {
    await withIndexedClaim([{ number: 12, state: 'CLOSED' }], async (dir) => {
      const { status } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, { calls: 0 }, 'claim-only');
      expect(status).toBe(200);
      expect(dispatchArgs(dir)).toBe(`--release ${CLAIMED} --claim-only`);
    });
  });

  it('refuses a draft OPEN row as open, as the host path does', async () => {
    await withIndexedClaim([{ number: 14, state: 'OPEN', draft: true }], async (dir) => {
      const { status, result } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, { calls: 0 }, 'claim-only');
      expect(status).toBe(409);
      expect(result.detail).toMatch(/^pr-open: .*pull request #14 as OPEN/);
      expect(dispatchArgs(dir)).toBeNull();
    });
  });

  it('reads bitbucket.json where Git host names bitbucket, and refuses merged on a MERGED row', async () => {
    await withIndexedClaim(
      [{ number: 31, state: 'MERGED' }],
      async (dir) => {
        const { status, result } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, { calls: 0 }, 'claim-only');
        expect(status).toBe(409);
        expect(result.detail).toBe(
          `merged: plot-dispatch: the PR index records ${CLAIMED} as merged in pull request #31, and the host could not be asked — a merged branch's ref is released by plot-release-refs.sh.`,
        );
        expect(dispatchArgs(dir)).toBeNull();
      },
      'bitbucket',
    );
  });

  it('does not read another connector\'s file: a github.json row is not read under a bitbucket host', async () => {
    await withIndexedClaim(
      [{ number: 31, state: 'MERGED' }],
      async (dir) => {
        const { status } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, { calls: 0 }, 'claim-only');
        expect(status).toBe(200);
        expect(dispatchArgs(dir)).toBe(`--release ${CLAIMED} --claim-only`);
      },
      'bitbucket',
      'github',
    );
  });
});
