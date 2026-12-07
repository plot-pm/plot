import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { PR_INDEX_VERSION, encodePrIndex, type PrIndex } from '@plot-pm/domain/entities/pr-index';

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

// THE PR INDEX ON THE CLAIM-ONLY PATH: `PLOT_PR_INDEX_HOME` names the store's
// directory, and `plot-host.sh backend` names the file the reader opens.
describe('gatherReadingsAndRelease reads the PR index where claim-only evidence meets a silent host', () => {
  const OPEN_SENTENCE =
    "pr-open: plot-dispatch: the PR index records feature/claimed's pull request #12 as OPEN, and the host could not be asked — a release deletes a ref that cannot be re-created; the next attempt asks again.";
  const savedHome = process.env.PLOT_PR_INDEX_HOME;

  const withIndex = async (
    backend: 'github' | 'bitbucket',
    storeText: string | null,
    run: (dir: string) => Promise<void>,
  ) => {
    const dir = repoWithClaim('echo broke >&2; exit 1', 'echo not-merged; exit 0');
    writeFileSync(
      join(dir, 'plot-host.sh'),
      `#!/usr/bin/env bash\ncase "$1" in\n  backend) echo ${backend} ;;\n  pr-state) echo broke >&2; exit 1 ;;\n  pr-merged) echo not-merged ;;\nesac\n`,
    );
    const home = join(dir, 'pr-index');
    mkdirSync(home);
    if (storeText !== null) writeFileSync(join(home, `${backend}.json`), storeText);
    process.env.PLOT_PR_INDEX_HOME = home;
    try {
      await run(dir);
    } finally {
      if (savedHome === undefined) delete process.env.PLOT_PR_INDEX_HOME;
      else process.env.PLOT_PR_INDEX_HOME = savedHome;
      rmSync(dir, { recursive: true, force: true });
    }
  };

  const store = (backend: string, state: string): string =>
    encodePrIndex({
      v: PR_INDEX_VERSION,
      connector: backend,
      watermark: '2026-12-07T10:00:00Z',
      complete: true,
      at: '2026-12-07T10:00:00Z',
      wholeAt: '2026-12-07T10:00:00Z',
      rows: [{ number: 12, head: CLAIMED, state, draft: false, checks: 'none', review: '', url: '' }],
    } as PrIndex);

  for (const backend of ['github', 'bitbucket'] as const) {
    it(`refuses with the index sentence for an OPEN row in ${backend}.json, running no release`, async () => {
      await withIndex(backend, store(backend, 'OPEN'), async (dir) => {
        const { status, result } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, { calls: 0 }, 'claim-only');
        expect(status).toBe(409);
        expect(result.released).toBe(false);
        expect(result.detail).toBe(OPEN_SENTENCE);
        expect(dispatchArgs(dir)).toBeNull();
      });
    });
  }

  it('releases with --claim-only where the store does not parse', async () => {
    await withIndex('github', '{ not json', async (dir) => {
      const { status } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir }, { calls: 0 }, 'claim-only');
      expect(status).toBe(200);
      expect(dispatchArgs(dir)).toBe(`--release ${CLAIMED} --claim-only`);
    });
  });

  it('reads no index where the local evidence is unknown, refusing as the host silence does', async () => {
    await withIndex('github', store('github', 'OPEN'), async (dir) => {
      const { status, result } = await gatherReadingsAndRelease(CLAIMED, { repoRoot: dir, scriptDir: dir });
      expect(status).toBe(409);
      expect(result.detail).toMatch(/could not ask the host/);
    });
  });
});
