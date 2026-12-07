import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { additionsOf, authorsOf, commitSubjectsOf, firstParentCommitsOf, mergesOf, refsGit, stagedEntriesOf, stagedPathsOf } from '../src/adapters/refs/refs-git.js';
import { runBytes, runProcess, asText } from '../src/adapters/run-script.js';
import { commitsAhead } from '../src/workflows/state-sync.js';

/**
 * The git adapter against a REAL repository, because that is the only thing it
 * can be asserted against.
 *
 * A mock of `git` would assert that this file passes the arguments a mock was
 * written to expect, which is a tautology — the questions here are single `git`
 * invocations, so the implementation IS the argument list. What can go wrong is
 * a wrong flag, a format string that strips the wrong number of path
 * components, or an exit code read as the wrong answer, and every one of those
 * survives a mock and fails against git.
 *
 * The repository is tiny and local: no network, no remote, one commit per
 * branch. `git init` plus two commits runs in well under a second.
 */
const git = (cwd: string, args: readonly string[]): void => {
  execFileSync('git', [...args], { cwd, stdio: 'ignore' });
};

let repo = '';

beforeAll(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-git-'));
  git(repo, ['init', '--quiet', '--initial-branch=main']);
  git(repo, ['config', 'user.email', 'test@example.com']);
  git(repo, ['config', 'user.name', 'Test']);
  fs.mkdirSync(path.join(repo, 'docs/plans'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'docs/plans/a.md'), '# a plan\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '--quiet', '-m', 'first']);

  // A branch that is an ancestor of main (merged) and one that is not.
  git(repo, ['branch', 'feature/merged']);
  git(repo, ['checkout', '--quiet', '-b', 'feature/ahead']);
  fs.writeFileSync(path.join(repo, 'docs/plans/b.md'), '# b plan\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '--quiet', '-m', 'second']);
  git(repo, ['checkout', '--quiet', 'main']);

  // `origin` pointing at itself: the adapter asks about `origin/<main>`, and a
  // self-remote gives it real remote refs with no network.
  git(repo, ['remote', 'add', 'origin', repo]);
  git(repo, ['fetch', '--quiet', 'origin']);
});

afterAll(() => {
  if (repo) fs.rmSync(repo, { recursive: true, force: true });
});

const refs = () => refsGit({ repoRoot: repo, scriptDir: path.join(repo, 'scripts') });

describe('refsGit: the branch and ref readings', () => {
  it('reports the default branch', async () => {
    const answer = await refs().defaultBranch();
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.value).toBe('main');
  });

  it('reports the checked-out branch', async () => {
    const expected = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repo }).toString().trim();
    const answer = await refs().currentBranch();
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.value).toBe(expected);
  });

  it('lists local branches without HEAD', async () => {
    const answer = await refs().listBranches(false);
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.value).toContain('main');
    expect(answer.value).toContain('feature/ahead');
    // HEAD is filtered: it is a symbolic ref, not a branch, and a caller
    // dispatching work would treat it as one.
    expect(answer.value).not.toContain('HEAD');
  });

  it('lists remote branches with the origin/ prefix stripped', async () => {
    const answer = await refs().listBranches(true);
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    // `strip=3` is what removes `refs/remotes/origin/`; a wrong count leaves
    // `origin/main` or bare `main` where the other was meant.
    expect(answer.value).toContain('main');
    expect(answer.value.every((b) => !b.startsWith('origin/'))).toBe(true);
  });

  it('resolves a ref to a sha, and refuses one that does not exist', async () => {
    const hit = await refs().resolve('main');
    expect(hit.ok).toBe(true);
    if (hit.ok) expect(hit.value).toMatch(/^[0-9a-f]{40}$/);
    expect((await refs().resolve('refs/heads/no-such-branch')).ok).toBe(false);
  });

  it('reads the merge base of two diverged branches, and refuses a revision that does not resolve', async () => {
    const main = await refs().resolve('main');
    expect(main.ok).toBe(true);
    const hit = await refs().mergeBase('main', 'feature/ahead');
    expect(hit.ok).toBe(true);
    // main and feature/ahead share main's own tip: feature/ahead was branched
    // from it with no further commit on main since.
    if (hit.ok && main.ok) expect(hit.value).toBe(main.value);
    expect((await refs().mergeBase('main', 'refs/heads/no-such-branch')).ok).toBe(false);
  });
});

describe('refsGit: merge status reads the exit code, and three answers stay apart', () => {
  it('reads an ancestor as merged', async () => {
    const answer = await refs().isMergedByAncestry('feature/merged');
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.value).toBe('merged');
  });

  it('reads a branch ahead of main as not-merged', async () => {
    const answer = await refs().isMergedByAncestry('feature/ahead');
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.value).toBe('not-merged');
  });

  it('reads a branch it cannot resolve as unknown, not as not-merged', async () => {
    // exit 0 is merged, exit 1 is not-merged, and ANY other code is unknown.
    // Collapsing the third into the second would report a claim about a branch
    // git could not even name.
    const answer = await refs().isMergedByAncestry('no-such-branch');
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.value).toBe('unknown');
  });
});

describe('refsGit: remoteHead — a hand-over reads the last-fetched ref, not the network', () => {
  it('answers present for a branch the last fetch recorded under origin', async () => {
    const answer = await refs().remoteHead('feature/ahead');
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.value).toBe('present');
  });

  it('answers absent for a branch the last fetch did not record', async () => {
    const answer = await refs().remoteHead('no-such-branch');
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.value).toBe('absent');
  });

  it('answers absent for a local branch with no remote-tracking ref', async () => {
    // A local `refs/heads/<branch>` is not the remote's ref: the read names
    // `refs/remotes/origin/<branch>` in full, so a short-name match cannot
    // answer for it.
    git(repo, ['branch', 'local/only']);
    try {
      const answer = await refs().remoteHead('local/only');
      expect(answer.ok).toBe(true);
      if (answer.ok) expect(answer.value).toBe('absent');
    } finally {
      git(repo, ['branch', '-D', 'local/only']);
    }
  });

  it('answers unknown where git fails outside a repository', async () => {
    // Exit 128, not 1: a failure a hand-over must not read as "the ref is gone".
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-git-no-repo-'));
    try {
      const answer = await refsGit({
        repoRoot: outside,
        scriptDir: path.join(outside, 'scripts'),
      }).remoteHead('main');
      expect(answer.ok).toBe(true);
      if (answer.ok) expect(answer.value).toBe('unknown');
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('answers unknown where git cannot start, not absent', async () => {
    // A process that cannot start reports exit 1, the same code `--verify
    // --quiet` gives a missing ref; the second reading tells them apart.
    const gone = path.join(os.tmpdir(), 'plot-refs-git-missing-dir-does-not-exist');
    const answer = await refsGit({ repoRoot: gone, scriptDir: path.join(gone, 'scripts') })
      .remoteHead('main');
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.value).toBe('unknown');
  });
});

describe('refsGit: the tree and file readings the board renders from', () => {
  it('lists the blobs under a directory at a ref', async () => {
    const answer = await refs().listBlobs('origin/main', 'docs/plans/');
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.value.map((b) => b.path)).toEqual(['docs/plans/a.md']);
    expect(answer.value[0]?.mode).toBe('100644');
    expect(answer.value[0]?.sha).toMatch(/^[0-9a-f]{40}$/);
  });

  it('reads a blob body by sha', async () => {
    const listed = await refs().listBlobs('origin/main', 'docs/plans/');
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const sha = listed.value[0]?.sha ?? '';
    const read = await refs().readBlobs([sha]);
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.value.get(sha)).toBe('# a plan\n');
  });

  it('answers an empty map for no shas without asking git', async () => {
    const read = await refs().readBlobs([]);
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.value.size).toBe(0);
  });

  it('shows a file at a ref', async () => {
    const shown = await refs().showFile('origin/main', 'docs/plans/a.md');
    expect(shown.ok).toBe(true);
    if (shown.ok) expect(shown.value).toBe('# a plan\n');
  });

  it('reports the files a branch changed against the default branch', async () => {
    const changed = await refs().changedFiles('feature/ahead');
    expect(changed.ok).toBe(true);
    if (changed.ok) expect(changed.value).toContain('docs/plans/b.md');
  });

  it('reports the files a branch changed against a named default branch', async () => {
    const changed = await refs().changedFiles('feature/ahead', 'main');
    expect(changed.ok).toBe(true);
    if (changed.ok) expect(changed.value).toContain('docs/plans/b.md');
  });

  it('names the repository root', async () => {
    const root = await refs().repoRoot();
    expect(root.ok).toBe(true);
    // macOS reports /private/var for /var, so compare the resolved paths.
    if (root.ok) expect(fs.realpathSync(root.value)).toBe(fs.realpathSync(repo));
  });

  it('counts how far the checkout sits behind a ref', async () => {
    const behind = await refs().countBehind('origin/main');
    expect(behind.ok).toBe(true);
    if (behind.ok) expect(behind.value).toBe(0);
  });

  it('reports branch tips for a pattern', async () => {
    const tips = await refs().branchTips(['refs/remotes/origin/feature/*']);
    expect(tips.ok).toBe(true);
    if (!tips.ok) return;
    expect(tips.value.map((t) => t.branch).sort()).toEqual(['feature/ahead', 'feature/merged']);
    expect(tips.value.every((t) => /^[0-9a-f]{40}$/.test(t.sha))).toBe(true);
  });
});

describe('runBytes: the stdin-fed reader `cat-file --batch` needs', () => {
  it('feeds stdin and answers in bytes', async () => {
    const run = await runBytes('cat', [], 'hello');
    expect(run.code).toBe(0);
    expect(run.stdout.toString('utf8')).toBe('hello');
  });

  it('answers bytes rather than a decoded string', async () => {
    // The batch stream declares each body's length in BYTES, so decoding first
    // makes those lengths unusable the moment a plan holds a non-ASCII
    // character — which every plan in this repo does.
    const run = await runBytes('cat', [], 'é');
    expect(run.stdout.length).toBe(2);
    expect(Buffer.isBuffer(run.stdout)).toBe(true);
  });

  it('reports a non-zero exit rather than throwing', async () => {
    const run = await runBytes('git', ['--no-such-flag'], '');
    expect(run.code).not.toBe(0);
  });

  it('survives a process that exits before the write lands', async () => {
    // EPIPE on stdin: `true` exits immediately, so the write has nowhere to go.
    // An unhandled error here takes the server down rather than reporting a
    // failed read, which is why the adapter attaches a handler.
    //
    // THIS ASSERTION CANNOT SEE THE HANDLER RUN, and that is a measured cost
    // rather than an oversight. `run.code` is 0 whether EPIPE fired or the
    // write simply landed first, so the race decides only whether the empty
    // `stdin.on('error')` arrow EXECUTES — and v8 counts it as a function
    // either way. Measured 2026-09-01 on identical source: macOS reported 100 %
    // functions on two consecutive runs, the Linux runner reported 94.44 %,
    // which is exactly 17 of 18. The coverage gate on this file therefore flaps
    // by platform with nothing in the diff to explain it.
    //
    // Asserting the handler ran would need the adapter to report it, and that
    // is a change to production shape for a test's benefit. Left as it is, with
    // the cause written down.
    const run = await runBytes('true', [], 'x'.repeat(1024 * 128));
    expect(run.code).toBe(0);
  });
});

describe('asText: the reader every single-value question shares', () => {
  it('trims the trailing newline git always writes', () => {
    expect(asText('main\n')).toBe('main');
  });
});

/**
 * The RunOptions branches, which no other test supplies.
 *
 * `runProcess` and `runBytes` each read four options with a fallback —
 * `cwd`, `env`, `timeoutMs`, `maxBuffer` — and every existing caller takes the
 * default for three of them. An untaken branch is a branch nobody specified,
 * and the two that matter here are not cosmetic: `env` decides whether a script
 * sees `PLOT_*` at all, and `timeoutMs` is what stops a hung git holding a
 * request open.
 *
 * Added 2026-09-01 because CI measured 94.44% function coverage on this file
 * against a 95% threshold while this machine measured 100% — v8's coverage is
 * sensitive to which callbacks actually ran, so the honest fix is to run them
 * rather than to lower the number.
 */
describe('runProcess and runBytes read their options', () => {
  it('passes env through, merged over the parent environment', async () => {
    const run = await runProcess('sh', ['-c', 'printf %s "$PLOT_TEST_TOKEN"'], {
      env: { PLOT_TEST_TOKEN: 'seen' },
    });
    expect(run.code).toBe(0);
    expect(run.stdout).toBe('seen');
    // Merged, not replaced: the parent's PATH is what found `sh` at all.
    expect(run.stdout).not.toBe('');
  });

  it('honours an explicit timeout by killing the child', async () => {
    const run = await runProcess('sleep', ['5'], { timeoutMs: 150 });
    // A killed child reports a non-zero code rather than throwing — the whole
    // point of this adapter is that a failure is a value.
    expect(run.code).not.toBe(0);
  });

  it('honours an explicit maxBuffer', async () => {
    // POSIX, NOT BASH. `{1..4000}` is brace expansion: macOS `/bin/sh` is bash
    // in POSIX mode and expands it to 4000 bytes, while a Linux runner's `sh`
    // is dash and does not — it printed the literal, 9 bytes, comfortably under
    // the cap, so `run.code` was 0 and this failed on CI while passing on every
    // developer machine. `%01000d` is POSIX and pads without a shell feature.
    const run = await runProcess('sh', ['-c', 'printf "%01000d" 0'], { maxBuffer: 64 });
    // Over the cap, `execFile` errors; the adapter answers with a code rather
    // than an exception, which is what keeps a large read from taking a route down.
    expect(run.code).not.toBe(0);
  });

  it('reads a cwd it was given', async () => {
    const run = await runProcess('sh', ['-c', 'pwd'], { cwd: repo });
    expect(run.code).toBe(0);
    expect(fs.realpathSync(run.stdout.trim())).toBe(fs.realpathSync(repo));
  });

  it('passes env and a timeout through runBytes too', async () => {
    const seen = await runBytes('sh', ['-c', 'printf %s "$PLOT_TEST_TOKEN"'], '', {
      env: { PLOT_TEST_TOKEN: 'bytes' },
    });
    expect(seen.stdout.toString('utf8')).toBe('bytes');
    const killed = await runBytes('sleep', ['5'], '', { timeoutMs: 150 });
    expect(killed.code).not.toBe(0);
  });
});

/**
 * The nine readings the fingerprint and the sweeps need, against the same real
 * repository. Several have a synchronous twin because a startup path cannot
 * await; each pair is asserted to agree, since a caller choosing the sync form
 * for that reason must not get a different answer.
 */
describe('refsGit: the fingerprint and sweep readings', () => {
  it('knows a repository from a directory that is not one', async () => {
    expect(await refs().isRepository()).toEqual({ ok: true, value: true });
    const outside = refsGit({ repoRoot: os.tmpdir(), scriptDir: os.tmpdir() });
    // FALSE, not a failure: "this is not a repository" is the answer the
    // adoption probe asks for, and reporting it as unaskable would make an
    // un-adopted directory indistinguishable from a broken git.
    expect(await outside.isRepository()).toEqual({ ok: true, value: false });
  });

  it('reads local, remote and both scopes, and the sync twin agrees', async () => {
    const local = await refs().refState('local');
    const remote = await refs().refState('remote');
    const both = await refs().refState('both');
    expect(local.ok && remote.ok && both.ok).toBe(true);
    if (!local.ok || !remote.ok || !both.ok) return;

    expect(local.value.every((r) => r.ref.startsWith('refs/heads/'))).toBe(true);
    expect(remote.value.every((r) => r.ref.startsWith('refs/remotes/'))).toBe(true);
    // `both` is the union, so it holds at least what either scope holds alone.
    expect(both.value.length).toBeGreaterThanOrEqual(local.value.length);
    expect(both.value.length).toBeGreaterThanOrEqual(remote.value.length);

    // EVERY ENTRY CARRIES A SHA. The estate fingerprint hashes these, so a ref
    // with an empty sha would make two different estates hash the same.
    expect(local.value.every((r) => /^[0-9a-f]{40}$/.test(r.sha))).toBe(true);

    const sync = refs().refStateSync('local');
    expect(sync.ok && sync.value).toEqual(local.value);
  });

  it('counts a branch against ITS OWN remote ref, not against the default', () => {
    // `refs/remotes/origin/<branch>..refs/heads/<branch>` — the question is
    // *what has this branch not pushed*, which is why a branch level with its
    // own remote answers 0 however far ahead of main it sits. The fixture
    // fetched after creating `feature/ahead`, so origin already holds it.
    expect(refs().countAheadSync('feature/ahead')).toEqual({ ok: true, value: 0 });

    // One local commit that origin does not have, and now it counts.
    git(repo, ['checkout', '--quiet', 'feature/ahead']);
    fs.writeFileSync(path.join(repo, 'docs/plans/c.md'), '# c plan\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '--quiet', '-m', 'unpushed']);
    git(repo, ['checkout', '--quiet', 'main']);
    expect(refs().countAheadSync('feature/ahead')).toEqual({ ok: true, value: 1 });

    // A FAILED READING, not a zero one: a branch with no remote ref has
    // nothing to measure against, and zero would read as *nothing to push*.
    expect(refs().countAheadSync('feature/no-such-branch').ok).toBe(false);
  });

  it('hashes every path it is given, in the order it was given them', () => {
    // THE WORKING TREE, not a ref. `git hash-object` reads files from disk, so
    // the paths must exist in the CHECKOUT — `docs/plans/b.md` is committed on
    // `feature/ahead` and HEAD is on `main`, which makes it absent here.
    const second = path.join(repo, 'docs/plans/on-disk.md');
    fs.writeFileSync(second, '# on disk\n');
    try {
      const answer = refs().hashFilesSync(['docs/plans/a.md', 'docs/plans/on-disk.md']);
      expect(answer.ok).toBe(true);
      if (!answer.ok) return;
      expect(answer.value.size).toBe(2);
      for (const at of ['docs/plans/a.md', 'docs/plans/on-disk.md']) {
        expect(answer.value.get(at)).toMatch(/^[0-9a-f]{40}$/);
      }
      // Two different files, two different oids — the map is keyed by path and
      // not by position, so a transposition would show up here.
      expect(answer.value.get('docs/plans/a.md'))
        .not.toBe(answer.value.get('docs/plans/on-disk.md'));
    } finally {
      fs.rmSync(second, { force: true });
    }
  });

  it('fails the whole call when a path is missing, rather than skipping it', () => {
    // ONE MISSING PATH FAILS EVERYTHING, and that is the design rather than a
    // rough edge: `--stdin-paths` prints one oid per readable path, so a
    // missing file makes the answer SHORTER than the question and the map can
    // no longer be built by position. Skipping it would let a deleted plan
    // silently stop contributing to the estate fingerprint, which is the one
    // failure the fingerprint exists to catch.
    expect(refs().hashFilesSync(['docs/plans/a.md', 'no-such-file.md']).ok).toBe(false);
  });

  it('answers an empty map for no paths, and asks git nothing', () => {
    const answer = refs().hashFilesSync([]);
    expect(answer.ok).toBe(true);
    expect(answer.ok && answer.value.size).toBe(0);
  });

  it('says whether a path exists at a ref', () => {
    expect(refs().fileExistsSync('main', 'docs/plans/a.md')).toEqual({ ok: true, value: true });
    expect(refs().fileExistsSync('main', 'docs/plans/no-such.md'))
      .toEqual({ ok: true, value: false });
  });

  it('reports branch tips with their commit dates', async () => {
    const answer = await refs().branchDates(['refs/heads/feature/*']);
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.value.map((b) => b.branch).sort())
      .toEqual(['feature/ahead', 'feature/merged']);
    // Epoch SECONDS, and recent: a date read at the wrong offset or in
    // milliseconds is the failure this catches, and both are far from now.
    for (const b of answer.value) {
      expect(b.committedAt).toBeGreaterThan(1_600_000_000);
      expect(b.committedAt).toBeLessThan(Date.now() / 1000 + 60);
    }
  });

  it('names the branches an ancestor has not absorbed', async () => {
    const answer = await refs().unmergedBranches('main');
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    // `feature/ahead` carries a commit main lacks; `feature/merged` does not.
    expect(answer.value).toContain('feature/ahead');
    expect(answer.value).not.toContain('feature/merged');
  });

  it('reads a remote URL, and fails for a remote that was never added', async () => {
    const answer = await refs().remoteUrl('origin');
    expect(answer.ok).toBe(true);
    // The fixture's `origin` points at the repository itself.
    expect(answer.ok && answer.value).toBe(repo);
    expect((await refs().remoteUrl('no-such-remote')).ok).toBe(false);
  });
});

describe('refsGit: the merge-subject readings', () => {
  let estate = '';

  /** The full hash `ref` resolves to in the estate. */
  const sha = (ref: string): string =>
    execFileSync('git', ['rev-parse', ref], { cwd: estate }).toString().trim();

  beforeAll(() => {
    // A plan added, then renamed; a branch merged after the plan with a
    // Bitbucket subject. `origin` points at the repository itself.
    estate = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-subjects-'));
    git(estate, ['init', '--quiet', '--initial-branch=main']);
    git(estate, ['config', 'user.email', 'test@example.com']);
    git(estate, ['config', 'user.name', 'Test']);
    fs.mkdirSync(path.join(estate, 'docs/plans'), { recursive: true });
    fs.writeFileSync(path.join(estate, 'README.md'), 'readme\n');
    git(estate, ['add', '-A']);
    git(estate, ['commit', '--quiet', '-m', 'root']);
    fs.writeFileSync(path.join(estate, 'docs/plans/2026-01-01-old.md'), '# a plan\n\nbody that survives a rename\n');
    git(estate, ['add', '-A']);
    git(estate, ['commit', '--quiet', '-m', 'add plan']);
    git(estate, ['tag', 'added']);
    git(estate, ['mv', 'docs/plans/2026-01-01-old.md', 'docs/plans/2026-01-01-new.md']);
    git(estate, ['commit', '--quiet', '-m', 'retitle plan']);
    git(estate, ['checkout', '--quiet', '-b', 'feature/one']);
    fs.writeFileSync(path.join(estate, 'work.txt'), 'work\n');
    git(estate, ['add', '-A']);
    git(estate, ['commit', '--quiet', '-m', 'work']);
    git(estate, ['checkout', '--quiet', 'main']);
    git(estate, ['merge', '--no-ff', '--quiet', '-m', 'Merged in feature/one (pull request #5)', 'feature/one']);
    git(estate, ['remote', 'add', 'origin', estate]);
    git(estate, ['fetch', '--quiet', 'origin']);
  });

  afterAll(() => {
    if (estate) fs.rmSync(estate, { recursive: true, force: true });
  });

  const subjects = () => refsGit({ repoRoot: estate, scriptDir: path.join(estate, 'scripts') });

  it('maps a renamed plan to the commit that first added it', async () => {
    const answer = await subjects().planAdditions('origin/main', 'docs/plans');
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.value.get('docs/plans/2026-01-01-new.md')).toBe(sha('added'));
  });

  it('fails the additions walk for a ref that does not exist', async () => {
    expect((await subjects().planAdditions('origin/nope', 'docs/plans')).ok).toBe(false);
  });

  it('maps a file a merged branch added to the merge commit, and a root file to the root', async () => {
    const reads = subjects();
    expect(await reads.firstParentAddition('origin/main', 'work.txt')).toEqual({ ok: true, value: sha('origin/main') });
    expect(await reads.firstParentAddition('origin/main', 'README.md')).toEqual({ ok: true, value: sha('added^1') });
    expect(await reads.firstParentAddition('origin/main', 'no-such-file')).toEqual({ ok: true, value: '' });
    expect((await reads.firstParentAddition('origin/nope', 'work.txt')).ok).toBe(false);
  });

  it('reads the merges with their full hashes and subjects', async () => {
    const answer = await subjects().mergeSubjects('origin/main', 10);
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.value).toEqual([
      { sha: sha('origin/main'), subject: 'Merged in feature/one (pull request #5)' },
    ]);
  });

  it('answers containment yes, no and unknown', async () => {
    const merge = sha('origin/main');
    const added = sha('added');
    expect(await subjects().contains(merge, added)).toEqual({ ok: true, value: 'no' });
    expect(await subjects().contains(added, merge)).toEqual({ ok: true, value: 'yes' });
    expect(await subjects().contains('no-such-commit', merge)).toEqual({ ok: true, value: 'unknown' });
  });

  it('answers many containments in one call, each equal to the single answer', async () => {
    const merge = sha('origin/main');
    const added = sha('added');
    const pairs = [
      { ancestor: merge, descendant: added },
      { ancestor: added, descendant: merge },
      { ancestor: 'no-such-commit', descendant: merge },
      { ancestor: sha('feature/one'), descendant: 'origin/main' },
      { ancestor: merge, descendant: 'no-such-commit' },
    ];
    const many = await subjects().containsMany(pairs);
    expect(many).toEqual({ ok: true, value: ['no', 'yes', 'unknown', 'yes', 'unknown'] });
    for (const [at, pair] of pairs.entries()) {
      const one = await subjects().contains(pair.ancestor, pair.descendant);
      expect(many.ok && many.value[at]).toBe(one.ok && one.value);
    }
  });

  it('answers an empty batch with an empty answer', async () => {
    expect(await subjects().containsMany([])).toEqual({ ok: true, value: [] });
  });

  it('answers unknown, never no, for every pair of a repository with a replace ref', async () => {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-replace-'));
    try {
      execFileSync('git', ['clone', '--quiet', estate, copy]);
      git(copy, ['replace', sha('added'), sha('added^1')]);
      const refused = await refsGit({ repoRoot: copy, scriptDir: path.join(copy, 'scripts') }).containsMany([
        { ancestor: sha('added'), descendant: sha('origin/main') },
        { ancestor: sha('origin/main'), descendant: sha('added') },
      ]);
      expect(refused).toEqual({ ok: true, value: ['unknown', 'unknown'] });
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  });

  it('answers unknown for every pair of a shallow repository', async () => {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-shallow-'));
    try {
      execFileSync('git', ['clone', '--quiet', '--depth=1', `file://${estate}`, copy]);
      const refused = await refsGit({ repoRoot: copy, scriptDir: path.join(copy, 'scripts') }).containsMany([
        { ancestor: sha('added'), descendant: sha('origin/main') },
      ]);
      expect(refused).toEqual({ ok: true, value: ['unknown'] });
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  });

  it('walks the first-parent line, newest first, without the merged branch', async () => {
    const merge = sha('origin/main');
    const line = await subjects().firstParentLine(merge, 10);
    expect(line).toEqual({ ok: true, value: [merge, sha('main^1'), sha('added'), sha('added^1')] });
    expect(await subjects().firstParentLine(merge, 2)).toEqual({ ok: true, value: [merge, sha('main^1')] });
    expect(line.ok && line.value).not.toContain(sha('feature/one'));
  });

  it('fails the first-parent walk from a commit the checkout does not hold', async () => {
    expect((await subjects().firstParentLine('0'.repeat(40), 10)).ok).toBe(false);
  });
});

describe('refsGit: commitSubjects — a reading, and no classification', () => {
  let estate = '';

  /** The tree id `ref` resolves to. */
  const tree = (ref: string): string =>
    execFileSync('git', ['rev-parse', `${ref}^{tree}`], { cwd: estate }).toString().trim();

  beforeAll(() => {
    estate = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-commit-subjects-'));
    git(estate, ['init', '--quiet', '--initial-branch=main']);
    git(estate, ['config', 'user.email', 'test@example.com']);
    git(estate, ['config', 'user.name', 'Test']);
    fs.writeFileSync(path.join(estate, 'README.md'), 'readme\n');
    git(estate, ['add', '-A']);
    git(estate, ['commit', '--quiet', '-m', 'root']);
    git(estate, ['checkout', '--quiet', '-b', 'feature/claimed']);
    // AN EMPTY CLAIM MARKER: same tree as its parent, titled `plot: claim `.
    git(estate, ['commit', '--quiet', '--allow-empty', '-m', 'plot: claim feature/claimed']);
    // A REAL COMMIT ON TOP, so the branch carries one claim marker and one
    // commit that changed a file — `claimTip`'s `work` case through a real walk.
    fs.writeFileSync(path.join(estate, 'work.txt'), 'work\n');
    git(estate, ['add', '-A']);
    git(estate, ['commit', '--quiet', '-m', 'do the work']);
    git(estate, ['checkout', '--quiet', 'main']);
    git(estate, ['remote', 'add', 'origin', estate]);
    git(estate, ['fetch', '--quiet', 'origin']);
  });

  afterAll(() => {
    if (estate) fs.rmSync(estate, { recursive: true, force: true });
  });

  const subjects = () => refsGit({ repoRoot: estate, scriptDir: path.join(estate, 'scripts') });

  it('reads a range with commits: newest first, with time, subject, tree and parent tree', async () => {
    const answer = await subjects().commitSubjects('origin/main..origin/feature/claimed');
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.value.map((c) => c.subject)).toEqual(['do the work', 'plot: claim feature/claimed']);
    const [workCommit, claimCommit] = answer.value;
    // THE CLAIM MARKER'S TREE EQUALS ITS PARENT'S — the boundary commit on
    // `origin/main`, resolved from the SAME walk rather than a second call.
    expect(claimCommit.tree).toBe(tree('origin/main'));
    expect(claimCommit.parentTree).toBe(tree('origin/main'));
    // THE WORK COMMIT'S TREE DIFFERS FROM ITS PARENT'S (the claim marker).
    expect(workCommit.tree).not.toBe(claimCommit.tree);
    expect(workCommit.parentTree).toBe(claimCommit.tree);
    // A TIME FOR EVERY COMMIT, AND NO CLASSIFICATION — this reads facts, and
    // `isEmptyClaim`/`claimTip` are what a caller applies to them.
    for (const commit of answer.value) expect(typeof commit.at).toBe('number');
  });

  it('answers an empty list for a range with no commits', async () => {
    const answer = await subjects().commitSubjects('origin/main..origin/main');
    expect(answer).toEqual({ ok: true, value: [] });
  });

  it('fails for a range naming a ref that does not exist', async () => {
    expect((await subjects().commitSubjects('origin/main..origin/no-such-branch')).ok).toBe(false);
  });

  it("answers `null` for a root commit's parent tree — no parent to read", async () => {
    const answer = await subjects().commitSubjects('origin/feature/claimed');
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    const root = answer.value.find((c) => c.subject === 'root');
    expect(root?.parentTree).toBeNull();
  });
});

describe('additionsOf', () => {
  it('keeps the oldest add of a path the walk lists twice', () => {
    expect(additionsOf('@new\n\nA\tp.md\n@old\n\nA\tp.md\n')).toEqual(new Map([['p.md', 'old']]));
  });

  it('follows a rename chain back to its add', () => {
    const walk = '@c3\n\nR100\tb.md\tc.md\n@c2\n\nR090\ta.md\tb.md\n@c1\n\nA\ta.md\n';
    expect(additionsOf(walk).get('c.md')).toBe('c1');
  });

  it('leaves out a chain that ends in no add, and survives a cycle', () => {
    const walk = '@c2\n\nR100\ta.md\tb.md\n@c1\n\nR100\tb.md\ta.md\n';
    expect(additionsOf(walk)).toEqual(new Map());
  });
});

describe('authorsOf', () => {
  it('reads the FIRST commit that added the file, not a later touch', () => {
    // A plan edited by a second person after approval must not change who
    // "authored" it — the walk is newest first, so the LAST `A` line seen for a
    // path is its oldest add, same as additionsOf.
    const walk = '@m2\tSecond Person\n\nA\tp.md\n@m1\tFirst Person\n\nA\tp.md\n';
    expect(authorsOf(walk)).toEqual(new Map([['p.md', 'First Person']]));
  });

  it('follows a rename chain back to the author who added the original path', () => {
    const walk =
      '@c3\tThird Person\n\nR100\tb.md\tc.md\n@c2\tSecond Person\n\nR090\ta.md\tb.md\n@c1\tFirst Person\n\nA\ta.md\n';
    expect(authorsOf(walk).get('c.md')).toBe('First Person');
  });

  it('leaves out a chain that ends in no add, and survives a cycle', () => {
    const walk = '@c2\tA\n\nR100\ta.md\tb.md\n@c1\tB\n\nR100\tb.md\ta.md\n';
    expect(authorsOf(walk)).toEqual(new Map());
  });
});

describe('mergesOf', () => {
  it('drops a line with no subject', () => {
    expect(mergesOf('abc Merged in x (pull request #1)\nlonely\n')).toEqual([
      { sha: 'abc', subject: 'Merged in x (pull request #1)' },
    ]);
  });
});

describe('commitSubjectsOf — the %m boundary walk, parsed without a second call per commit', () => {
  it('excludes the boundary commit and resolves its parent tree from the same stream', () => {
    const stdout = [
      '>|aaa|bbbb2|bbb|200|second',
      '-|bbb|aaaa1||100|first',
      '',
    ].join('\n');
    expect(commitSubjectsOf(stdout)).toEqual([
      { at: 200_000, subject: 'second', tree: 'bbbb2', parentTree: 'aaaa1' },
    ]);
  });

  it('reads only the first parent of a multi-parent line', () => {
    const stdout = ['>|aaa|bbbb2|bbb ccc|200|merge-ish', '-|bbb|aaaa1||100|left', ''].join('\n');
    expect(commitSubjectsOf(stdout)[0]?.parentTree).toBe('aaaa1');
  });

  it('answers `null` for a parent not present in the stream', () => {
    const stdout = ['>|aaa|bbbb2|deadbeef|200|second', ''].join('\n');
    expect(commitSubjectsOf(stdout)[0]?.parentTree).toBeNull();
  });

  it('answers `null` for a root commit with no parent at all', () => {
    const stdout = ['>|aaa|aaaa1||100|root', ''].join('\n');
    expect(commitSubjectsOf(stdout)[0]?.parentTree).toBeNull();
  });

  it('drops a line that does not match the format', () => {
    expect(commitSubjectsOf('not a commit line\n')).toEqual([]);
  });

  it('answers an empty list for empty output', () => {
    expect(commitSubjectsOf('')).toEqual([]);
  });
});

describe('stagedPathsOf', () => {
  it('reads an added path as added', () => {
    expect(stagedPathsOf('A\tnew.mjs\n')).toEqual([{ status: 'added', path: 'new.mjs' }]);
  });

  it('reads a modified path as modified', () => {
    expect(stagedPathsOf('M\texisting.mjs\n')).toEqual([{ status: 'modified', path: 'existing.mjs' }]);
  });

  it('reads a rename by its new path, and names the path it left', () => {
    expect(stagedPathsOf('R100\told.mjs\tnew.mjs\n')).toEqual([{ status: 'renamed', path: 'new.mjs', from: 'old.mjs' }]);
  });

  it('drops a deleted path entirely', () => {
    expect(stagedPathsOf('D\tgone.mjs\n')).toEqual([]);
  });

  it('drops a copy, type-change, unmerged or unknown status', () => {
    expect(stagedPathsOf(['C100\tsrc.mjs\tcopy.mjs', 'T\ttyped.mjs', 'U\tunmerged.mjs', 'X\tweird.mjs', ''].join('\n'))).toEqual([]);
  });

  it('answers an empty list for empty output', () => {
    expect(stagedPathsOf('')).toEqual([]);
  });
});

describe('stagedEntriesOf', () => {
  const sha = (c: string) => c.repeat(40);
  const INDEX_SHA = sha('b');
  const line = (head: string, index: string, status: string, ...paths: string[]) =>
    [`:${head} ${index} ${sha('a')} ${sha('b')} ${status}`, ...paths].join('\t');

  it('reads an addition, a modification and a deletion with both modes', () => {
    const stdout = [
      line('000000', '120000', 'A', 'docs/plans/active/x.md'),
      line('100644', '100644', 'M', 'kept.md'),
      line('100644', '000000', 'D', 'gone.md'),
      '',
    ].join('\n');
    expect(stagedEntriesOf(stdout)).toEqual([
      { status: 'added', path: 'docs/plans/active/x.md', headMode: '000000', indexMode: '120000', indexSha: INDEX_SHA },
      { status: 'modified', path: 'kept.md', headMode: '100644', indexMode: '100644', indexSha: INDEX_SHA },
      { status: 'deleted', path: 'gone.md', headMode: '100644', indexMode: '000000', indexSha: INDEX_SHA },
    ]);
  });

  it('reads a type change as a modification', () => {
    expect(stagedEntriesOf(line('100644', '120000', 'T', 'p.md'))).toEqual([
      { status: 'modified', path: 'p.md', headMode: '100644', indexMode: '120000', indexSha: INDEX_SHA },
    ]);
  });

  it('reads a rename by its new path and names the path it left', () => {
    expect(stagedEntriesOf(line('120000', '120000', 'R100', 'old.md', 'new.md'))).toEqual([
      { status: 'renamed', path: 'new.md', from: 'old.md', headMode: '120000', indexMode: '120000', indexSha: INDEX_SHA },
    ]);
  });

  it('reads a copy as an addition of its new path', () => {
    expect(stagedEntriesOf(line('100644', '100644', 'C75', 'src.md', 'copy.md'))).toEqual([
      { status: 'added', path: 'copy.md', headMode: '100644', indexMode: '100644', indexSha: INDEX_SHA },
    ]);
  });

  it('drops an unmerged or unknown status, a rename or copy missing its new path, and a line in another shape', () => {
    const stdout = [
      line('100644', '100644', 'U', 'u.md'),
      line('100644', '100644', 'X', 'x.md'),
      line('100644', '100644', 'R100', 'only-old.md'),
      line('100644', '100644', 'C100', 'only-src.md'),
      line('100644', '100644', 'M'),
      'M\tname-status.md',
    ].join('\n');
    expect(stagedEntriesOf(stdout)).toEqual([]);
  });
});

describe('refsGit: stagedEntries reads deletions and modes', () => {
  let dir = '';

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-git-entries-'));
    git(dir, ['init', '--quiet', '--initial-branch=main']);
    git(dir, ['config', 'user.email', 'test@example.com']);
    git(dir, ['config', 'user.name', 'Test']);
    fs.writeFileSync(path.join(dir, 'gone.txt'), 'gone\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '--quiet', '-m', 'first']);
    git(dir, ['rm', '--quiet', 'gone.txt']);
    fs.symlinkSync('target.txt', path.join(dir, 'link.txt'));
    git(dir, ['add', 'link.txt']);
  });

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('answers a staged deletion and a staged symlink with their modes', async () => {
    const answer = await refsGit({ repoRoot: dir, scriptDir: path.join(dir, 'scripts') }).stagedEntries();
    expect(answer.ok && answer.value).toEqual([
      { status: 'deleted', path: 'gone.txt', headMode: '100644', indexMode: '000000', indexSha: expect.stringMatching(/^[0-9a-f]{40}$/) },
      { status: 'added', path: 'link.txt', headMode: '000000', indexMode: '120000', indexSha: expect.stringMatching(/^[0-9a-f]{40}$/) },
    ]);
  });
});

describe('refsGit: stagedPaths reads the index against HEAD', () => {
  let staging = '';

  beforeAll(() => {
    staging = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-git-staged-'));
    git(staging, ['init', '--quiet', '--initial-branch=main']);
    git(staging, ['config', 'user.email', 'test@example.com']);
    git(staging, ['config', 'user.name', 'Test']);
    fs.writeFileSync(path.join(staging, 'kept.txt'), 'kept\n');
    fs.writeFileSync(path.join(staging, 'old-name.txt'), 'renamed\n');
    git(staging, ['add', '-A']);
    git(staging, ['commit', '--quiet', '-m', 'first']);
  });

  afterAll(() => {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
  });

  it('answers no staged paths with a clean index', async () => {
    const answer = await refsGit({ repoRoot: staging, scriptDir: path.join(staging, 'scripts') }).stagedPaths();
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.value).toEqual([]);
  });

  it('reads an added path, a modified path, and a rename by its new path', async () => {
    fs.writeFileSync(path.join(staging, 'added.txt'), 'added\n');
    fs.writeFileSync(path.join(staging, 'kept.txt'), 'kept, changed\n');
    git(staging, ['add', 'added.txt', 'kept.txt']);
    git(staging, ['mv', 'old-name.txt', 'new-name.txt']);

    const answer = await refsGit({ repoRoot: staging, scriptDir: path.join(staging, 'scripts') }).stagedPaths();
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    const byPath = new Map(answer.value.map((entry) => [entry.path, entry.status]));
    expect(byPath.get('added.txt')).toBe('added');
    expect(byPath.get('kept.txt')).toBe('modified');
    expect(byPath.get('new-name.txt')).toBe('renamed');
    expect(byPath.has('old-name.txt')).toBe(false);
  });
});

describe('refsGit: untrackedPaths and showPrefix', () => {
  let dir = '';

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-git-untracked-'));
    git(dir, ['init', '--quiet', '--initial-branch=main']);
    git(dir, ['config', 'user.email', 'test@example.com']);
    git(dir, ['config', 'user.name', 'Test']);
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'tracked.txt'), 'tracked\n');
    fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored.txt\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '--quiet', '-m', 'first']);
    fs.writeFileSync(path.join(dir, 'new.txt'), 'new\n');
    fs.writeFileSync(path.join(dir, 'ignored.txt'), 'ignored\n');
    fs.writeFileSync(path.join(dir, 'sub/deep.txt'), 'deep\n');
    fs.writeFileSync(path.join(dir, 'tracked.txt'), 'modified\n');
  });

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  const refs = (cwd: string) => refsGit({ repoRoot: cwd, scriptDir: path.join(dir, 'scripts') });

  it('lists every untracked, unignored file for a null pathspec and not a modified tracked one', async () => {
    const answer = await refs(dir).untrackedPaths(null);
    expect(answer.ok && [...answer.value].sort()).toEqual(['new.txt', 'sub/deep.txt']);
  });

  it('narrows the listing to a pathspec', async () => {
    const answer = await refs(dir).untrackedPaths('sub');
    expect(answer.ok && answer.value).toEqual(['sub/deep.txt']);
  });

  it('answers the working directory offset from the root, with a trailing slash', async () => {
    const atRoot = await refs(dir).showPrefix();
    const inSub = await refs(path.join(dir, 'sub')).showPrefix();
    expect(atRoot.ok && atRoot.value).toBe('');
    expect(inSub.ok && inSub.value).toBe('sub/');
  });
});

describe('refsGit: linkedWorktree', () => {
  let dir = '';

  beforeAll(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-git-linked-')));
    const make = (repo: string): void => {
      fs.mkdirSync(repo, { recursive: true });
      git(repo, ['init', '--quiet', '--initial-branch=main']);
      git(repo, ['config', 'user.email', 'test@example.com']);
      git(repo, ['config', 'user.name', 'Test']);
      git(repo, ['commit', '--quiet', '--allow-empty', '-m', 'first']);
    };
    make(path.join(dir, 'mod'));
    make(path.join(dir, 'super'));
    git(path.join(dir, 'super'), ['-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', path.join(dir, 'mod'), 'mod']);
    fs.mkdirSync(path.join(dir, 'super', 'mod', 'inner'));
    git(path.join(dir, 'super'), ['worktree', 'add', '--quiet', '--detach', path.join(dir, 'desk')]);
  });

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  const linked = async (cwd: string): Promise<boolean | null> => {
    const answer = await refsGit({ repoRoot: cwd, scriptDir: path.join(dir, 'scripts') }).linkedWorktree();
    return answer.ok ? answer.value : null;
  };

  it('answers true in a linked worktree', async () => {
    expect(await linked(path.join(dir, 'desk'))).toBe(true);
  });

  it('answers false in a main checkout, a submodule and a submodule subdirectory', async () => {
    expect(await linked(path.join(dir, 'super'))).toBe(false);
    expect(await linked(path.join(dir, 'super', 'mod'))).toBe(false);
    expect(await linked(path.join(dir, 'super', 'mod', 'inner'))).toBe(false);
  });

  it('fails outside a repository', async () => {
    expect(await linked(dir)).toBeNull();
  });
});

describe('refsGit: entriesAt and the N-revision mergeBase', () => {
  const out = (cwd: string, args: readonly string[]): string =>
    execFileSync('git', [...args], { cwd, encoding: 'utf8' }).trim();
  let dir = '';
  let base = '';
  let tip = '';
  const make = () => refsGit({ repoRoot: dir, scriptDir: path.join(dir, 'scripts') });
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-entries-at-'));
    git(dir, ['init', '--quiet', '--initial-branch=main']);
    git(dir, ['config', 'user.email', 'test@example.com']);
    git(dir, ['config', 'user.name', 'Test']);
    fs.mkdirSync(path.join(dir, 'a'));
    fs.writeFileSync(path.join(dir, 'a/file.txt'), 'one\n');
    git(dir, ['add', '-A']);
    git(dir, ['commit', '--quiet', '-m', 'base']);
    base = out(dir, ['rev-parse', 'HEAD']);
    git(dir, ['checkout', '--quiet', '-b', 'side']);
    fs.writeFileSync(path.join(dir, 'a/file.txt'), 'two\n');
    git(dir, ['commit', '--quiet', '-am', 'side']);
    tip = out(dir, ['rev-parse', 'HEAD']);
    git(dir, ['checkout', '--quiet', 'main']);
  });
  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('answers each path with its mode and sha, and a path the revision lacks with null', async () => {
    const answer = await make().entriesAt(base, ['a/file.txt', 'a/absent.txt']);
    expect(answer.ok && answer.value).toEqual({
      'a/file.txt': { mode: '100644', sha: out(dir, ['rev-parse', `${base}:a/file.txt`]) },
      'a/absent.txt': null,
    });
  });

  it('fails, rather than answering null, when the revision does not resolve', async () => {
    expect((await make().entriesAt('no-such-revision', ['a/file.txt'])).ok).toBe(false);
  });

  it('answers the merge base of a revision and a merge of two others', async () => {
    const answer = await make().mergeBase('main', 'side', base);
    expect(answer.ok && answer.value).toBe(base);
    expect(tip).not.toBe(base);
  });
});

describe('refsGit: conflictPaths runs merge-tree in memory', () => {
  let estate = '';
  beforeAll(() => {
    estate = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-conflicts-'));
    git(estate, ['init', '--quiet', '--initial-branch=main']);
    git(estate, ['config', 'user.email', 'test@example.com']);
    git(estate, ['config', 'user.name', 'Test']);
    fs.mkdirSync(path.join(estate, 'src dir'));
    fs.writeFileSync(path.join(estate, 'src dir/a file.ts'), 'one\n');
    fs.writeFileSync(path.join(estate, 'b.ts'), 'one\n');
    git(estate, ['add', '-A']);
    git(estate, ['commit', '--quiet', '-m', 'base']);
    git(estate, ['checkout', '--quiet', '-b', 'feature/clash']);
    fs.writeFileSync(path.join(estate, 'src dir/a file.ts'), 'branch\n');
    git(estate, ['commit', '--quiet', '-am', 'branch edit']);
    git(estate, ['checkout', '--quiet', '-b', 'feature/clean', 'main']);
    fs.writeFileSync(path.join(estate, 'c.ts'), 'new\n');
    git(estate, ['add', '-A']);
    git(estate, ['commit', '--quiet', '-m', 'clean edit']);
    git(estate, ['checkout', '--quiet', 'main']);
    fs.writeFileSync(path.join(estate, 'src dir/a file.ts'), 'main\n');
    git(estate, ['commit', '--quiet', '-am', 'main edit']);
  });
  afterAll(() => {
    if (estate) fs.rmSync(estate, { recursive: true, force: true });
  });
  const at = () => refsGit({ repoRoot: estate, scriptDir: path.join(estate, 'scripts') });

  it('lists a conflicting path once, spaces kept, and answers a clean merge with no paths', async () => {
    expect(await at().conflictPaths('main', 'feature/clash')).toEqual({ ok: true, value: ['src dir/a file.ts'] });
    expect(await at().conflictPaths('main', 'feature/clean')).toEqual({ ok: true, value: [] });
  });

  it('fails where git cannot compute the merge', async () => {
    expect((await at().conflictPaths('main', 'feature/absent')).ok).toBe(false);
  });
});

describe('refsGit: recordCommit reads at the oid it is given', () => {
  it('RACE: names the commit that added the record at an oid, though the ref has since moved', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-record-'));
    try {
      const run = (args: readonly string[]): string => execFileSync('git', [...args], { cwd: dir }).toString().trim();
      run(['init', '--quiet', '--initial-branch=main']);
      run(['config', 'user.email', 'test@example.com']);
      run(['config', 'user.name', 'Test']);
      fs.mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
      const plan = path.join(dir, 'docs/plans/p.md');
      fs.writeFileSync(plan, '# p\n\n- **Delivered:** <!-- when -->\n');
      run(['add', '-A']);
      run(['commit', '--quiet', '-m', 'draft']);
      const before = run(['rev-parse', 'HEAD']);
      fs.writeFileSync(plan, '# p\n\n- **Delivered:** 2026-11-01 via #7\n');
      run(['commit', '--quiet', '-am', 'deliver']);
      const delivered = run(['rev-parse', 'HEAD']);
      const reader = refsGit({ repoRoot: dir, scriptDir: path.join(dir, 'scripts') });

      const at = async (oid: string) => reader.recordCommit('docs/plans/p.md', 'Delivered', oid);
      const now = await at(delivered);
      expect(now.ok && now.value).toBe(delivered);
      // The record is not yet written at the earlier oid, so a read pinned there says so.
      const earlier = await at(before);
      expect(earlier.ok && earlier.value).toBeNull();

      // The ref moves on after the oid was taken: the pinned read still answers for the oid.
      fs.writeFileSync(plan, '# p\n\n- **Delivered:** 2026-11-02 via #8\n');
      run(['commit', '--quiet', '-am', 'redeliver']);
      const pinned = await at(delivered);
      expect(pinned.ok && pinned.value).toBe(delivered);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('refsGit: firstParentCommits', () => {
  it('follows first parents and marks a merge whose second parent lies outside the range', () => {
    const out = ['m|tm|r2 side|merge main', 'r2|t2|r1|second', 'r1|t1|base|first'].join('\n');
    expect(firstParentCommitsOf(out)).toEqual([
      { sha: 'm', tree: 'tm', subject: 'merge main', forward: true },
      { sha: 'r2', tree: 't2', subject: 'second', forward: false },
      { sha: 'r1', tree: 't1', subject: 'first', forward: false },
    ]);
  });

  it('keeps a subject that contains the separator whole', () => {
    expect(firstParentCommitsOf('a|ta|base|fix: a|b||c|')).toEqual([{ sha: 'a', tree: 'ta', subject: 'fix: a|b||c|', forward: false }]);
  });

  it('keeps a merge whose second parent is a commit of the range', () => {
    const out = ['m|tm|a s|m', 's|ts|base|s', 'a|ta|base|a'].join('\n');
    expect(firstParentCommitsOf(out)).toEqual([
      { sha: 'm', tree: 'tm', subject: 'm', forward: false },
      { sha: 'a', tree: 'ta', subject: 'a', forward: false },
    ]);
  });

  it('reads an empty listing as an empty line', () => {
    expect(firstParentCommitsOf('')).toEqual([]);
  });

  it('counts a real repository after a squash, new records and a moved default branch', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-first-parent-'));
    try {
      const write = (name: string): void => {
        fs.writeFileSync(path.join(dir, name), name);
        git(dir, ['add', '-A']);
        git(dir, ['commit', '--quiet', '-m', name]);
      };
      const ahead = async (): Promise<number | null> => commitsAhead(refsGit({ repoRoot: dir, scriptDir: path.join(dir, 'scripts') }), 'main', 'state');
      git(dir, ['init', '--quiet', '--initial-branch=main']);
      git(dir, ['config', 'user.email', 'test@example.com']);
      git(dir, ['config', 'user.name', 'Test']);
      write('root');
      git(dir, ['checkout', '--quiet', '-b', 'state']);
      write('r1');
      write('r2');
      expect(await ahead()).toBe(2);
      git(dir, ['checkout', '--quiet', 'main']);
      git(dir, ['merge', '--quiet', '--squash', 'state']);
      git(dir, ['commit', '--quiet', '-m', 'squash']);
      expect(await ahead()).toBe(0);
      git(dir, ['checkout', '--quiet', 'state']);
      git(dir, ['merge', '--quiet', '--no-ff', '-m', 'forward', 'main']);
      expect(await ahead()).toBe(0);
      write('r3');
      write('r4');
      expect(await ahead()).toBe(2);
      git(dir, ['checkout', '--quiet', 'main']);
      write('other');
      expect(await ahead()).toBe(2);
      git(dir, ['checkout', '--quiet', 'state']);
      git(dir, ['merge', '--quiet', '--no-ff', '-m', 'forward again', 'main']);
      expect(await ahead()).toBe(2);
      const line = await refsGit({ repoRoot: dir, scriptDir: path.join(dir, 'scripts') }).firstParentCommits('main..state');
      expect(line.ok && line.value.map((c) => c.forward)).toEqual([true, false, false, true, false, false]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('refsGit: commitFiles with noRenames lists a rename source', () => {
  it('lists only the destination by default and both paths with noRenames', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-git-rename-'));
    try {
      git(dir, ['init', '--quiet', '--initial-branch=main']);
      git(dir, ['config', 'user.email', 'test@example.com']);
      git(dir, ['config', 'user.name', 'Test']);
      fs.mkdirSync(path.join(dir, 'packages/x'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'packages/x/y.ts'), 'export const y = 1;\n'.repeat(20));
      git(dir, ['add', '-A']);
      git(dir, ['commit', '--quiet', '-m', 'code']);
      git(dir, ['mv', 'packages/x/y.ts', 'docs/plans/y.ts']);
      git(dir, ['commit', '--quiet', '-m', 'move']);
      const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir }).toString().trim();
      const adapter = refsGit({ repoRoot: dir, scriptDir: path.join(dir, 'scripts') });
      const plain = await adapter.commitFiles(sha);
      expect(plain.ok && [...plain.value]).toEqual(['docs/plans/y.ts']);
      const strict = await adapter.commitFiles(sha, { noRenames: true });
      expect(strict.ok && [...strict.value].sort()).toEqual(['docs/plans/y.ts', 'packages/x/y.ts']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('refsGit: commitFiles holds an answer per sha and rename mode', () => {
  it('answers a held sha with no git call, keeps rename modes apart, and asks a failed read again', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-git-memo-'));
    const moved = `${dir}-git`;
    try {
      git(dir, ['init', '--quiet', '--initial-branch=main']);
      git(dir, ['config', 'user.email', 'test@example.com']);
      git(dir, ['config', 'user.name', 'Test']);
      fs.mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'docs/plans/a.md'), '# a\n');
      git(dir, ['add', '-A']);
      git(dir, ['commit', '--quiet', '-m', 'first']);
      const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir }).toString().trim();
      const adapter = refsGit({ repoRoot: dir, scriptDir: path.join(dir, 'scripts') }, undefined, undefined, null);

      expect(await adapter.commitFiles(sha, { noRenames: true })).toEqual({ ok: true, value: ['docs/plans/a.md'] });
      // With the repository gone, git cannot answer; only a held answer can.
      fs.renameSync(path.join(dir, '.git'), moved);
      expect(await adapter.commitFiles(sha, { noRenames: true })).toEqual({ ok: true, value: ['docs/plans/a.md'] });
      const otherMode = await adapter.commitFiles(sha);
      expect(otherMode.ok).toBe(false);

      // The failed read was not held: with the repository back, git answers.
      fs.renameSync(moved, path.join(dir, '.git'));
      expect(await adapter.commitFiles(sha)).toEqual({ ok: true, value: ['docs/plans/a.md'] });
    } finally {
      if (fs.existsSync(moved)) fs.rmSync(moved, { recursive: true, force: true });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('refsGit: branchPlanAuthors reads the range, not a ref', () => {
  let estate = '';

  beforeAll(() => {
    // main holds one plan by Test. `idea/x` adds a plan and a second plan as
    // Ada; Bob renames the second on the branch. `idea/merged` adds a plan as
    // Ada and then merges main, which moved on, into itself.
    estate = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-refs-branch-authors-'));
    git(estate, ['init', '--quiet', '--initial-branch=main']);
    git(estate, ['config', 'user.email', 'test@example.com']);
    git(estate, ['config', 'user.name', 'Test']);
    fs.mkdirSync(path.join(estate, 'docs/plans'), { recursive: true });
    fs.writeFileSync(path.join(estate, 'docs/plans/on-main.md'), '# on main\n');
    git(estate, ['add', '-A']);
    git(estate, ['commit', '--quiet', '-m', 'main plan']);
    git(estate, ['checkout', '--quiet', '-b', 'idea/x']);
    fs.writeFileSync(path.join(estate, 'docs/plans/x.md'), '# x\n');
    fs.writeFileSync(path.join(estate, 'docs/plans/y-old.md'), '# y\n\nbody that survives a rename\n');
    git(estate, ['add', '-A']);
    git(estate, ['-c', 'user.name=Ada', 'commit', '--quiet', '-m', 'add plans']);
    git(estate, ['mv', 'docs/plans/y-old.md', 'docs/plans/y-new.md']);
    git(estate, ['-c', 'user.name=Bob', 'commit', '--quiet', '-m', 'retitle plan']);
    git(estate, ['checkout', '--quiet', 'main']);
    git(estate, ['checkout', '--quiet', '-b', 'idea/merged']);
    fs.writeFileSync(path.join(estate, 'docs/plans/m.md'), '# m\n');
    git(estate, ['add', '-A']);
    git(estate, ['-c', 'user.name=Ada', 'commit', '--quiet', '-m', 'add plan m']);
    git(estate, ['checkout', '--quiet', 'main']);
    fs.writeFileSync(path.join(estate, 'README.md'), 'readme\n');
    git(estate, ['add', '-A']);
    git(estate, ['commit', '--quiet', '-m', 'main moves']);
    git(estate, ['checkout', '--quiet', 'idea/merged']);
    git(estate, ['-c', 'user.name=Bob', 'merge', '--no-ff', '--quiet', '-m', 'merge main', 'main']);
    git(estate, ['checkout', '--quiet', 'main']);
    git(estate, ['remote', 'add', 'origin', estate]);
    git(estate, ['fetch', '--quiet', 'origin']);
  });

  afterAll(() => {
    if (estate) fs.rmSync(estate, { recursive: true, force: true });
  });

  const reader = () => refsGit({ repoRoot: estate, scriptDir: path.join(estate, 'scripts') });

  it('answers the author of the commit on the branch that added each plan', async () => {
    const answer = await reader().branchPlanAuthors('origin/main', 'origin/idea/x', 'docs/plans/');
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.value.get('docs/plans/x.md')).toBe('Ada');
    expect(answer.value.has('docs/plans/on-main.md')).toBe(false);
  });

  it('keeps the first author of a plan renamed on the branch', async () => {
    const answer = await reader().branchPlanAuthors('origin/main', 'origin/idea/x', 'docs/plans/');
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.value.get('docs/plans/y-new.md')).toBe('Ada');
  });

  it('answers the adding author on a branch that merged the default branch into itself', async () => {
    const answer = await reader().branchPlanAuthors('origin/main', 'origin/idea/merged', 'docs/plans/');
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.value.get('docs/plans/m.md')).toBe('Ada');
    expect(answer.value.has('docs/plans/on-main.md')).toBe(false);
  });

  it('fails where a revision cannot be read', async () => {
    const answer = await reader().branchPlanAuthors('origin/main', 'origin/idea/absent', 'docs/plans/');
    expect(answer.ok).toBe(false);
  });
});
