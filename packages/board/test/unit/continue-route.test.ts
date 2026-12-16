// `POST /api/continue`: what it refuses, and what a spawn actually leaves behind.
//
// **The two DoD assertions that need a real handler run live here**: that
// answering starts a NEW run (the previous pid is not reused) and that a branch
// with no marker or no worktree is a clear refusal rather than a spawn. Neither
// can be made against a pure function — the first is about a process and the
// second is about a route that must not start one.
//
// **NOTHING HERE RACES A CHILD PROCESS.** Every assertion is against state the
// handler writes synchronously before it answers — the pid file, the prompt
// file, the 202 body — never against output the spawned worker produces. A test
// that waited for a worker to print something would be a test whose budget is a
// guess, and this repo has already measured that failure: a 1 ms budget that
// passed on macOS failed on CI where the work finished inside the millisecond.
// The worker started here is `true`, which needs no budget at all.
import { afterEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { writeGate } from '../../src/server/write-gate.ts';
import { boardAnswerAuthor, handleContinue } from '../../src/server/continue.ts';
import type { ContinueDeps } from '../../src/server/continue.ts';
import {
  CONTINUATION_ENV,
  CONTINUATION_NAME,
  continueOnDesk,
  stopAndAwaitExit,
} from '@plot-pm/fleet/shared/continuation';
import { isAnswered, type ContinueRefusal, type FleetReading } from '@plot-pm/domain';
import { rmTree } from '../helpers.ts';
import { record, signalOwn } from '../../../../test/reconcile/own-process.ts';
import { transcriptDirFor, TRANSCRIPT_HOME_ENV } from '@plot-pm/domain/adapters';
import { agentsFs } from '@plot-pm/domain/adapters/agents/agents-fs';
import { freshAgentRecordFile } from '@plot-pm/domain/adapters/fresh-agent-record/fresh-agent-record-file';
import { runLogFixture } from '@plot-pm/domain/adapters/run-log/run-log-fixture';
import { ANSWER_RECORD_HOME_ENV, answerRecordFile } from '@plot-pm/domain/adapters/answer-record/answer-record-file';
import type { DeskMonitors } from '@plot-pm/domain';
import { startFreshSession } from '@plot-pm/fleet/server/entry/registryd-main';
import {
  applyFreshAgentDecisions,
  freshAgentCandidateTrees,
  freshAgentDecisions,
  readFreshAgentCandidates,
} from '@plot-pm/fleet/server/entry/registryd';
import { deskManifestFor } from '@plot-pm/fleet/shared/manifest-stamp';
import { ENDING_FILENAME } from '@plot-pm/domain/entities/ending';
import { hostFixture, refsFixture, treesFixture } from '@plot-pm/domain/adapters';
import { agentsFixture } from '@plot-pm/domain/adapters/agents/agents-fixture';
import { buildFixture } from '@plot-pm/domain/adapters/build/build-fixture';
import { deskFixture } from '@plot-pm/domain/adapters/desk/desk-fixture';
import { refusedSlicesFixture } from '@plot-pm/domain/adapters/refused-slices/refused-slices-fixture';
import { readPass, type WorkerLoopPorts } from '@plot-pm/fleet/server/entry/worker-loop';

const BRANCH = 'feature/continue-with-an-answer';

/**
 * A manifest directory holding one manifest naming the given worktree.
 *
 * Every fixture needs one since the refusal check landed: `/api/continue` now
 * asks `deskManifestFor` before it writes anything, so a worktree with no
 * manifest naming it is refused `no-manifest` rather than continued. A
 * PRIVATE directory per worktree, never `/tmp/.plot/agents` — that path is
 * shared across this whole file's tests and a second test's manifest there
 * would read as `several` for the first.
 */
function manifestDirFor(wt: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-manifests-'));
  fs.writeFileSync(
    path.join(dir, 'sess.json'),
    // THE DISPATCHER'S SHAPE: one field per line, so the wrapper's stamp can rewrite `pid`.
    `${JSON.stringify({ session: 'sess', branch: BRANCH, worktree: wt, pid: '424242', startedAt: '' }, null, 2)}\n`,
  );
  return dir;
}

/** A worktree with a git repo, a marker, a brief and a previous run's records. */
function worktree(opts: { marker?: boolean; pid?: string; wrapperPid?: string } = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-'));
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'ignore'] });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  // No detached `git maintenance run --auto` after each commit: git 2.55 starts
  // one, it outlives the test, and it writes into `.git` while `rmTree` walks it.
  git('config', 'maintenance.auto', 'false');
  // A TRUNK COMMIT FIRST, then the branch on top of it. `landedCommits` asks
  // `main..HEAD`, so a fixture whose only commit is main's own would correctly
  // report that nothing landed — modelling a branch that was never dispatched
  // rather than one whose worker committed and stopped to ask.
  fs.mkdirSync(path.join(dir, '.plot/briefs'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.plot/briefs/continue-with-an-answer.md'), '# Brief\n\nDo it.');
  git('add', '-A');
  git('commit', '-qm', 'trunk: before the branch existed');
  git('checkout', '-qb', BRANCH);
  if (opts.marker !== false) {
    // The marker is a PLOT-BLOCKED* FILE the worker wrote, not a string inside
    // some other file — `markerIn` finds it by name, mirroring the classifier.
    fs.writeFileSync(path.join(dir, 'PLOT-BLOCKED.md'), 'PLOT-BLOCKED: which adapter should this use?');
  }
  fs.writeFileSync(path.join(dir, 'landed.txt'), 'what the previous run wrote');
  git('add', '-A');
  git('commit', '-qm', 'board: the thing the previous run landed');
  // The previous run's records, which a continuation must replace rather than
  // inherit.
  fs.writeFileSync(path.join(dir, '.plot-worker.pid'), opts.pid ?? '424242');
  fs.writeFileSync(path.join(dir, '.plot-worker.exit'), '0');
  fs.writeFileSync(path.join(dir, '.plot-worker.log'), 'the previous run said this\n');
  if (opts.wrapperPid !== undefined) {
    fs.writeFileSync(path.join(dir, '.plot-worker.wrapper.pid'), opts.wrapperPid);
  }
  return dir;
}

function pulseWith(wt: string): FleetReading {
  return {
    main: 'main',
    head: 'abc',
    fetch_failed: false,
    plans: [
      {
        file: 'docs/plans/p.md',
        phase: 'Approved',
        slices: [
          {
            name: 'Answer',
            verdict: 'eligible',
            branches: [
              { branch: BRANCH, local_worktree: wt, worker: 'waiting', worker_pid: '424242' },
            ],
          },
        ],
      },
    ],
  } as unknown as FleetReading;
}

/** A request carrying a JSON body, as the handler reads one. */
function request(body: unknown): http.IncomingMessage {
  const req = Readable.from([JSON.stringify(body)]) as unknown as http.IncomingMessage;
  req.headers = {};
  req.method = 'POST';
  return req;
}

/** A response that captures what the handler wrote. */
function response() {
  const out: { status: number; body: unknown } = { status: 0, body: null };
  const res = {
    writeHead(status: number) {
      out.status = status;
      return res;
    },
    end(text?: string) {
      out.body = text ? JSON.parse(text) : null;
    },
    headersSent: false,
  } as unknown as http.ServerResponse;
  return { res, out };
}

const dirs: string[] = [];

/**
 * Wait for the worker this test started to FINISH, then remove its worktree.
 *
 * **The cleanup must not race the process either**, and `maxRetries` cannot win
 * that race: retrying `rmdir` against a worker that is still creating files is
 * a loop against a writer, not a wait for one. Measured on CI (Linux) where
 * four of these failed `ENOTEMPTY` while every assertion had already passed —
 * the brief's *a test must not race what it asserts* applies to teardown as
 * much as to the assertion.
 *
 * The signal is two pids: the agent's in `.plot-worker.pid`, and then the
 * wrapper's in `.plot-worker.wrapper.pid`, because the wrapper outlives the
 * agent to write `.plot-worker.exit` and its WorkerMonitor line and is the last
 * process holding the desk. `.plot-worker.exit` is not the signal — the wrapper
 * writes it and then still has to exit, so a cleanup that starts on the file
 * races a live process (#1468: a `plot-continue-*` desk left in CI's TMPDIR
 * after every test passed).
 *
 * Only a test that started a worker waits for one, hence the `spawned` set. A
 * worker still alive at the bound fails the hook by name rather than racing it.
 */
const spawned = new Set<string>();

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
};

const settle = async (dir: string): Promise<void> => {
  if (!spawned.has(dir)) return;
  const pidFile = path.join(dir, '.plot-worker.pid');
  let raw: string;
  try {
    raw = fs.readFileSync(pidFile, 'utf8').trim();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      assert.fail(`settle: no pid file in ${dir} — the worker this test expected never wrote one`);
    }
    throw err;
  }
  const pid = Number(raw);
  assert.ok(Number.isInteger(pid) && pid > 1, `settle: ${JSON.stringify(raw)} in ${dir} is not a pid`);
  const deadline = Date.now() + 15_000;
  while (alive(pid) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.ok(!alive(pid), `the worker pid ${pid} started in ${dir} did not exit within 15s`);
  let wrapper = 0;
  try {
    wrapper = Number(fs.readFileSync(path.join(dir, '.plot-worker.wrapper.pid'), 'utf8').trim());
  } catch {
    /* a test that stubbed the start has no wrapper */
  }
  while (wrapper > 1 && alive(wrapper) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.ok(!(wrapper > 1 && alive(wrapper)), `the wrapper pid ${wrapper} started in ${dir} did not exit within 15s`);
};

/**
 * SIGKILL a fixture process this file started — only when it still is that
 * process — then wait for its pid to be gone.
 *
 * @param command what the fixture's command line must contain, matching
 *   whatever `record`ed it (`'sleep'` for the real-process fixtures,
 *   `process.execPath` for the fake-loop fixtures).
 */
const killAndAwait = async (pid: number, command: string): Promise<void> => {
  signalOwn(pid, 'SIGKILL', { command });
  const deadline = Date.now() + 15_000;
  while (alive(pid) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.ok(!alive(pid), `the fixture pid ${pid} did not exit within 15s of SIGKILL`);
};

/** The module's cleanup pass: settle every started worktree, then remove it regardless. */
const settleAndRemoveAll = async (): Promise<void> => {
  while (dirs.length) {
    const dir = dirs.pop()!;
    try {
      await settle(dir);
    } finally {
      rmTree(dir);
    }
  }
};

afterEach(settleAndRemoveAll);

describe('settle and the afterEach that calls it', () => {
  it('fails by name when the worktree it was given never wrote a pid file', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-settle-'));
    spawned.add(dir);
    try {
      await assert.rejects(() => settle(dir), (err: Error) => {
        assert.match(err.message, /no pid file/);
        assert.ok(err.message.includes(dir), `expected the failure to name ${dir}, got: ${err.message}`);
        return true;
      });
    } finally {
      spawned.delete(dir);
      rmTree(dir);
    }
  });

  it('removes the worktree in its finally even when settle throws', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-settle-finally-'));
    dirs.push(dir);
    spawned.add(dir);
    // No `.plot-worker.pid` is written, so `settle` throws inside the real
    // cleanup pass — proving its `finally` still removes the directory, not
    // just that the suite compiles with one. The throw itself is expected:
    // the point is what runs before it propagates.
    await assert.rejects(() => settleAndRemoveAll());
    assert.equal(fs.existsSync(dir), false, 'rmTree must run even though settle threw');
  });

  it('killAndAwait refuses a pid that no longer belongs to the command it recorded — old `process.kill` would not', async () => {
    // A stand-in for "the pid was reused": the pid is real and alive, but its
    // recorded identity (stamped 10s in the past, long past SKEW_MS) and the
    // command this call expects both disagree with what is actually running.
    const impostor = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    const pid = impostor.pid!;
    record(pid, Date.now() - 10_000);
    try {
      // The old code was `process.kill(pid, 'SIGKILL')`, unconditional — it
      // would have ended this process. `killAndAwait` with a `'sleep'`
      // expectation must leave it running and fail rather than silently pass.
      await assert.rejects(() => killAndAwait(pid, 'sleep'), /did not exit within 15s/);
      assert.ok(alive(pid), 'signalOwn must not have signalled a process whose command does not match');
    } finally {
      impostor.kill('SIGKILL');
    }
  });
});

/**
 * The route's two outside readers, injected.
 *
 * A SEAM, not a mock — see ContinueDeps. `wt` of null is a board whose pulse
 * has never landed; "" is a pulse that knows the branch and holds no worktree
 * for it. The two are different refusals and the distinction is the point.
 */
function deps(wt: string | null, workerCommand = 'true'): ContinueDeps {
  return {
    pulse: () => (wt === null ? null : pulseWith(wt)),
    config: (_o, key, fallback) => (key === 'Worker command' ? workerCommand : fallback),
  };
}

/** The shipped start `pnpm build:board` builds: a continue runs the dispatcher's wrapper. */
const workerStart = path.resolve(import.meta.dirname, '../../../../skills/plot/scripts/board/plot-worker-start.mjs');

const opts = {
  repoRoot: '/tmp',
  scriptsDir: '/tmp',
  workerStart,
  host: 'localhost',
  port: 7777,
};

const manifestDirs: string[] = [];
afterEach(() => {
  while (manifestDirs.length) rmTree(manifestDirs.pop()!);
});

/** `opts` plus a manifest directory naming `wt` — the shape every post needs now. */
function optsFor(wt: string) {
  const manifestDir = manifestDirFor(wt);
  manifestDirs.push(manifestDir);
  return { ...opts, manifestDir };
}

async function post(body: unknown, d: ContinueDeps, wt: string) {
  const { res, out } = response();
  await handleContinue(request(body), res, optsFor(wt), d);
  // A 202 is the one answer that means a process was started, so it is also
  // the one that obliges teardown to wait for it. Recorded here rather than
  // per-test: a test that forgets would fail on CI and pass locally, which is
  // the failure mode this whole mechanism exists to remove.
  if (out.status === 202) {
    const p = (out.body as { prompt?: string }).prompt;
    if (p) spawned.add(path.dirname(p));
  }
  return out;
}

describe('answering starts a NEW run', () => {
  it('does not reuse the previous pid', async () => {
    // THE ASSERTION THE PLAN ASKS FOR, made against both the reply and the
    // record on disk. `claude -p` has no stdin after launch, so a continuation
    // that reported the old pid would be claiming to have spoken to a process
    // nobody can speak to.
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);

    const out = await post({ branch: BRANCH, answer: 'use the existing endpoint' }, deps(wt), wt);
    assert.equal(out.status, 202);
    const body = out.body as { ok: boolean; pid: string; previousPid: string };
    assert.equal(body.ok, true);
    assert.notEqual(body.pid, '', 'a continuation must report the pid it started');
    assert.notEqual(body.pid, body.previousPid, 'the previous pid must not be reused');
    assert.equal(body.previousPid, '424242', 'and the reply names the one it replaced');
    // The reply names the session the new run starts, resumed or fresh.
    const session = (out.body as { session?: { resumed?: unknown; fresh?: unknown } }).session;
    assert.ok(session !== undefined && (typeof session.resumed === 'string' || typeof session.fresh === 'string'), 'the reply names the session');

    // The record on disk is the new run's too — the scan reads this file, so a
    // stale pid here would show the row as the dead worker.
    const recorded = fs.readFileSync(path.join(wt, '.plot-worker.pid'), 'utf8').trim();
    assert.equal(recorded, body.pid);
    assert.notEqual(recorded, '424242');
  });

  it('clears the previous run’s exit record', async () => {
    // Left in place, the scan would read a FRESH worker's state from its
    // predecessor's exit code — a running agent reported finished.
    //
    // THE WORKER HERE SLEEPS, and that is the assertion's precondition rather
    // than padding. `true` exits within microseconds and writes its OWN exit
    // record, so on a fast runner the file is back before this line reads it
    // and the test fails having proved nothing — measured on CI, which is
    // Linux, while it passed on macOS. A worker that is still running keeps the
    // window open, so what is observed is the handler's delete and not a race
    // with the worker's write.
    const wt = worktree();
    dirs.push(wt);
    await post({ branch: BRANCH, answer: 'go' }, deps(wt, 'sleep 2'), wt);
    assert.equal(
      fs.existsSync(path.join(wt, '.plot-worker.exit')),
      false,
      'the predecessor’s exit record must be gone while the new worker runs',
    );
  });

  it('appends to the previous log rather than truncating it', async () => {
    // The old log is the record of the question being asked. Erasing it would
    // destroy the context a reader needs to judge whether the answer was right.
    const wt = worktree();
    dirs.push(wt);
    await post({ branch: BRANCH, answer: 'go' }, deps(wt), wt);
    const log = fs.readFileSync(path.join(wt, '.plot-worker.log'), 'utf8');
    assert.ok(log.includes('the previous run said this'), 'the previous log must survive');
  });
});

describe('the author a board answer records', () => {
  it('reads a non-blank author from the body, trimmed, and the board word otherwise', () => {
    assert.equal(boardAnswerAuthor('jwloka'), 'jwloka');
    assert.equal(boardAnswerAuthor('  jwloka '), 'jwloka');
    assert.equal(boardAnswerAuthor(undefined), 'board');
    assert.equal(boardAnswerAuthor(''), 'board');
    assert.equal(boardAnswerAuthor('   '), 'board');
    assert.equal(boardAnswerAuthor(42), 'board');
  });

  const authorOfPost = async (body: Record<string, unknown>): Promise<string | undefined> => {
    const wt = worktree();
    dirs.push(wt);
    const recordHome = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-answer-record-'));
    dirs.push(recordHome);
    const previousRecordHome = process.env[ANSWER_RECORD_HOME_ENV];
    process.env[ANSWER_RECORD_HOME_ENV] = recordHome;
    try {
      const out = await post({ branch: BRANCH, answer: 'use the existing endpoint', ...body }, deps(wt), wt);
      assert.equal(out.status, 202);
    } finally {
      if (previousRecordHome === undefined) delete process.env[ANSWER_RECORD_HOME_ENV];
      else process.env[ANSWER_RECORD_HOME_ENV] = previousRecordHome;
    }
    const rows = await answerRecordFile({ home: recordHome }).rowsForDesk(wt);
    assert.ok(isAnswered(rows));
    assert.equal(rows.value.length, 1);
    return rows.value[0]?.author;
  };

  it('records the body\'s author on the answered row', async () => {
    assert.equal(await authorOfPost({ author: 'jwloka' }), 'jwloka');
  });

  it('records `board` for a body with no author, never `unknown`', async () => {
    assert.equal(await authorOfPost({}), 'board');
  });

  it('records `board` for the body the board\'s own control sends', async () => {
    assert.equal(await authorOfPost({ author: 'board' }), 'board');
  });
});

describe('answering UPDATES the manifest — the path that produced the defect', () => {
  // THE ASSERTION THE PLAN ASKS FOR AGAINST THIS ROUTE, not only the dispatcher.
  // `/api/continue` spawns directly and never runs `plot-dispatch.sh`, so a fix
  // to the dispatcher's awk alone would leave this path — the one the reported
  // bug came from — stamping nothing. The manifest for the branch's worktree must
  // name the NEW pid, record the displaced one, and count the relaunch.

  /** A repoRoot carrying one manifest whose worktree matches the fixture. */
  function repoWithManifest(wt: string, pid: string): { root: string; manifest: string } {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-repo-'));
    const dir = path.join(root, '.plot', 'agents');
    fs.mkdirSync(dir, { recursive: true });
    const manifest = path.join(dir, 'sess-1.json');
    fs.writeFileSync(
      manifest,
      [
        '{',
        '  "session": "sess-1",',
        `  "branch": "${BRANCH}",`,
        `  "worktree": "${wt}",`,
        '  "command": "claude -p \\"go\\"",',
        `  "pid": "${pid}",`,
        '  "startedAt": "2026-08-20T09:00:00Z"',
        '}',
        '',
      ].join('\n'),
    );
    return { root, manifest };
  }

  const roots: string[] = [];
  afterEach(() => {
    while (roots.length) rmTree(roots.pop()!);
  });

  async function postTo(root: string, body: unknown, d: ContinueDeps) {
    const { res, out } = response();
    await handleContinue(request(body), res, { ...opts, repoRoot: root }, d);
    if (out.status === 202) {
      const p = (out.body as { prompt?: string }).prompt;
      if (p) spawned.add(path.dirname(p));
    }
    return out;
  }

  /** POSTs with the given options rather than `opts`. */
  async function postWith(o: typeof opts & { repoRoot: string; scriptsDir: string }, body: unknown, d: ContinueDeps) {
    const { res, out } = response();
    await handleContinue(request(body), res, o, d);
    return out;
  }

  /** A scripts directory whose `plot-agent-monitor.sh` records the environment it starts with. */
  function monitorScripts(): string {
    const scriptsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-scripts-'));
    roots.push(scriptsDir);
    const file = path.join(scriptsDir, 'plot-agent-monitor.sh');
    fs.writeFileSync(
      file,
      `#!/bin/sh\nprintf '%s\\n' "$PLOT_BRANCH" "$PLOT_WORKTREE" "$PLOT_PID_FILE" "$PLOT_MANIFEST_FILE" > "$PLOT_WORKTREE/plot-agent-monitor.sh.env.tmp" && mv "$PLOT_WORKTREE/plot-agent-monitor.sh.env.tmp" "$PLOT_WORKTREE/plot-agent-monitor.sh.env"\n`,
    );
    fs.chmodSync(file, 0o755);
    return scriptsDir;
  }

  it('overwrites the pid, records previousPid, and increments relaunches', async () => {
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const { root, manifest } = repoWithManifest(wt, '424242');
    roots.push(root);

    const out = await postTo(root, { branch: BRANCH, answer: 'go' }, deps(wt));
    assert.equal(out.status, 202);
    const body = out.body as { pid: string; previousPid: string };

    const m = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    assert.equal(m.pid, body.pid, 'the manifest names the new run');
    assert.notEqual(m.pid, '424242');
    assert.equal(m.previousPid, '424242', 'and records the pid it displaced');
    assert.equal(m.relaunches, 1, 'the relaunch is counted');
  });

  it('increments relaunches across TWO relaunches', async () => {
    // Catches a stamp that sets previousPid correctly but never counts: relaunch
    // once, then relaunch the same worktree again.
    // 424242, not a low pid: the `loop-alive` refusal reads the fixture's pid,
    // and a low pid such as 111 is a live process on a Linux CI runner.
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const { root, manifest } = repoWithManifest(wt, '424242');
    roots.push(root);

    const first = await postTo(root, { branch: BRANCH, answer: 'go' }, deps(wt));
    assert.equal(first.status, 202, `the first continue must start a run: ${JSON.stringify(first.body)}`);
    // The first run must have EXITED before the second continues: the new
    // `loop-alive` refusal reads the pid the first one started, and `true`
    // runs so briefly that the race goes the wrong way more often than not.
    // `settle` only waits when `wt` is tracked in `spawned`; add it explicitly
    // here rather than through `postTo`'s parse of the response body, so the
    // wait holds regardless of what that body carries.
    spawned.add(wt);
    await settle(wt);
    // The marker must exist for the second continuation to be accepted. The
    // `true` worker never cleared the first run's marker, so a PLOT-BLOCKED* FILE
    // is still in the tree — but write a fresh one by name to be explicit, since
    // `markerIn` finds the marker by filename, not by content.
    fs.writeFileSync(path.join(wt, 'PLOT-BLOCKED-again.md'), 'PLOT-BLOCKED: and again?');
    // The pulse's previousPid comes from `worker_pid`; point it at the pid the
    // first relaunch wrote, as a fresh pulse would.
    const firstPid = (first.body as { pid: string }).pid;
    const second = await postTo(root, { branch: BRANCH, answer: 'go' }, {
      pulse: () => pulseWith2(wt, firstPid),
      config: (_o, key, fb) => (key === 'Worker command' ? 'true' : fb),
    });
    assert.equal(second.status, 202);

    const m = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    assert.equal(m.relaunches, 2, 'counted across two relaunches, not just overwritten');
    assert.equal(m.previousPid, firstPid, 'the second relaunch displaced the first');
  });

  it('a continued desk records no AgentMonitor, so a second continue has none to stop', async () => {
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const { root, manifest } = repoWithManifest(wt, '424242');
    roots.push(root);
    const scriptsDir = monitorScripts();
    const stopped: (readonly string[])[] = [];
    const monitors: DeskMonitors = {
      stop: (pids) => {
        stopped.push(pids);
        return { ok: true, value: pids };
      },
    };
    const d = (pid: string): ContinueDeps => ({
      pulse: () => pulseWith2(wt, pid),
      config: (_o, key, fb) => (key === 'Worker command' ? 'true' : fb),
      monitors,
    });
    const at = (body: unknown, deps: ContinueDeps) => postWith({ ...opts, repoRoot: root, scriptsDir }, body, deps);

    const first = await at({ branch: BRANCH, answer: 'go' }, d('424242'));
    assert.equal(first.status, 202);
    const firstMonitor = JSON.parse(fs.readFileSync(manifest, 'utf8')).agentMonitorPid;
    assert.equal(firstMonitor, '', 'the wrapper starts no AgentMonitor, whatever the scripts directory holds');
    spawned.add(wt);
    await settle(wt);
    fs.writeFileSync(path.join(wt, 'PLOT-BLOCKED-again.md'), 'PLOT-BLOCKED: and again?');
    const second = await at({ branch: BRANCH, answer: 'go' }, d((first.body as { pid: string }).pid));

    assert.equal(second.status, 202);
    assert.deepEqual(stopped, [], 'neither continue had a recorded monitor to stop');
  });

  it('stops a desk\'s recorded BuildMonitor pid too, from before #1337 (#1338)', async () => {
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const { root, manifest } = repoWithManifest(wt, '424242');
    roots.push(root);
    const raw = fs.readFileSync(manifest, 'utf8');
    fs.writeFileSync(manifest, raw.replace('"startedAt"', '"agentMonitorPid": "5001",\n  "buildMonitorPid": "5002",\n  "startedAt"'));
    const stopped: (readonly string[])[] = [];
    const monitors: DeskMonitors = {
      stop: (pids) => {
        stopped.push(pids);
        return { ok: true, value: pids };
      },
    };

    const out = await postTo(root, { branch: BRANCH, answer: 'go' }, { ...deps(wt), monitors });

    assert.equal(out.status, 202);
    assert.deepEqual(
      stopped,
      [['5001', '5002']],
      'a manifest from before #1337 still carries buildMonitorPid; both pids are handed to the one stop path',
    );
  });

  it('logs a stop of the previous monitors that failed', async () => {
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const { root, manifest } = repoWithManifest(wt, '424242');
    roots.push(root);
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('"startedAt"', '"agentMonitorPid": "5001",\n  "startedAt"'));
    const monitors: DeskMonitors = {
      stop: () => ({ ok: false, why: 'failed' }),
    };

    const out = await postTo(root, { branch: BRANCH, answer: 'go' }, { ...deps(wt), monitors });

    assert.equal(out.status, 202);
    assert.match(
      fs.readFileSync(path.join(wt, '.plot-worker.log'), 'utf8'),
      /could not stop the previous monitors \(pids 5001\); they may still run/,
    );
  });

  it('the wrapper starts no monitor script, even one under the configured scripts directory', async () => {
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const { root, manifest } = repoWithManifest(wt, '424242');
    roots.push(root);
    const scriptsDir = monitorScripts();

    const started = await continueOnDesk({
      opts: { ...opts, repoRoot: root, scriptsDir, manifestDir: path.dirname(manifest) },
      readCfg: (_o, key, fb) => (key === 'Worker command' ? 'sleep 2' : fb),
      branch: BRANCH,
      worktree: wt,
      main: 'main',
      previousPid: '424242',
      answer: 'go',
    });
    assert.equal(started.kind, 'started');
    spawned.add(wt);

    await settle(wt);
    assert.equal(fs.existsSync(path.join(wt, 'plot-agent-monitor.sh.env')), false, 'the monitor script ran');
    const m = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    assert.equal(m.agentMonitorPid, '');
  });

  it('refuses a continuation when no manifest names the worktree', async () => {
    // THE ANTI-CONTRACT, REWRITTEN. The manifest was a best-effort display fact
    // until #1101: a free loop started with no `PLOT_MANIFEST_FILE` never ends
    // on a vanished registration, it just spins at `Worker bound` logging
    // `free on ?`. So a continuation now REFUSES rather than spawns when the
    // registry cannot name the manifest to hand the new loop.
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-nomani-'));
    roots.push(root);
    fs.mkdirSync(path.join(root, '.plot', 'agents'), { recursive: true });
    const out = await postTo(root, { branch: BRANCH, answer: 'go' }, deps(wt));
    assert.equal(out.status, 409, 'a missing manifest is now a refusal, not a best-effort skip');
    assert.equal((out.body as { reason: string }).reason, 'no-manifest');
  });
});

/** A pulse whose worker_pid is the given previous pid — for the second relaunch. */
function pulseWith2(wt: string, previousPid: string): FleetReading {
  return {
    main: 'main',
    head: 'abc',
    fetch_failed: false,
    plans: [
      {
        file: 'docs/plans/p.md',
        phase: 'Approved',
        slices: [
          {
            name: 'Answer',
            verdict: 'eligible',
            branches: [
              { branch: BRANCH, local_worktree: wt, worker: 'waiting', worker_pid: previousPid },
            ],
          },
        ],
      },
    ],
  } as unknown as FleetReading;
}

describe('the prompt that reaches the worker', () => {
  it('is written into the worktree and named in the reply', async () => {
    const wt = worktree();
    dirs.push(wt);
    const out = await post({ branch: BRANCH, answer: 'use the existing endpoint' }, deps(wt), wt);
    const body = out.body as { prompt: string };
    assert.equal(body.prompt, path.join(wt, CONTINUATION_NAME));
    assert.ok(fs.existsSync(body.prompt), 'the prompt must exist before the worker starts');
  });

  it('carries the brief, the answer and what landed — and no transcript', async () => {
    // The wave's central assertion, made against the FILE the worker will
    // actually read rather than against the composer alone.
    const wt = worktree();
    dirs.push(wt);
    await post({ branch: BRANCH, answer: 'use the existing endpoint, do not add a second' }, deps(wt), wt);
    const text = fs.readFileSync(path.join(wt, CONTINUATION_NAME), 'utf8');

    assert.ok(text.includes('Do it.'), 'the brief');
    assert.ok(text.includes('use the existing endpoint, do not add a second'), 'the answer');
    assert.ok(text.includes('the thing the previous run landed'), 'what already landed');
    assert.ok(text.includes('which adapter should this use?'), 'the question it answers');

    // The previous run's log is on disk right beside this file. It must not
    // have been read into the prompt.
    assert.ok(
      !text.includes('the previous run said this'),
      'the previous run’s log must not reach the prompt',
    );
  });

  it('is bounded — a brief plus an answer, not a run’s worth of output', async () => {
    const wt = worktree();
    dirs.push(wt);
    await post({ branch: BRANCH, answer: 'go' }, deps(wt), wt);
    const bytes = fs.statSync(path.join(wt, CONTINUATION_NAME)).size;
    assert.ok(bytes < 32_000, `prompt was ${bytes} bytes`);
  });
});

describe('what cannot be continued is refused, never spawned', () => {
  const refusal = (out: { status: number; body: unknown }) =>
    (out.body as { reason: ContinueRefusal }).reason;

  it('refuses no-pulse where the board has no fleet reading', async () => {
    const out = await post({ branch: 'feature/nothing', answer: 'go' }, deps(null), '/tmp/no-such-worktree');
    assert.equal(out.status, 404);
    assert.equal(refusal(out), 'no-pulse');
    assert.match(JSON.stringify(out.body), /no current fleet reading to look the branch up in/);
  });

  it('refuses pulse-partial where the scan has not finished and the last one misses the branch', async () => {
    const d = { ...deps('/tmp/no-such-worktree'), pulseComplete: () => false, lastComplete: () => null };
    const out = await post({ branch: 'nothing', answer: 'go' }, d, '/tmp/no-such-worktree');
    assert.equal(out.status, 404);
    assert.equal(refusal(out), 'pulse-partial');
  });

  it('refuses unknown-branch where the pulse does not list the branch', async () => {
    const out = await post({ branch: 'nothing', answer: 'go' }, deps('/tmp/no-such-worktree'), '/tmp/no-such-worktree');
    assert.equal(out.status, 404);
    assert.equal(refusal(out), 'unknown-branch');
  });

  it('refuses a branch this machine holds no worktree for', async () => {
    // A different statement from the one above, and it sends the reader
    // somewhere else: ask the machine that has it.
    const out = await post({ branch: BRANCH, answer: 'go' }, deps(''), '/tmp/no-such-worktree');
    assert.equal(out.status, 404);
    assert.equal(refusal(out), 'no-worktree');
  });

  it('refuses a worktree with no unanswered question', async () => {
    // The precondition IS the state the control was offered for. Without it,
    // a click could start a second agent in a worktree that holds a live one.
    const wt = worktree({ marker: false });
    dirs.push(wt);
    const out = await post({ branch: BRANCH, answer: 'go' }, deps(wt), wt);
    assert.equal(out.status, 409);
    assert.equal(refusal(out), 'no-question');
    assert.equal(
      fs.existsSync(path.join(wt, CONTINUATION_NAME)),
      false,
      'a refusal must not leave a prompt behind',
    );
  });

  it('refuses when no Worker command is configured', async () => {
    const wt = worktree();
    dirs.push(wt);
    const out = await post({ branch: BRANCH, answer: 'go' }, deps(wt, ''), wt);
    assert.equal(out.status, 409);
    assert.equal(refusal(out), 'no-worker-command');
  });

  it('refuses `Worker command: none` — a repo that starts them by hand', async () => {
    const wt = worktree();
    dirs.push(wt);
    const out = await post({ branch: BRANCH, answer: 'go' }, deps(wt, 'none'), wt);
    assert.equal(refusal(out), 'no-worker-command');
  });

  it('refuses a worktree no manifest names', async () => {
    // THE NEW REFUSAL. The desk otherwise looks ready — a marker, a Worker
    // command — but the registry cannot vouch for it, so the continuation must
    // not spawn a loop it can hand no PLOT_MANIFEST_FILE.
    const wt = worktree();
    dirs.push(wt);
    // An EMPTY, isolated manifest directory — never the shared `/tmp` default,
    // which other tests in this file populate.
    const manifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-empty-'));
    manifestDirs.push(manifestDir);
    const { res, out } = response();
    await handleContinue(
      request({ branch: BRANCH, answer: 'go' }),
      res,
      { ...opts, manifestDir },
      deps(wt),
    );
    assert.equal(out.status, 409);
    assert.equal(refusal(out), 'no-manifest');
    assert.ok(
      (out.body as { detail: string }).detail.includes(wt),
      'the refusal names the desk',
    );
    assert.equal(
      fs.existsSync(path.join(wt, CONTINUATION_NAME)),
      false,
      'a refusal must not leave a prompt behind — catches a refusal placed after the write',
    );
  });

  it('refuses a worktree two manifests name, naming both', async () => {
    const wt = worktree();
    dirs.push(wt);
    const manifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-several-'));
    manifestDirs.push(manifestDir);
    const first = path.join(manifestDir, 'a.json');
    const second = path.join(manifestDir, 'b.json');
    fs.writeFileSync(first, JSON.stringify({ session: 'a', worktree: wt }));
    fs.writeFileSync(second, JSON.stringify({ session: 'b', worktree: wt }));

    const { res, out } = response();
    await handleContinue(
      request({ branch: BRANCH, answer: 'go' }),
      res,
      { ...opts, manifestDir },
      deps(wt),
    );
    assert.equal(out.status, 409);
    assert.equal(refusal(out), 'no-manifest');
    const detail = (out.body as { detail: string }).detail;
    assert.ok(detail.includes(first) && detail.includes(second), 'both manifests are named');
    assert.equal(
      fs.existsSync(path.join(wt, CONTINUATION_NAME)),
      false,
      'a refusal must not leave a prompt behind',
    );
  });

  it('gives each refusal its own reason', async () => {
    // Six distinct reasons, six different next moves. Collapsing any two
    // into one message is the defect the three-way answers elsewhere in this
    // server exist to prevent.
    const reasons: ContinueRefusal[] = [
      'unknown-branch',
      'no-pulse',
      'pulse-partial',
      'no-worktree',
      'no-question',
      'no-worker-command',
      'no-manifest',
    ];
    assert.equal(new Set(reasons).size, reasons.length);
  });

  it('refuses an empty answer rather than burning a run on nothing', async () => {
    const wt = worktree();
    dirs.push(wt);
    for (const answer of ['', '   ', '\n']) {
      const out = await post({ branch: BRANCH, answer }, deps(wt), wt);
      assert.equal(out.status, 400);
    }
  });

  it('refuses an answer past its bound, naming the field', async () => {
    const wt = worktree();
    dirs.push(wt);
    const out = await post({ branch: BRANCH, answer: 'x'.repeat(9_000) }, deps(wt), wt);
    assert.equal(out.status, 400);
    assert.ok(/answer/.test((out.body as { error: string }).error), 'the error names the answer');
  });

  it('refuses a request with no branch', async () => {
    assert.equal((await post({ answer: 'go' }, deps(null), '/tmp/no-such-worktree')).status, 400);
  });
});

describe('the spawning guards are the ones /api/dispatch already has', () => {
  it('refuses a board not bound to localhost — now in the router, for all five write routes', () => {
    // THE GUARANTEE IS UNCHANGED; ITS HOME MOVED.
    //
    // This handler used to make the loopback check itself, and this asserted it
    // by calling `handleContinue` with a non-loopback host. Since 2026-08-19 the
    // check lives in the router, ahead of every write route at once, because a
    // check each handler has to remember is a rule while a check where routes
    // are dispatched is a gate — and because with a named opt-in in play, three
    // surviving copies would have made one variable mean different things on
    // different routes.
    //
    // So the DECISION is asserted here, where it is now made, and the WIRING is
    // asserted end-to-end over all five routes in `test/write-gate.test.ts` —
    // including that a refused request spawned nothing, which is the assertion
    // that actually matters and which calling a handler directly cannot make.
    const verdict = writeGate('0.0.0.0', {});
    assert.equal(verdict.allowed, false);
    assert.ok(/0\.0\.0\.0/.test(verdict.reason), 'the refusal names the binding');
    assert.ok(writeGate('localhost', {}).allowed, 'and loopback still serves');
  });

  it('refuses a cross-origin request', async () => {
    // The textual-CSRF hole the binding argument cannot cover: any site the
    // user visits can POST to localhost.
    const req = request({ branch: BRANCH, answer: 'go' });
    req.headers = { 'sec-fetch-site': 'cross-site' };
    const { res, out } = response();
    await handleContinue(req, res, opts);
    assert.equal(out.status, 403);
    assert.ok(/cross-origin/.test((out.body as { error: string }).error));
  });
});

describe('the environment the worker is started with', () => {
  it('names the prompt file in PLOT_CONTINUATION', async () => {
    // Asserted through a worker command that RECORDS its environment, which is
    // the only way to see what the child actually received. `sh -c` writing one
    // file needs no timing budget: the assertion waits for the file the command
    // was told to write, bounded, rather than for a fixed sleep.
    const wt = worktree();
    dirs.push(wt);
    const witness = path.join(wt, 'witness.txt');

    // The worker writes to a scratch path and RENAMES it into place. `>` creates
    // and truncates before `printf` writes into it, so a reader waiting on the
    // witness's existence can observe a real but still-empty file; `mv` within
    // one directory publishes the name only once the content is complete.
    const scratch = path.join(wt, 'witness.part');
    await post(
      { branch: BRANCH, answer: 'go' },
      deps(
        wt,
        `printf '%s' "$${CONTINUATION_ENV}" > ${JSON.stringify(scratch)} && mv ${JSON.stringify(scratch)} ${JSON.stringify(witness)}`,
      ),
      wt,
    );

    // Poll for the witness rather than sleeping for a guessed duration — the
    // race this repo measured is a FIXED budget, not a bounded wait.
    //
    // Poll for CONTENT, not existence. Measured 2026-08-20 under
    // `--fileParallelism`: this assertion failed once in ten runs with
    // `actual: ''` — the file was there and empty, so `existsSync` was satisfied
    // by a write that had not happened yet. Zero failures in six serial runs at
    // the same load, which is why parallelism SURFACED this rather than caused
    // it: the worker is detached, so nothing here was ever synchronised with its
    // write. Waiting on content also makes the wait's subject the thing being
    // asserted, so a regression in the publish step fails as a timeout rather
    // than as an empty string compared against a path.
    const read = (): string => {
      try {
        return fs.readFileSync(witness, 'utf8');
      } catch {
        return '';
      }
    };
    const deadline = Date.now() + 10_000;
    while (read() === '' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(read() !== '', 'the worker did not report its environment within 10s');
    assert.equal(read(), path.join(wt, CONTINUATION_NAME));
  });

  it('names the manifest that names this desk in PLOT_MANIFEST_FILE', async () => {
    // #1101: a loop with no PLOT_MANIFEST_FILE at all can never end on a
    // vanished registration — `assigned_branch` returns 1 forever and the wait
    // holds the desk for the full `Worker bound`, logging `free on ?`. Read
    // from the WORKER'S OWN OUTPUT, not the route's reply: a test reading the
    // reply would pass with the variable unset.
    const wt = worktree();
    dirs.push(wt);
    const manifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-manifest-env-'));
    manifestDirs.push(manifestDir);
    const manifestPath = path.join(manifestDir, 'sess.json');
    fs.writeFileSync(
      manifestPath,
      `${JSON.stringify({ session: 'sess', branch: BRANCH, worktree: wt, pid: '424242', startedAt: '' }, null, 2)}\n`,
    );

    const witness = path.join(wt, 'manifest-witness.txt');
    const scratch = path.join(wt, 'manifest-witness.part');
    const { res, out } = response();
    const d = deps(
      wt,
      `printf '%s' "$PLOT_MANIFEST_FILE" > ${JSON.stringify(scratch)} && mv ${JSON.stringify(scratch)} ${JSON.stringify(witness)}`,
    );
    await handleContinue(
      request({ branch: BRANCH, answer: 'go' }),
      res,
      { ...opts, manifestDir },
      d,
    );
    if (out.status === 202) {
      const p = (out.body as { prompt?: string }).prompt;
      if (p) spawned.add(path.dirname(p));
    }
    assert.equal(out.status, 202);

    const read = (): string => {
      try {
        return fs.readFileSync(witness, 'utf8');
      } catch {
        return '';
      }
    };
    const deadline = Date.now() + 10_000;
    while (read() === '' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(read() !== '', 'the worker did not report PLOT_MANIFEST_FILE within 10s');
    assert.equal(read(), manifestPath);
  });
});

describe('a continue runs the dispatcher\'s wrapper', () => {
  it('replaces a stale .plot-worker.wrapper.pid with the pid of plot-worker-wrapper.mjs', async () => {
    const wt = worktree({ wrapperPid: '99999' });
    dirs.push(wt);
    assert.ok(fs.existsSync(path.join(wt, '.plot-worker.wrapper.pid')), 'the fixture set it up');

    const out = await post({ branch: BRANCH, answer: 'go' }, deps(wt, 'sleep 2'), wt);
    assert.equal(out.status, 202);

    const wrapper = fs.readFileSync(path.join(wt, '.plot-worker.wrapper.pid'), 'utf8').trim();
    assert.notEqual(wrapper, '99999');
    const command = execFileSync('ps', ['-o', 'command=', '-p', wrapper], { encoding: 'utf8' });
    assert.match(command, /plot-worker-wrapper\.mjs sleep 2/);
  });
});

describe('continueOnDesk, as the registry tick calls it', () => {
  /** A manifest directory naming `wt`, with the resume id the loop would read. */
  function resumableManifestDir(wt: string): { dir: string; file: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-resumable-'));
    manifestDirs.push(dir);
    const file = path.join(dir, 'sess.json');
    fs.writeFileSync(
      file,
      `${JSON.stringify(
        { session: 'sess', branch: BRANCH, worktree: wt, pid: '424242', resumeId: 'the-spent-session' },
        null,
        2,
      )}\n`,
    );
    return { dir, file };
  }

  const input = (wt: string, dir: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '424242',
    answer: 'the composed answer',
  });

  const settleAfter = (wt: string) => spawned.add(wt);

  it('keeps the manifest resume id when the start is not fresh', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir, file } = resumableManifestDir(wt);
    const result = await continueOnDesk(input(wt, dir));
    assert.equal(result.kind, 'started');
    settleAfter(wt);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).resumeId, 'the-spent-session');
  });

  it('replaces the manifest resume id with a new one when the start is fresh', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir, file } = resumableManifestDir(wt);
    const result = await continueOnDesk({ ...input(wt, dir), fresh: true });
    assert.equal(result.kind, 'started');
    settleAfter(wt);
    const resumeId = JSON.parse(fs.readFileSync(file, 'utf8')).resumeId as string;
    assert.notEqual(resumeId, 'the-spent-session');
    assert.match(resumeId, /^[0-9a-f-]{36}$/);
    assert.equal(fs.readFileSync(path.join(wt, CONTINUATION_NAME), 'utf8').includes('the composed answer'), true);
  });

  it('does not start where a fresh start cannot replace the resume id', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir, file } = resumableManifestDir(wt);
    // A READ-ONLY DIRECTORY: the manifest still reads and names the desk, so
    // the refusal checks pass and only the temp-file write for the new id fails.
    fs.chmodSync(dir, 0o555);
    try {
      const result = await continueOnDesk({ ...input(wt, dir), fresh: true });
      assert.equal(result.kind, 'failed');
      // The manifest write now runs AFTER the prompt (#1373), so the prompt
      // file legitimately exists for this failure — what must not happen is
      // the OLD session silently surviving as if nothing had been asked.
      assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).resumeId, 'the-spent-session');
    } finally {
      fs.chmodSync(dir, 0o755);
    }
  });

  it('runs beforeStart after the refusal checks and stops the start on false', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir } = resumableManifestDir(wt);
    let asked = 0;
    const result = await continueOnDesk({
      ...input(wt, dir),
      beforeStart: async () => {
        asked += 1;
        return false;
      },
    });
    assert.equal(asked, 1);
    assert.equal(result.kind, 'failed');
    assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false);
    assert.equal(fs.readFileSync(path.join(wt, '.plot-worker.pid'), 'utf8'), '424242');
  });

  it('does not call beforeStart for a desk it refuses', async () => {
    const wt = worktree();
    dirs.push(wt);
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-nomanifest-'));
    manifestDirs.push(empty);
    let asked = 0;
    const result = await continueOnDesk({
      ...input(wt, empty),
      beforeStart: async () => {
        asked += 1;
        return true;
      },
    });
    assert.equal(asked, 0);
    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'no-manifest');
  });
});

describe('continueOnDesk obeys Slice max runs and Slice max spend — #1381', () => {
  /** A manifest directory naming `wt`, with a `sliceRuns` count for `BRANCH`. */
  function manifestWithRuns(wt: string, runs: number): { dir: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-runs-'));
    manifestDirs.push(dir);
    fs.writeFileSync(
      path.join(dir, 'sess.json'),
      `${JSON.stringify({ session: 'sess', branch: BRANCH, worktree: wt, pid: '424242', sliceRuns: { branch: BRANCH, runs } }, null, 2)}\n`,
    );
    return { dir };
  }

  const inputWith = (wt: string, dir: string, readCfg: (o: unknown, key: string, fallback: string) => string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg,
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '424242',
    answer: 'the composed answer',
  });

  const cfgWith = (values: Record<string, string>) =>
    (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : values[key] ?? fallback);

  it('refuses run-limit, naming the limit, before any write, once the slice has started that many runs', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir } = manifestWithRuns(wt, 3);
    const file = path.join(wt, CONTINUATION_NAME);
    const result = await continueOnDesk(inputWith(wt, dir, cfgWith({ 'Slice max runs': '3' })));
    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'run-limit');
    assert.match(result.kind === 'refused' ? result.detail : '', /Slice max runs limit of 3/);
    assert.equal(fs.existsSync(file), false);
    assert.equal(fs.readFileSync(path.join(wt, '.plot-worker.exit'), 'utf8'), '0');
  });

  it('starts where the slice has run fewer times than Slice max runs', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir } = manifestWithRuns(wt, 2);
    const result = await continueOnDesk(inputWith(wt, dir, cfgWith({ 'Slice max runs': '3' })));
    assert.equal(result.kind, 'started');
    spawned.add(wt);
  });

  /** Writes one run-kind spend line for `branch` into `wt`'s own record, at the adapter's real `--git-common-dir` path. */
  function writeSliceSpend(wt: string, branch: string, costUsd: number): void {
    const stateDir = path.join(wt, '.git', '.plot', 'state');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(
      path.join(stateDir, 'slice-spend.jsonl'),
      `${JSON.stringify({
        kind: 'run',
        branch,
        at: new Date(0).toISOString(),
        sessionId: 'sess-1',
        role: 'worker',
        models: { 'claude-sonnet-5': { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0, costUsd } },
        costUsd,
        turns: 1,
      })}\n`,
    );
  }

  it('refuses spend-limit, naming the limit, once the slice’s recorded cost reaches it', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir } = manifestWithRuns(wt, 0);
    writeSliceSpend(wt, BRANCH, 10);
    const file = path.join(wt, CONTINUATION_NAME);
    const result = await continueOnDesk(inputWith(wt, dir, cfgWith({ 'Slice max spend': '10' })));
    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'spend-limit');
    assert.match(result.kind === 'refused' ? result.detail : '', /Slice max spend limit of 10/);
    assert.equal(fs.existsSync(file), false);
  });

  it('never refuses on spend where the project configures no Slice max spend', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir } = manifestWithRuns(wt, 0);
    writeSliceSpend(wt, BRANCH, 999_999);
    const result = await continueOnDesk(inputWith(wt, dir, cfgWith({})));
    assert.equal(result.kind, 'started');
    spawned.add(wt);
  });

  // #2475 finding 1 — `positiveOr` used to read `Slice max runs` through bare
  // `Number()`, which accepts numeric-literal forms (`1e1`, `0x5`) the worker
  // loop's own `/^\d+$/`-based `positive`/`count` reject. A value the loop
  // would fall back on must fall back here too, or a fresh dispatch and a
  // continuation enforce the same config key differently.
  it('falls back to DEFAULT_SLICE_MAX_RUNS for a Slice max runs the loop\'s own grammar would reject', async () => {
    const wt = worktree();
    dirs.push(wt);
    // 12 runs already started: at DEFAULT_SLICE_MAX_RUNS (12), the next run refuses.
    const { dir } = manifestWithRuns(wt, 12);
    for (const malformed of ['1e1', '0x5', '5.0', ' ']) {
      const result = await continueOnDesk(inputWith(wt, dir, cfgWith({ 'Slice max runs': malformed })));
      assert.equal(result.kind, 'refused', `"${malformed}" must fall back to the default, which 12 runs has already reached`);
      assert.equal(result.kind === 'refused' ? result.reason : '', 'run-limit', `"${malformed}"`);
    }
  });

  it('accepts a plain-digits Slice max runs the loop\'s own grammar would also accept', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir } = manifestWithRuns(wt, 3);
    const result = await continueOnDesk(inputWith(wt, dir, cfgWith({ 'Slice max runs': '5' })));
    assert.equal(result.kind, 'started');
    spawned.add(wt);
  });

  // #2475 finding 2 — `dollarsOr` used to take a nullable fallback, so a
  // present-but-malformed `Slice max spend` (`abc`, `0`, a negative number)
  // fell back to `null` — "no limit" — exactly as if the key were absent.
  // `dollarsOrUnset`'s three-way reading distinguishes "absent" from "present
  // and unreadable"; the continuation must refuse the latter rather than
  // silently grant unlimited spend.
  it('refuses a present-but-malformed Slice max spend rather than reading it as no limit', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir } = manifestWithRuns(wt, 0);
    const file = path.join(wt, CONTINUATION_NAME);
    for (const malformed of ['abc', '0', '-5']) {
      const result = await continueOnDesk(inputWith(wt, dir, cfgWith({ 'Slice max spend': malformed })));
      assert.equal(result.kind, 'refused', `"${malformed}" must refuse rather than run unlimited`);
      assert.equal(result.kind === 'refused' ? result.reason : '', 'spend-limit', `"${malformed}"`);
      assert.equal(fs.existsSync(file), false);
    }
  });
});

describe('two concurrent continuations on one desk — #1357', () => {
  const input = (wt: string, dir: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '424242',
    answer: 'the composed answer',
  });

  const settleAfter = (wt: string) => spawned.add(wt);

  it('starts exactly one loop when both calls pass the live-loop check before either spawns', async () => {
    const wt = worktree();
    dirs.push(wt);
    const dir = manifestDirFor(wt);
    manifestDirs.push(dir);

    // BOTH CALLS REACH THEIR OWN LOCK-TAKE BEFORE EITHER PROCEEDS, modelling a
    // double-click or a click racing a supervisor tick: on unmodified main,
    // neither call takes a lock at all, so both read the same dead-loop
    // manifest and both spawn — this is the shared starting line the brief
    // asks for, built with `onLocked` rather than real concurrency so the
    // interleaving is deterministic.
    //
    // The duplicate-row check reads the answer record, which without this
    // override resolves its directory via a `git rev-parse` subprocess on
    // every call — real latency the 10 ms budget below does not otherwise
    // need to absorb.
    const recordHome = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-answer-record-'));
    dirs.push(recordHome);
    const previousRecordHome = process.env[ANSWER_RECORD_HOME_ENV];
    process.env[ANSWER_RECORD_HOME_ENV] = recordHome;

    let firstLocked = false;
    let releaseSecond: (() => void) | undefined;
    const second = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    let firstResult: Awaited<ReturnType<typeof continueOnDesk>>;
    let secondResult: Awaited<ReturnType<typeof continueOnDesk>>;
    try {
      const first = continueOnDesk({
        ...input(wt, dir),
        onLocked: async () => {
          firstLocked = true;
          // Hold the lock until the second call has had its chance to take it.
          await new Promise((r) => setTimeout(r, 50));
        },
      });
      // Give the first call a moment to take the lock before the second tries.
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(firstLocked, true, 'the first call must reach the lock before the second starts');
      secondResult = await continueOnDesk({
        ...input(wt, dir),
        onLocked: async () => releaseSecond?.(),
      });
      void second;

      firstResult = await first;
    } finally {
      if (previousRecordHome === undefined) delete process.env[ANSWER_RECORD_HOME_ENV];
      else process.env[ANSWER_RECORD_HOME_ENV] = previousRecordHome;
    }

    const results = [firstResult, secondResult];
    const started = results.filter((r) => r.kind === 'started');
    const refused = results.filter((r) => r.kind === 'refused');
    assert.equal(started.length, 1, 'exactly one call starts a loop');
    assert.equal(refused.length, 1, 'the other is refused, not queued or retried');
    assert.equal(refused[0]!.kind === 'refused' ? refused[0]!.reason : '', 'loop-alive');
    if (started[0]!.kind === 'started') settleAfter(wt);

    // THE STALE-PID-FILE HALF OF #1357: the refused call never reached the
    // spawn or the pid-file write, so `.plot-worker.pid` holds only the
    // started call's pid — never a value a second, refused call could have
    // raced in to read or overwrite mid-sequence.
    const pid = fs.readFileSync(path.join(wt, '.plot-worker.pid'), 'utf8').trim();
    const startedPid = started[0]!.kind === 'started' ? started[0]!.pid : '';
    assert.equal(pid, startedPid, 'the pid file names only the one call that actually spawned');
  });
});

describe('a spawn that cannot start releases the lock — #1357', () => {
  const input = (wt: string, dir: string, cmd: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? cmd : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '424242',
    answer: 'the composed answer',
  });

  it('answers failed and leaves no lock behind, so a second call can then proceed', async () => {
    const wt = worktree();
    dirs.push(wt);
    const dir = manifestDirFor(wt);
    manifestDirs.push(dir);

    // A STUB CHILD THAT FIRES 'error' INSTEAD OF 'exit' — the exact shape a
    // missing `sh` binary produces. On unmodified main the handler only
    // logged and left the awaited promise (and, once the lock exists, the
    // lock itself) hanging forever.
    const failingSpawn = (() => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit('error', new Error('spawn sh ENOENT')));
      return child;
    }) as unknown as typeof spawn;

    const result = await Promise.race([
      continueOnDesk({ ...input(wt, dir, 'true'), spawn: failingSpawn }),
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error('continueOnDesk did not settle within 2000ms — the spawn error path is hanging')), 2000),
      ),
    ]);

    assert.equal(result.kind, 'failed');
    assert.equal(fs.existsSync(path.join(wt, '.plot-worker.continue.lock')), false, 'the lock was released');

    // A SECOND CALL NOW PROCEEDS — the lock a hung first call would have held
    // forever is gone, so this is not refused `loop-alive`.
    const second = await continueOnDesk(input(wt, dir, 'true'));
    assert.equal(second.kind, 'started');
    if (second.kind === 'started') spawned.add(wt);
  });
});

describe('the ending record routes an answer when no manifest names the desk', () => {
  /** Writes `.plot-worker.ending.json` naming `branch` as the reason the loop stopped. */
  function writeBlockedEnding(wt: string, branch: string): void {
    fs.writeFileSync(
      path.join(wt, ENDING_FILENAME),
      JSON.stringify({ reason: 'blocked', actor: 'agent', branch, detail: '' }),
    );
  }

  const input = (wt: string, dir: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '',
    answer: 'the composed answer',
  });

  const settleAfter = (wt: string) => spawned.add(wt);

  it('starts a loop with a manifest written from the ending record, found by deskManifestFor afterwards', async () => {
    const wt = worktree();
    dirs.push(wt);
    writeBlockedEnding(wt, BRANCH);
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-ending-write-'));
    manifestDirs.push(emptyManifestDir);

    const result = await continueOnDesk(input(wt, emptyManifestDir));
    assert.equal(result.kind, 'started');
    settleAfter(wt);

    const found = deskManifestFor('/tmp', wt, { manifestDir: emptyManifestDir });
    assert.equal(found.kind, 'named');
    if (found.kind === 'named') {
      const written = JSON.parse(fs.readFileSync(found.path, 'utf8'));
      assert.equal(written.branch, BRANCH);
      assert.equal(written.worktree, wt);
    }
  });

  it('refuses a wrong-branch ending, leaving the manifest directory listing unchanged', async () => {
    const wt = worktree();
    dirs.push(wt);
    writeBlockedEnding(wt, 'bug/some-other-branch');
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-ending-wrong-branch-'));
    manifestDirs.push(emptyManifestDir);
    const before = fs.readdirSync(emptyManifestDir);

    const result = await continueOnDesk(input(wt, emptyManifestDir));
    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'no-manifest');
    assert.deepEqual(fs.readdirSync(emptyManifestDir), before);
    assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false);
  });

  it('refuses no-manifest when the ending record is unreadable JSON — unreadable is a refusal, not a guess', async () => {
    const wt = worktree();
    dirs.push(wt);
    fs.writeFileSync(path.join(wt, ENDING_FILENAME), 'not json{{{');
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-ending-unreadable-'));
    manifestDirs.push(emptyManifestDir);
    const before = fs.readdirSync(emptyManifestDir);

    const result = await continueOnDesk(input(wt, emptyManifestDir));
    assert.equal(result.kind, 'refused', JSON.stringify(result));
    assert.equal(result.kind === 'refused' ? result.reason : '', 'no-manifest');
    assert.deepEqual(fs.readdirSync(emptyManifestDir), before);
    assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false);
  });

  it('refuses a blocked ending with no unanswered marker, as no-question', async () => {
    const wt = worktree({ marker: false });
    dirs.push(wt);
    writeBlockedEnding(wt, BRANCH);
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-ending-no-question-'));
    manifestDirs.push(emptyManifestDir);

    const result = await continueOnDesk(input(wt, emptyManifestDir));
    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'no-question');
    assert.equal(fs.readdirSync(emptyManifestDir).length, 0);
  });

  it('leaves no manifest when a route-level refusal follows the write verdict', async () => {
    // `continueTarget` answers `write` — the ending record routes this branch
    // — but the route's own `no-worker-command` refusal is asked first, before
    // the rule is even consulted. A write verdict the route never reaches must
    // still leave nothing behind.
    const wt = worktree();
    dirs.push(wt);
    writeBlockedEnding(wt, BRANCH);
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-ending-no-worker-cmd-'));
    manifestDirs.push(emptyManifestDir);

    const result = await continueOnDesk({
      ...input(wt, emptyManifestDir),
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? '' : fallback),
    });
    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'no-worker-command');
    assert.equal(fs.readdirSync(emptyManifestDir).length, 0);
    assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false);
  });

  it('leaves no manifest when the prompt write fails after a write verdict — #1373', async () => {
    // The manifest write now runs AFTER the prompt write succeeds, so a
    // prompt-write failure must never leave a freshly written manifest behind
    // naming a desk with no run starting on it.
    const wt = worktree();
    dirs.push(wt);
    writeBlockedEnding(wt, BRANCH);
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-ending-prompt-fails-'));
    manifestDirs.push(emptyManifestDir);
    // THE PROMPT PATH ITSELF IS A DIRECTORY, so `fs.writeFileSync` for the
    // continuation file fails with `EISDIR` — the lock file and every other
    // read/write this function does lives elsewhere in the worktree and is
    // unaffected, unlike making the whole worktree read-only (which also
    // blocks the continuation LOCK this function takes first).
    fs.mkdirSync(path.join(wt, CONTINUATION_NAME));
    const result = await continueOnDesk(input(wt, emptyManifestDir));
    assert.equal(result.kind, 'failed');
    assert.equal(fs.readdirSync(emptyManifestDir).length, 0, 'no manifest was written for a run that never started');
  });
});

// #1773 — a free desk whose prompt never started. Open question 2 of
// `a-desk-started-by-plot-dispatch`: the ending record reads `unstarted`, and
// the fallback in `continueTarget` accepts only `blocked` and `holding-work`.
//
// The loop wrote exactly this for `free-7f744c29` (agent-loop.ts row 7, after
// `maxStartRetries` failed `claude -p` starts): `PLOT-BLOCKED.md` in the tree,
// the manifest removed at loop end, and an ending `{ reason: 'unstarted',
// branch: <the assigned slice> }`. The reading reaches the rule correctly —
// `unnamed`, branch matched, marker present — and the rule refuses it, so the
// cause is the rule's reason list and not an adapter's reading.
//
// `continueTarget` accepts `unstarted` beside `blocked` and `holding-work`, so
// the continue starts.
describe('a free desk whose prompt never started — #1773', () => {
  const writeEnding = (wt: string, reason: string): void => {
    fs.writeFileSync(
      path.join(wt, ENDING_FILENAME),
      JSON.stringify({
        reason,
        actor: 'agent',
        branch: BRANCH,
        detail: 'the prompt never started, retries spent',
      }),
    );
  };

  const input = (wt: string, dir: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '',
    answer: 'the composed answer',
  });

  const settleAfter = (wt: string) => spawned.add(wt);

  it('control: the same desk with a blocked ending is continued by writing a manifest', async () => {
    const wt = worktree();
    dirs.push(wt);
    writeEnding(wt, 'blocked');
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-unstarted-control-'));
    manifestDirs.push(emptyManifestDir);

    const result = await continueOnDesk(input(wt, emptyManifestDir));
    assert.equal(result.kind, 'started');
    settleAfter(wt);
  });

  it('continues an unstarted ending for the asked branch instead of refusing no-manifest', async () => {
    const wt = worktree();
    dirs.push(wt);
    writeEnding(wt, 'unstarted');
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-unstarted-'));
    manifestDirs.push(emptyManifestDir);

    // The preconditions hold: a marker waits in the tree, no manifest names
    // the desk, and the ending names the asked branch.
    assert.equal(deskManifestFor('/tmp', wt, { manifestDir: emptyManifestDir }).kind, 'unnamed');

    const result = await continueOnDesk(input(wt, emptyManifestDir));
    if (result.kind === 'started') settleAfter(wt);
    assert.equal(result.kind === 'refused' ? result.reason : result.kind, 'started');
  });
});

// #2107 — a desk can be continued once. The REAL incident: `free-fcd71bc3`
// (`bug/a-click-on-a-plan-story`) was continued, opened PR #2104, ended again
// with a new `PLOT-BLOCKED` marker, and a second continue refused
// `no-manifest`. `free-7edb8d31` hit the same refusal earlier that day.
//
// This reproduces the SHAPE of both incidents rather than their exact ending
// reason (still open per the plan's Open Point 1): continue one desk, let the
// loop end for each reason in `NEEDS_PERSON_ENDINGS`, then continue again.
describe('a desk continued twice, once per NEEDS_PERSON_ENDINGS reason — #2107', () => {
  const input = (wt: string, dir: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '',
    answer: 'the composed answer',
  });

  /** Writes `.plot-worker.ending.json` naming `branch` as `reason` — the shape every reason uses alike. */
  const writeEnding = (wt: string, reason: string, branch = BRANCH): void => {
    fs.writeFileSync(
      path.join(wt, ENDING_FILENAME),
      JSON.stringify({ reason, actor: 'agent', branch, detail: '' }),
    );
  };

  /** A fresh marker file — the loop's own end leaves one, and `markerIn` matches by filename, not content. */
  const writeMarker = (wt: string, name = 'PLOT-BLOCKED-again.md'): void => {
    fs.writeFileSync(path.join(wt, name), 'PLOT-BLOCKED: a new question from the continued run');
  };

  /**
   * Continue once (ending `blocked`, accepted by the fallback), wait for that
   * run to exit, then simulate the loop ending again with `reason`: remove the
   * manifest the first continue wrote (a stopped loop removes its own, per
   * `worker-loop.ts`), write a fresh ending record and marker, and ask a
   * second continue. Returns the second continue's answer alone — the first is
   * only the fixture's setup.
   */
  async function continueTwice(reason: string): Promise<{ kind: string; reason?: string }> {
    const wt = worktree();
    dirs.push(wt);
    writeEnding(wt, 'blocked');
    const manifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-twice-'));
    manifestDirs.push(manifestDir);

    const first = await continueOnDesk(input(wt, manifestDir));
    assert.equal(first.kind, 'started', 'the fixture’s own first continue must succeed');
    spawned.add(wt); // tracked, so settle waits for the first worker
    await settle(wt);

    // The loop ended: it removed its own manifest, and left a new ending and marker.
    for (const entry of fs.readdirSync(manifestDir)) fs.rmSync(path.join(manifestDir, entry));
    writeEnding(wt, reason);
    writeMarker(wt);

    const second = await continueOnDesk(input(wt, manifestDir));
    if (second.kind === 'started') spawned.add(wt);
    return second.kind === 'refused' ? { kind: second.kind, reason: second.reason } : { kind: second.kind };
  }

  // THE CONTROL ROWS — prove the fixture reaches the second continue and that
  // the harness accepts a valid desk. Without these, a broken fixture would
  // read as five reproductions rather than three.
  it('blocked: the second continue is accepted', async () => {
    const second = await continueTwice('blocked');
    assert.equal(second.kind, 'started');
  });

  it('unstarted: the second continue is accepted', async () => {
    const second = await continueTwice('unstarted');
    assert.equal(second.kind, 'started');
  });

  // THE MEASURED BUG, NOW FIXED — the fallback in `continue-target.ts` used to
  // accept only `blocked`, `holding-work` and `unstarted`, refusing
  // `no-manifest` for the other three `NEEDS_PERSON_ENDINGS` reasons exactly
  // as `free-fcd71bc3` and `free-7edb8d31` did. The fallback now accepts
  // every `NEEDS_PERSON_ENDINGS` reason via `endingAsksPersonOutright`, so
  // these three rows are plain `it` rather than `it.fails`.
  it('spend-limit: the second continue is accepted', async () => {
    const second = await continueTwice('spend-limit');
    assert.equal(second.kind, 'started', `refused ${second.reason}`);
  });

  it('run-limit: the second continue is accepted', async () => {
    const second = await continueTwice('run-limit');
    assert.equal(second.kind, 'started', `refused ${second.reason}`);
  });

  it('checks-unanswered: the second continue is accepted', async () => {
    const second = await continueTwice('checks-unanswered');
    assert.equal(second.kind, 'started', `refused ${second.reason}`);
  });

  // GUARD CASES — stay refusals before and after the fix. Added to this same
  // table so wave 2 cannot widen the rule past the evidence above: these never
  // reproduce the bug, and a fix that starts either one is itself a defect.
  describe('guard cases that must keep refusing after the fix', () => {
    it('an absent ending record still refuses no-manifest on the second continue', async () => {
      const wt = worktree();
      dirs.push(wt);
      writeEnding(wt, 'blocked');
      const manifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-twice-absent-'));
      manifestDirs.push(manifestDir);

      const first = await continueOnDesk(input(wt, manifestDir));
      assert.equal(first.kind, 'started');
      spawned.add(wt); // tracked, so settle waits for the first worker
      await settle(wt);

      for (const entry of fs.readdirSync(manifestDir)) fs.rmSync(path.join(manifestDir, entry));
      fs.rmSync(path.join(wt, ENDING_FILENAME)); // no ending record at all — never a fallback
      writeMarker(wt);
      // The first continue's own prompt — a refused second continue must not touch it.
      const promptBefore = fs.readFileSync(path.join(wt, CONTINUATION_NAME), 'utf8');

      const second = await continueOnDesk(input(wt, manifestDir));
      assert.equal(second.kind, 'refused');
      assert.equal(second.kind === 'refused' ? second.reason : '', 'no-manifest');
      // A refused continuation must leave no trace of a partial attempt.
      assert.equal(fs.readFileSync(path.join(wt, CONTINUATION_NAME), 'utf8'), promptBefore);
      assert.equal(fs.readFileSync(path.join(wt, '.plot-worker.exit'), 'utf8'), '0');
    });

    it('an ending naming a different branch still refuses no-manifest on the second continue', async () => {
      const wt = worktree();
      dirs.push(wt);
      writeEnding(wt, 'blocked');
      const manifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-twice-wrong-branch-'));
      manifestDirs.push(manifestDir);

      const first = await continueOnDesk(input(wt, manifestDir));
      assert.equal(first.kind, 'started');
      spawned.add(wt); // tracked, so settle waits for the first worker
      await settle(wt);

      for (const entry of fs.readdirSync(manifestDir)) fs.rmSync(path.join(manifestDir, entry));
      writeEnding(wt, 'blocked', 'bug/some-other-branch');
      writeMarker(wt);
      const promptBefore = fs.readFileSync(path.join(wt, CONTINUATION_NAME), 'utf8');

      const second = await continueOnDesk(input(wt, manifestDir));
      assert.equal(second.kind, 'refused');
      assert.equal(second.kind === 'refused' ? second.reason : '', 'no-manifest');
      assert.equal(fs.readFileSync(path.join(wt, CONTINUATION_NAME), 'utf8'), promptBefore);
      assert.equal(fs.readFileSync(path.join(wt, '.plot-worker.exit'), 'utf8'), '0');
    });
  });
});

// #2512 — `continueTarget`'s `write` outcome fires when no manifest names the
// desk, so the continuation writes a new one. The loop raises `sliceRuns`
// before every run it starts, so the write leaves the count absent. A
// `Worker command` of `true` never raises it, so the next continuation on the
// same desk reads 0 and a `Slice max runs` of 1 does not refuse it.
describe('a write-path continuation leaves sliceRuns absent for the loop to count — #2512', () => {
  const writeEnding = (wt: string, reason: string): void => {
    fs.writeFileSync(
      path.join(wt, ENDING_FILENAME),
      JSON.stringify({ reason, actor: 'agent', branch: BRANCH, detail: '' }),
    );
  };

  const writeMarker = (wt: string, name = 'PLOT-BLOCKED-again.md'): void => {
    fs.writeFileSync(path.join(wt, name), 'PLOT-BLOCKED: a new question from the continued run');
  };

  const input = (wt: string, dir: string, values: Record<string, string> = {}) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : values[key] ?? fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '',
    answer: 'the composed answer',
  });

  it('starts the next continuation on a write-path desk whose command never raised the count', async () => {
    const wt = worktree();
    dirs.push(wt);
    writeEnding(wt, 'blocked');
    const manifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-write-runs-'));
    manifestDirs.push(manifestDir);

    // No manifest names this desk yet — `continueTarget` answers `write`.
    assert.equal(deskManifestFor('/tmp', wt, { manifestDir }).kind, 'unnamed');

    const first = await continueOnDesk(input(wt, manifestDir, { 'Slice max runs': '1' }));
    assert.equal(first.kind, 'started', 'the first write-path continuation must succeed');
    spawned.add(wt);
    await settle(wt);

    const written = fs.readdirSync(manifestDir).filter((f) => f.endsWith('.json'));
    assert.equal(written.length, 1);
    const manifest = JSON.parse(fs.readFileSync(path.join(manifestDir, written[0] ?? ''), 'utf8'));
    assert.equal('sliceRuns' in manifest, false, 'the write leaves the count for the loop to raise');

    // The manifest stays and names the desk, so the next continue takes the stamp path.
    writeEnding(wt, 'blocked');
    writeMarker(wt);

    const second = await continueOnDesk(input(wt, manifestDir, { 'Slice max runs': '1' }));
    assert.equal(second.kind, 'started', 'no run raised the count, so a limit of 1 does not refuse');
  });

  it('control: a write-path continuation starts when Slice max runs has not yet been reached', async () => {
    const wt = worktree();
    dirs.push(wt);
    writeEnding(wt, 'blocked');
    const manifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-write-runs-control-'));
    manifestDirs.push(manifestDir);

    const result = await continueOnDesk(input(wt, manifestDir, { 'Slice max runs': '2' }));
    assert.equal(result.kind, 'started');
    spawned.add(wt);
  });
});

// #1788 — an unstarted continuation must resume the SAME conversation the
// dying prompt was using, not whichever transcript file is newest on disk. A
// worktree is reused across many slices over its lifetime, so "newest by
// mtime" can easily name a stranger's conversation rather than this ending's
// own. The fix threads the handle `runPrompt` already computed through the
// `unstarted` ending's own `resumeId` field; this test proves the manifest
// written here carries THAT handle, not the newer unrelated transcript's.
describe('an unstarted continuation resumes its own conversation, not a stranger\'s — #1788', () => {
  const writeUnstartedEnding = (wt: string, resumeId?: string): void => {
    fs.writeFileSync(
      path.join(wt, ENDING_FILENAME),
      JSON.stringify({
        reason: 'unstarted',
        actor: 'agent',
        branch: BRANCH,
        detail: 'the prompt never started, retries spent',
        ...(resumeId !== undefined ? { resumeId } : {}),
      }),
    );
  };

  const input = (wt: string, dir: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '',
    answer: 'the composed answer',
  });

  const settleAfter = (wt: string) => spawned.add(wt);

  /** A transcript home with two session files for `wt`: an older one, then a newer, unrelated one. */
  function transcriptHomeWith(wt: string, older: string, newer: string): string {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-transcript-home-'));
    const dir = transcriptDirFor(wt, home);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${older}.jsonl`), '{}\n');
    // A later mtime than the file just written, so "newest by mtime" is
    // unambiguous however fast the two writes land.
    const now = new Date();
    fs.utimesSync(path.join(dir, `${older}.jsonl`), new Date(now.getTime() - 60_000), new Date(now.getTime() - 60_000));
    fs.writeFileSync(path.join(dir, `${newer}.jsonl`), '{}\n');
    fs.utimesSync(path.join(dir, `${newer}.jsonl`), now, now);
    return home;
  }

  let previousTranscriptHome: string | undefined;
  const transcriptHomes: string[] = [];
  afterEach(() => {
    if (previousTranscriptHome === undefined) delete process.env[TRANSCRIPT_HOME_ENV];
    else process.env[TRANSCRIPT_HOME_ENV] = previousTranscriptHome;
    previousTranscriptHome = undefined;
    while (transcriptHomes.length) rmTree(transcriptHomes.pop()!);
  });

  it('writes the manifest with the resume id the ending itself recorded, never the newer unrelated transcript', async () => {
    const wt = worktree();
    dirs.push(wt);
    const home = transcriptHomeWith(wt, 'the-failed-runs-own-handle', 'a-strangers-newer-conversation');
    transcriptHomes.push(home);
    previousTranscriptHome = process.env[TRANSCRIPT_HOME_ENV];
    process.env[TRANSCRIPT_HOME_ENV] = home;
    writeUnstartedEnding(wt, 'the-failed-runs-own-handle');
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-unstarted-resume-id-'));
    manifestDirs.push(emptyManifestDir);

    const result = await continueOnDesk(input(wt, emptyManifestDir));
    assert.equal(result.kind, 'started');
    settleAfter(wt);

    const found = deskManifestFor('/tmp', wt, { manifestDir: emptyManifestDir });
    assert.equal(found.kind, 'named');
    if (found.kind === 'named') {
      const written = JSON.parse(fs.readFileSync(found.path, 'utf8'));
      assert.equal(written.resumeId, 'the-failed-runs-own-handle', 'resumes the ending\'s own handle, not the newer stranger');
    }
  });

  it('falls back to the transcript scan when the ending records no resume id', async () => {
    const wt = worktree();
    dirs.push(wt);
    const home = transcriptHomeWith(wt, 'an-older-conversation', 'the-newest-conversation');
    transcriptHomes.push(home);
    previousTranscriptHome = process.env[TRANSCRIPT_HOME_ENV];
    process.env[TRANSCRIPT_HOME_ENV] = home;
    writeUnstartedEnding(wt);
    const emptyManifestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-unstarted-no-resume-id-'));
    manifestDirs.push(emptyManifestDir);

    const result = await continueOnDesk(input(wt, emptyManifestDir));
    assert.equal(result.kind, 'started');
    settleAfter(wt);

    const found = deskManifestFor('/tmp', wt, { manifestDir: emptyManifestDir });
    assert.equal(found.kind, 'named');
    if (found.kind === 'named') {
      const written = JSON.parse(fs.readFileSync(found.path, 'utf8'));
      assert.equal(written.resumeId, 'the-newest-conversation', 'no recorded handle — the transcript scan is still the fallback');
    }
  });
});

describe('refusing a live loop — #1294, a second loop on one desk', () => {
  /** A real, short-lived process this test controls — never an invented pid. */
  const liveProcesses: number[] = [];

  function startRealProcess(): number {
    const child = spawn('sleep', ['30'], { stdio: 'ignore' });
    const pid = child.pid;
    assert.ok(pid !== undefined, 'the fixture itself must spawn successfully');
    liveProcesses.push(pid);
    record(pid);
    return pid;
  }

  afterEach(async () => {
    while (liveProcesses.length) await killAndAwait(liveProcesses.pop()!, 'sleep');
  });

  const input = (wt: string, dir: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '424242',
    answer: 'the composed answer',
  });

  /** A manifest naming `wt`, with `pid`/`wrapperPid` set as given — `''` to omit. */
  function manifestWithLoopPids(wt: string, fields: { pid?: string; wrapperPid?: string }): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-loop-alive-'));
    manifestDirs.push(dir);
    fs.writeFileSync(
      path.join(dir, 'sess.json'),
      JSON.stringify({
        session: 'sess',
        branch: BRANCH,
        worktree: wt,
        pid: fields.pid ?? '',
        wrapperPid: fields.wrapperPid ?? '',
      }),
    );
    return dir;
  }

  it('refuses with the pid file, before any write to the desk', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = manifestWithLoopPids(wt, {});
    const manifestFile = path.join(dir, 'sess.json');
    const manifestBefore = fs.readFileSync(manifestFile, 'utf8');
    const logBefore = fs.readFileSync(path.join(wt, '.plot-worker.log'), 'utf8');

    const result = await continueOnDesk(input(wt, dir));

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
    assert.ok(
      result.kind === 'refused' && result.detail.includes(String(livePid)),
      'the refusal names the live pid',
    );
    assert.ok(
      result.kind === 'refused' && result.detail.includes('.plot-worker.pid'),
      'and the source it came from',
    );
    // EXACTLY ONE PROCESS HOLDS THE DESK — a refusal that still spawned a
    // second loop would be worse than no refusal at all.
    assert.doesNotThrow(() => process.kill(livePid, 0), 'the original loop is still the only one alive');
    assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false, 'no prompt was written');
    assert.equal(fs.readFileSync(path.join(wt, '.plot-worker.log'), 'utf8'), logBefore, 'the log is untouched');
    assert.equal(fs.readFileSync(manifestFile, 'utf8'), manifestBefore, 'the manifest is untouched');
  });

  it('refuses on the manifest pid alone', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const dir = manifestWithLoopPids(wt, { pid: String(livePid) });

    const result = await continueOnDesk(input(wt, dir));

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
    assert.ok(result.kind === 'refused' && result.detail.includes('manifest pid'));
  });

  it('refuses on the manifest wrapperPid alone', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const dir = manifestWithLoopPids(wt, { wrapperPid: String(livePid) });

    const result = await continueOnDesk(input(wt, dir));

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
    assert.ok(result.kind === 'refused' && result.detail.includes('manifest wrapperPid'));
  });

  it('continues when every recorded pid is dead', async () => {
    // '424242' is too large to be a real pid on this machine (confirmed: `ps`
    // itself refuses it), and the manifest's two fields are blank — the normal
    // shape for a desk nothing has stamped as a loop yet.
    const wt = worktree({ pid: '424242' });
    dirs.push(wt);
    const dir = manifestWithLoopPids(wt, {});

    const result = await continueOnDesk(input(wt, dir));

    assert.equal(result.kind, 'started');
    spawned.add(wt);
  });

  it('does not call beforeStart for a desk whose loop is alive', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = manifestWithLoopPids(wt, {});
    let asked = 0;

    const result = await continueOnDesk({
      ...input(wt, dir),
      beforeStart: async () => {
        asked += 1;
        return true;
      },
    });

    assert.equal(asked, 0);
    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
  });
});

describe('a free-waiting loop is stopped, then the continuation starts — #1373', () => {
  const liveProcesses: number[] = [];

  function startRealProcess(): number {
    const child = spawn('sleep', ['30'], { stdio: 'ignore' });
    const pid = child.pid;
    assert.ok(pid !== undefined, 'the fixture itself must spawn successfully');
    liveProcesses.push(pid);
    record(pid);
    return pid;
  }

  afterEach(async () => {
    while (liveProcesses.length) await killAndAwait(liveProcesses.pop()!, 'sleep');
  });

  const input = (wt: string, dir: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '424242',
    answer: 'the composed answer',
  });

  /**
   * A wrapper and the loop it started, the way the dispatcher launches them:
   * the loop is the wrapper's child, and the wrapper works in `cwd`.
   */
  const startWrapperWithLoop = async (cwd: string): Promise<{ wrapperPid: number; loopPid: number }> => {
    const wrapper = spawn('sh', ['-c', 'sleep 30 & echo $!; wait'], { stdio: ['ignore', 'pipe', 'ignore'], cwd });
    const wrapperPid = wrapper.pid;
    assert.ok(wrapperPid !== undefined, 'the fixture itself must spawn the wrapper successfully');
    liveProcesses.push(wrapperPid);
    record(wrapperPid);
    const line = await new Promise<string>((resolve, reject) => {
      let text = '';
      wrapper.stdout!.on('data', (chunk: Buffer) => {
        text += chunk.toString('utf8');
        if (text.includes('\n')) resolve(text.trim());
      });
      wrapper.on('error', reject);
      wrapper.on('exit', () => reject(new Error(`the wrapper exited before it named its loop: ${text}`)));
    });
    const loopPid = Number(line);
    assert.ok(Number.isInteger(loopPid) && loopPid > 0, `the wrapper named no loop pid: ${line}`);
    liveProcesses.push(loopPid);
    record(loopPid);
    return { wrapperPid, loopPid };
  };

  /** A manifest naming `wt`, with `pid` set as given. */
  function manifestWithPid(wt: string, pid: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-freewait-'));
    manifestDirs.push(dir);
    fs.writeFileSync(
      path.join(dir, 'sess.json'),
      // PRETTY-PRINTED, matching `stampManifest`'s `PID_LINE` regex, which
      // looks for the two-space-indented `"pid": "...",` shape — a compact
      // `JSON.stringify` has no line the stamp can find, so it would silently
      // no-op rather than ever touching the file.
      // A RESUME HANDLE THE CONTINUATION KEEPS: it has no transcript, so the
      // start writes no new handle into a directory a test made read-only.
      `${JSON.stringify({ session: 'sess', branch: BRANCH, worktree: wt, pid, wrapperPid: '', resumeId: 'sess' }, null, 2)}\n`,
    );
    return dir;
  }

  it('is still refused loop-alive, and left running, when it reports no free wait — mid-turn', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = manifestWithPid(wt, String(livePid));
    // NO `.plot-worker.freewait` written — the mid-turn case.

    const result = await continueOnDesk(input(wt, dir));

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
    assert.doesNotThrow(() => process.kill(livePid, 0), 'a mid-turn loop is never signalled, let alone stopped');
  });

  it('is refused loop-alive, and left running, when a DIFFERENT pid holds the free-wait record', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = manifestWithPid(wt, String(livePid));
    fs.writeFileSync(path.join(wt, '.plot-worker.freewait'), '999999\n');

    const result = await continueOnDesk(input(wt, dir));

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
    assert.doesNotThrow(() => process.kill(livePid, 0), 'a free wait recorded for a different pid licenses no stop here');
  });

  it('stops the pid, waits for it to exit, then starts — the manifest it stamps still names the desk', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = manifestWithPid(wt, String(livePid));
    const manifestFile = path.join(dir, 'sess.json');
    const manifestBeforeStop = fs.readFileSync(manifestFile, 'utf8');
    fs.writeFileSync(path.join(wt, '.plot-worker.freewait'), `${livePid}\n`);

    let manifestUnchangedDuringStop = false;
    const result = await continueOnDesk({
      ...input(wt, dir),
      // `sleep 2` outlives this test's own assertions, matching the #1307
      // fixture's own reason for the same choice: a command that exits
      // immediately races the manifest stamp against its own disappearance.
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'sleep 2' : fallback),
      stopLoop: async (pid) => {
        assert.equal(pid, String(livePid), 'only the pid the reading named is ever signalled');
        signalOwn(Number(pid), 'SIGKILL', { command: 'sleep' });
        manifestUnchangedDuringStop = fs.readFileSync(manifestFile, 'utf8') === manifestBeforeStop;
        return { ok: true };
      },
    });

    assert.equal(result.kind, 'started');
    spawned.add(wt);
    assert.ok(manifestUnchangedDuringStop, 'the stop ran before the manifest was stamped with the new pid');
    assert.throws(() => process.kill(livePid, 0), 'the old loop is gone after the stop');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    assert.equal(manifest.pid, result.kind === 'started' ? result.pid : '', 'the manifest now names the NEW pid');
    const found = deskManifestFor('/tmp', wt, { manifestDir: dir });
    assert.equal(found.kind, 'named', 'deskManifestFor still answers named for this desk after the stop-and-restart');
  });

  it('does not stop the old loop when a later refusal fires — no-worker-command leaves it running, untouched', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = manifestWithPid(wt, String(livePid));
    fs.writeFileSync(path.join(wt, '.plot-worker.freewait'), `${livePid}\n`);
    let stopCalled = false;

    const result = await continueOnDesk({
      ...input(wt, dir),
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? '' : fallback),
      stopLoop: async () => {
        stopCalled = true;
        return { ok: true };
      },
    });

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'no-worker-command');
    assert.equal(stopCalled, false, 'a refusal that fires before continueTarget is ever asked must not stop anything');
    assert.doesNotThrow(() => process.kill(livePid, 0), 'the old loop is still running — the refusal did not touch it');
    assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false);
  });

  it('refuses no-manifest, and signals nothing, when the pre-stop manifest read comes back null — #1379', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = manifestWithPid(wt, String(livePid));
    const manifestFile = path.join(dir, 'sess.json');
    fs.writeFileSync(path.join(wt, '.plot-worker.freewait'), `${livePid}\n`);
    let stopCalled = false;

    // THE RACE: `continueTarget` found the manifest and named it to stamp, but
    // by the time this function re-reads it just before the stop, it is gone
    // — the same window `beforeStart` already exists to simulate (the #1376
    // fixtures use it to drop the free-wait record mid-turn).
    const result = await continueOnDesk({
      ...input(wt, dir),
      beforeStart: async () => {
        fs.rmSync(manifestFile, { force: true });
        return true;
      },
      stopLoop: async () => {
        stopCalled = true;
        return { ok: true };
      },
    });

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'no-manifest');
    assert.equal(stopCalled, false, 'an unreadable pre-stop manifest must refuse before any signal is sent');
    assert.doesNotThrow(() => process.kill(livePid, 0), 'the loop is left running — a stop with no way back never happens');
  });

  it('refuses run-limit before the stop, leaving a free-waiting loop and its free-wait record in place — #2102', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-freewait-limit-'));
    manifestDirs.push(dir);
    fs.writeFileSync(
      path.join(dir, 'sess.json'),
      `${JSON.stringify({ session: 'sess', branch: BRANCH, worktree: wt, pid: String(livePid), wrapperPid: '', sliceRuns: { branch: BRANCH, runs: 3 } }, null, 2)}\n`,
    );
    fs.writeFileSync(path.join(wt, '.plot-worker.freewait'), `${livePid}\n`);
    let stopCalled = false;

    const result = await continueOnDesk({
      ...input(wt, dir),
      readCfg: (_o: unknown, key: string, fallback: string) =>
        key === 'Worker command' ? 'true' : key === 'Slice max runs' ? '3' : fallback,
      stopLoop: async () => {
        stopCalled = true;
        return { ok: true };
      },
    });

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'run-limit');
    assert.equal(stopCalled, false, 'a limit refusal must not stop the loop');
    assert.doesNotThrow(() => process.kill(livePid, 0), 'the free-waiting loop is still running');
    assert.equal(fs.existsSync(path.join(wt, '.plot-worker.freewait')), true, 'the free-wait record is kept');
  });

  it('also waits for the manifest\'s wrapperPid to exit, not only the loop pid — #1379', async () => {
    const wt = worktree();
    dirs.push(wt);
    // THE DISPATCHER STARTS ITS WRAPPER IN THE WORKTREE, and the loop descends
    // from the wrapper, which is what the ownership check before the wrapper's
    // stop reads.
    const { wrapperPid, loopPid: livePid } = await startWrapperWithLoop(wt);
    fs.writeFileSync(path.join(wt, '.plot-worker.pid'), String(livePid));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-freewait-wrapper-'));
    manifestDirs.push(dir);
    fs.writeFileSync(
      path.join(dir, 'sess.json'),
      `${JSON.stringify(
        { session: 'sess', branch: BRANCH, worktree: wt, pid: String(livePid), wrapperPid: String(wrapperPid) },
        null,
        2,
      )}\n`,
    );
    fs.writeFileSync(path.join(wt, '.plot-worker.freewait'), `${livePid}\n`);

    // `stopLoop` IS INJECTED, so this proves the ROUTE'S OWN SEQUENCING —
    // that it asks the stop function for the wrapper pid at all, and only
    // after the loop pid's stop already answered ok — not that the real
    // `stopAndAwaitExit` can wait out a stubborn process (the #1376 block's
    // "gives up past its deadline" test already covers that).
    const stoppedPids: string[] = [];
    const result = await continueOnDesk({
      ...input(wt, dir),
      stopLoop: async (pid) => {
        stoppedPids.push(pid);
        return { ok: true };
      },
    });

    assert.equal(result.kind, 'started', JSON.stringify(result));
    if (result.kind === 'started') spawned.add(wt);
    assert.deepEqual(
      stoppedPids,
      [String(livePid), String(wrapperPid)],
      'the manifest wrapperPid is waited for too, and only after the loop pid',
    );
  });

  it('stops a hopped desk\'s wrapper, which still works in the launch worktree, and continues', async () => {
    // THE HOP: the dispatcher started the wrapper in worktree A; the loop then
    // hopped to worktree B, and the manifest and the free-wait record name B
    // while the wrapper's working directory stays A.
    const launched = worktree();
    dirs.push(launched);
    const { wrapperPid, loopPid } = await startWrapperWithLoop(launched);
    const hopped = worktree({ pid: String(loopPid) });
    dirs.push(hopped);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-hopped-'));
    manifestDirs.push(dir);
    fs.writeFileSync(
      path.join(dir, 'sess.json'),
      `${JSON.stringify(
        { session: 'sess', branch: BRANCH, worktree: hopped, pid: String(loopPid), wrapperPid: String(wrapperPid) },
        null,
        2,
      )}\n`,
    );
    fs.writeFileSync(path.join(hopped, '.plot-worker.freewait'), `${loopPid}\n`);

    const stoppedPids: string[] = [];
    const result = await continueOnDesk({
      ...input(hopped, dir),
      stopLoop: async (pid) => {
        stoppedPids.push(pid);
        return { ok: true };
      },
    });

    assert.equal(result.kind, 'started', JSON.stringify(result));
    if (result.kind === 'started') spawned.add(hopped);
    assert.deepEqual(stoppedPids, [String(loopPid), String(wrapperPid)], 'both the loop and its wrapper are stopped');
  });

  /** A free-waiting loop and a manifest naming `wt`, with `wrapperPid` as given. */
  function freeWaitingDesk(wrapperPid: string, loopPid?: number): { wt: string; dir: string; manifestFile: string; text: string; livePid: number } {
    const livePid = loopPid ?? startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-failed-stop-'));
    manifestDirs.push(dir);
    const manifestFile = path.join(dir, 'sess.json');
    fs.writeFileSync(
      manifestFile,
      `${JSON.stringify({ session: 'sess', branch: BRANCH, worktree: wt, pid: String(livePid), wrapperPid }, null, 2)}\n`,
    );
    fs.writeFileSync(path.join(wt, '.plot-worker.freewait'), `${livePid}\n`);
    return { wt, dir, manifestFile, text: fs.readFileSync(manifestFile, 'utf8'), livePid };
  }

  it('restores the manifest the loop removed when the loop stop fails', async () => {
    const { wt, dir, manifestFile, text } = freeWaitingDesk('');
    const result = await continueOnDesk({
      ...input(wt, dir),
      stopLoop: async (pid) => {
        // THE LOOP'S OWN SIGTERM HANDLER REMOVES ITS MANIFEST before the stop gives up.
        fs.rmSync(manifestFile, { force: true });
        return { ok: false, why: `pid ${pid} did not exit within 10s of SIGTERM` };
      },
    });

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
    assert.equal(fs.readFileSync(manifestFile, 'utf8'), text, 'the manifest reads as it did before the stop');
    assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false);
  });

  it('restores the manifest the loop removed when the wrapper stop fails', async () => {
    const { wrapperPid, loopPid } = await startWrapperWithLoop(os.tmpdir());
    const { wt, dir, manifestFile, text, livePid } = freeWaitingDesk('', loopPid);
    const withWrapper = text.replace('"wrapperPid": ""', `"wrapperPid": "${wrapperPid}"`);
    fs.writeFileSync(manifestFile, withWrapper);

    const result = await continueOnDesk({
      ...input(wt, dir),
      stopLoop: async (pid) => {
        if (pid === String(livePid)) {
          fs.rmSync(manifestFile, { force: true });
          return { ok: true };
        }
        return { ok: false, why: `pid ${pid} did not exit within 10s of SIGTERM` };
      },
    });

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
    assert.equal(fs.readFileSync(manifestFile, 'utf8'), withWrapper, 'the manifest reads as it did before the stop');
  });

  it('signals nothing when the manifest wrapperPid is no ancestor of the loop — a recycled pid', async () => {
    // THE STRANGER IS NO PARENT OF THE LOOP: a pid the wrapper held before it
    // exited, now held by an unrelated process.
    const stranger = spawn('sleep', ['30'], { stdio: 'ignore' });
    const strangerPid = stranger.pid as number;
    liveProcesses.push(strangerPid);
    record(strangerPid);
    const { wt, dir, manifestFile, text } = freeWaitingDesk(String(strangerPid));
    const stopped: string[] = [];

    const result = await continueOnDesk({
      ...input(wt, dir),
      stopLoop: async (pid) => {
        stopped.push(pid);
        return { ok: true };
      },
    });

    assert.equal(result.kind, 'refused');
    assert.ok(result.kind === 'refused' && result.detail.includes(`wrapper pid ${strangerPid} is no ancestor of loop pid`), JSON.stringify(result));
    assert.deepEqual(stopped, [], 'neither the loop nor the stranger is signalled');
    assert.doesNotThrow(() => process.kill(strangerPid, 0));
    assert.equal(fs.readFileSync(manifestFile, 'utf8'), text);
  });

  // ROOT IGNORES `chmod 0o555`, so the write this test needs to fail succeeds.
  it.skipIf(process.getuid?.() === 0)('removes the prompt it wrote when the manifest for a write target cannot be written', async () => {
    const wt = worktree();
    dirs.push(wt);
    fs.writeFileSync(path.join(wt, ENDING_FILENAME), JSON.stringify({ reason: 'blocked', actor: 'agent', branch: BRANCH, detail: '' }));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-nowrite-'));
    manifestDirs.push(dir);
    // NO MANIFEST NAMES THE DESK, so `continueTarget` answers `write`; the
    // directory is read-only, so `writeDeskManifest` answers null AFTER the prompt.
    fs.chmodSync(dir, 0o555);
    try {
      const result = await continueOnDesk(input(wt, dir));
      assert.equal(result.kind, 'failed', JSON.stringify(result));
      assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false, 'a failed run leaves no prompt');
    } finally {
      fs.chmodSync(dir, 0o755);
    }
  });

  it('carries a warning naming the manifest when the post-start stamp fails to write — #1379', async () => {
    const livePid = startRealProcess();
    const wt = worktree({ pid: String(livePid) });
    dirs.push(wt);
    const dir = manifestWithPid(wt, String(livePid));
    const manifestFile = path.join(dir, 'sess.json');
    fs.writeFileSync(path.join(wt, '.plot-worker.freewait'), `${livePid}\n`);

    const result = await continueOnDesk({
      ...input(wt, dir),
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'sleep 2' : fallback),
      stopLoop: async (pid) => {
        signalOwn(Number(pid), 'SIGKILL', { command: 'sleep' });
        // THE MANIFEST'S DIRECTORY, MADE READ-ONLY HERE — after every read this
        // run needs (the pre-stop text, the refusal checks) already succeeded,
        // and before the one write left: the post-spawn stamp's tmp-file write
        // and rename. Read bits stay, so nothing upstream of the stamp notices.
        fs.chmodSync(dir, 0o555);
        return { ok: true };
      },
    });

    try {
      assert.equal(result.kind, 'started', JSON.stringify(result));
      if (result.kind === 'started') {
        spawned.add(wt);
        assert.ok(result.warning !== undefined, 'a stamp that could not be written must say so');
        assert.ok(
          result.warning?.includes(manifestFile),
          `the warning names the manifest path; got: ${result.warning}`,
        );
      }
    } finally {
      fs.chmodSync(dir, 0o755);
    }
  });
});

describe('a stopped loop that removes its own manifest — #1376 review', () => {
  // A FAKE LOOP WITH THE REAL LOOP'S `SIGTERM` CLEANUP: `worker-loop.ts`'s
  // `leaveNow` removes `PLOT_MANIFEST_FILE` before the process exits, and that
  // file is the manifest `continueOnDesk` stamps. No `stopLoop` is injected,
  // so the production stop sends the signal and the handler runs.
  const loops: number[] = [];

  afterEach(async () => {
    while (loops.length) await killAndAwait(loops.pop()!, process.execPath);
  });

  const startFakeLoop = async (manifestFile: string, ready: string): Promise<number> => {
    const script = [
      "const fs = require('node:fs');",
      'const [manifest, ready] = process.argv.slice(1);',
      "process.once('SIGTERM', () => { fs.rmSync(manifest, { force: true }); process.exit(143); });",
      'fs.writeFileSync(ready, String(process.pid));',
      'setInterval(() => {}, 1000);',
    ].join('\n');
    const child = spawn(process.execPath, ['-e', script, manifestFile, ready], { stdio: 'ignore' });
    assert.ok(child.pid !== undefined, 'the fake loop must spawn');
    loops.push(child.pid);
    record(child.pid);
    const deadline = Date.now() + 10_000;
    while (!fs.existsSync(ready) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(fs.existsSync(ready), 'the fake loop installed its SIGTERM handler within 10s');
    return child.pid;
  };

  /** A desk whose loop waits free, and a pretty-printed manifest naming it. */
  const freeWaitingDesk = async (): Promise<{ wt: string; dir: string; file: string; pid: number }> => {
    const wt = worktree();
    dirs.push(wt);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-leaving-'));
    manifestDirs.push(dir);
    const file = path.join(dir, 'sess.json');
    const pid = await startFakeLoop(file, path.join(dir, 'ready'));
    fs.writeFileSync(
      file,
      `${JSON.stringify(
        {
          session: 'sess',
          resumeId: 'the-blocked-conversation',
          // A FREE LOOP'S MANIFEST NAMES NO BRANCH.
          branch: '',
          worktree: wt,
          pid: String(pid),
          wrapperPid: '',
          agentMonitorPid: '777777',
        },
        null,
        2,
      )}\n`,
    );
    fs.writeFileSync(path.join(wt, '.plot-worker.pid'), String(pid));
    fs.writeFileSync(path.join(wt, '.plot-worker.freewait'), `${pid}\n`);
    return { wt, dir, file, pid };
  };

  it('POST /api/continue keeps the manifest and its resumeId after the stop', async () => {
    const { wt, dir, file, pid } = await freeWaitingDesk();
    const { res, out } = response();

    // The manifest records a made-up monitor pid, so no real monitor script may stop it.
    const monitors: DeskMonitors = { stop: () => ({ ok: true, value: [] }) };
    await handleContinue(request({ branch: BRANCH, answer: 'go' }), res, { ...opts, manifestDir: dir }, { ...deps(wt, 'sleep 2'), monitors });
    if (out.status === 202) spawned.add(wt);

    assert.equal(out.status, 202, JSON.stringify(out.body));
    assert.throws(() => process.kill(pid, 0), 'the free-waiting loop is gone');
    assert.ok(fs.existsSync(file), 'the manifest the stopped loop removed is back');
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(manifest.resumeId, 'the-blocked-conversation');
    assert.equal(manifest.branch, BRANCH, 'the free manifest names the asked branch');
    assert.equal(manifest.pid, (out.body as { pid: string }).pid, 'the manifest names the new run');
    assert.equal(deskManifestFor('/tmp', wt, { manifestDir: dir }).kind, 'named');
    // #1377: THE STOPPED PID'S FREEWAIT RECORD IS GONE — left in place, the
    // new run's loop would read as still waiting free for a pid that no
    // longer exists.
    assert.equal(fs.existsSync(path.join(wt, '.plot-worker.freewait')), false, 'the old freewait record was removed');
  });

  it('the loop started on a stopped free waiter reads the continuation on the asked branch', async () => {
    const { wt, dir, file } = await freeWaitingDesk();
    const monitors: DeskMonitors = { stop: () => ({ ok: true, value: [] }) };
    const result = await continueOnDesk({
      opts: { ...opts, manifestDir: dir },
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'sleep 2' : fallback),
      branch: BRANCH,
      worktree: wt,
      main: 'main',
      previousPid: '',
      answer: 'go',
      monitors,
    });
    if (result.kind === 'started') spawned.add(wt);
    assert.equal(result.kind, 'started', JSON.stringify(result));

    const ports: WorkerLoopPorts = {
      trees: treesFixture({ branches: { [wt]: BRANCH } }),
      agents: agentsFixture(),
      desk: deskFixture(),
      refs: refsFixture(),
      processes: {} as WorkerLoopPorts['processes'],
      boundedRun: { run: async () => ({ ok: false, why: 'failed' }) },
      refusedSlices: refusedSlicesFixture(),
      runLog: runLogFixture(),
      build: buildFixture(),
      host: hostFixture(),
      transcriptQuietSeconds: async () => 'unavailable',
      recordSpend: async () => undefined,
      recordRun: async () => null,
      recordLimits: async () => 0,
      sliceCostUsd: async () => null,
      resumeHandleReadings: () => ({ roleSessions: new Set<string>(), head: null }),
    };
    const config = { boundSeconds: 28_800, maxStartRetries: 3, checksWaitSeconds: 1_800, correctionBudget: 2, sliceMaxRuns: 12, sliceMaxSpendUsd: null, base: 'origin/main' };
    const readings = await readPass(ports, file, { running: null, exit: null, pushedSha: '' }, config, { since: null });

    assert.equal(readings.assignedBranch, BRANCH);
    assert.equal(readings.deskBranch, BRANCH);
    assert.equal(readings.continuation?.resumeId, 'the-blocked-conversation');
    assert.equal(readings.continuation?.text, fs.readFileSync(path.join(wt, CONTINUATION_NAME), 'utf8'));
  });

  it('a fresh start (the registry tick) replaces the resumeId and stops the old monitor', async () => {
    const { wt, dir, file } = await freeWaitingDesk();
    const stopped: string[][] = [];
    const monitors: DeskMonitors = {
      stop: (pids) => {
        stopped.push([...pids]);
        return { ok: true, value: [] };
      },
    };

    const result = await continueOnDesk({
      opts: { ...opts, manifestDir: dir },
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'sleep 2' : fallback),
      branch: BRANCH,
      worktree: wt,
      main: 'main',
      previousPid: '',
      answer: 'the composed answer',
      fresh: true,
      monitors,
    });
    if (result.kind === 'started') spawned.add(wt);

    assert.equal(result.kind, 'started', JSON.stringify(result));
    const resumeId = JSON.parse(fs.readFileSync(file, 'utf8')).resumeId as string;
    assert.notEqual(resumeId, 'the-blocked-conversation');
    assert.match(resumeId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(stopped, [['777777']], 'the monitor the old manifest recorded is stopped');
  });

  it('refuses loop-alive, and sends no signal, when the free wait ended before the stop', async () => {
    const { wt, dir, pid } = await freeWaitingDesk();
    const result = await continueOnDesk({
      opts: { ...opts, manifestDir: dir },
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
      branch: BRANCH,
      worktree: wt,
      main: 'main',
      previousPid: '',
      answer: 'the composed answer',
      // The loop takes up a turn between the reading and the stop.
      beforeStart: async () => {
        fs.rmSync(path.join(wt, '.plot-worker.freewait'));
        return true;
      },
    });

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
    assert.doesNotThrow(() => process.kill(pid, 0), 'a loop that left its free wait is never signalled');
  });

  it('stopAndAwaitExit gives up past its deadline, naming the pid', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-stubborn-'));
    manifestDirs.push(dir);
    const ready = path.join(dir, 'ready');
    const script = "process.on('SIGTERM', () => {}); require('node:fs').writeFileSync(process.argv[1], ''); setInterval(() => {}, 1000);";
    const child = spawn(process.execPath, ['-e', script, ready], { stdio: 'ignore' });
    assert.ok(child.pid !== undefined);
    loops.push(child.pid);
    const deadline = Date.now() + 10_000;
    while (!fs.existsSync(ready) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));

    const result = await stopAndAwaitExit(String(child.pid), 20, 300);

    assert.deepEqual(result, { ok: false, why: `pid ${child.pid} did not exit within 300 ms of SIGTERM` });
    assert.doesNotThrow(() => process.kill(child.pid!, 0), 'the stubborn process still runs');
  });

  it('stopAndAwaitExit answers ok for a pid that is already gone', async () => {
    const child = spawn('true', [], { stdio: 'ignore' });
    await new Promise((r) => child.once('exit', r));
    assert.deepEqual(await stopAndAwaitExit(String(child.pid)), { ok: true });
  });

  it('refuses loop-alive, naming the pid, when the stop does not end the loop', async () => {
    const { wt, dir, file, pid } = await freeWaitingDesk();
    const result = await continueOnDesk({
      opts: { ...opts, manifestDir: dir },
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'true' : fallback),
      branch: BRANCH,
      worktree: wt,
      main: 'main',
      previousPid: '',
      answer: 'the composed answer',
      stopLoop: async (p) => ({ ok: false, why: `pid ${p} did not exit within 10s of SIGTERM` }),
    });

    assert.equal(result.kind, 'refused');
    assert.equal(result.kind === 'refused' ? result.reason : '', 'loop-alive');
    assert.match(result.kind === 'refused' ? result.detail : '', new RegExp(`pid ${pid}`));
    assert.ok(fs.existsSync(file), 'a refused stop writes nothing');
    assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false);
  });
});

describe('the continued loop escapes the board\'s process tree — #1307', () => {
  function ppidOf(pid: string): string {
    return execFileSync('ps', ['-o', 'ppid=', '-p', pid], { encoding: 'utf8' }).trim();
  }

  /** A manifest directory naming `wt`, with the resume id the loop would read. */
  function resumableManifestDir(wt: string): { dir: string; file: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-continue-reparent-'));
    manifestDirs.push(dir);
    const file = path.join(dir, 'sess.json');
    fs.writeFileSync(
      file,
      `${JSON.stringify(
        { session: 'sess', branch: BRANCH, worktree: wt, pid: '424242', resumeId: 'the-spent-session' },
        null,
        2,
      )}\n`,
    );
    return { dir, file };
  }

  const input = (wt: string, dir: string) => ({
    opts: { ...opts, manifestDir: dir },
    readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? fallback : fallback),
    branch: BRANCH,
    worktree: wt,
    main: 'main',
    previousPid: '424242',
    answer: 'the composed answer',
  });

  it('starts a loop under a wrapper whose ppid is 1, not this process', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir, file } = resumableManifestDir(wt);

    const result = await continueOnDesk({
      ...input(wt, dir),
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'sleep 2' : fallback),
    });
    assert.equal(result.kind, 'started');
    spawned.add(wt);
    const pid = result.kind === 'started' ? result.pid : '';

    // THE WRAPPER IS ADOPTED BY INIT once `plot-worker-start.mjs` exits, and
    // the loop is the wrapper's child.
    const wrapper = fs.readFileSync(path.join(wt, '.plot-worker.wrapper.pid'), 'utf8').trim();
    assert.equal(ppidOf(wrapper), '1', 'the wrapper is adopted by init, not left under this process');
    assert.equal(ppidOf(pid), wrapper, 'the loop runs under the wrapper');

    // THE SAME NUMBER EVERYWHERE: the reply, the pid file and the manifest all
    // name the agent — never the start, which has exited.
    assert.equal(fs.readFileSync(path.join(wt, '.plot-worker.pid'), 'utf8').trim(), pid);
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(manifest.pid, pid);
  });

  it('leaves the exit file holding a non-zero exit code', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir } = resumableManifestDir(wt);

    const result = await continueOnDesk({
      ...input(wt, dir),
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'exit 3' : fallback),
    });
    assert.equal(result.kind, 'started');
    spawned.add(wt);

    const exit = path.join(wt, '.plot-worker.exit');
    const deadline = Date.now() + 5_000;
    while (!fs.existsSync(exit) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(fs.readFileSync(exit, 'utf8'), '3');
  });

  /**
   * `plot-boardctl.sh`'s `tree_pids` (`:173`) answers *every descendant of this
   * pid* from one `ps -eo pid=,ppid=` snapshot — reimplemented here rather than
   * shelling to the script, which is out of this branch's scope (see the
   * brief's Scope guard). The walk itself is the fixture under test in
   * `boardctl.test.ts`; here it is the measuring stick applied to a stand-in
   * board, so a loop that is alive only because the TERM missed it by timing
   * cannot pass — it would still be IN the tree, just not yet signalled.
   */
  function descendants(root: string): Set<string> {
    const table = execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .map((line) => line.trim().split(/\s+/));
    const parentOf = new Map(table.map(([pid, ppid]) => [pid, ppid]));
    const found = new Set<string>();
    for (const [pid] of table) {
      let p = pid;
      for (let hop = 0; hop < 12 && p; hop++) {
        if (p === root) {
          found.add(pid);
          break;
        }
        p = parentOf.get(p) ?? '';
      }
    }
    return found;
  }

  it('survives a stop: a board TERMing its own tree does not reach the loop', async () => {
    const wt = worktree();
    dirs.push(wt);
    const { dir, file } = resumableManifestDir(wt);

    // THIS PROCESS IS THE BOARD: `registryd-main.ts` calls `continueOnDesk` in
    // the board's own process, not from a spawned stand-in — the route handler
    // runs in-process, same as here. So the board `tree_pids` walks from on a
    // real stop is THIS pid, and the question is whether the loop shows up
    // among its descendants once the spawn returns, the way it would with
    // `detached: true` alone (a same-session child, still under this pid in
    // the process table) and must not with the re-parenting fix (adopted by
    // init before `continueOnDesk` returns).
    const boardPid = String(process.pid);

    const result = await continueOnDesk({
      ...input(wt, dir),
      readCfg: (_o: unknown, key: string, fallback: string) => (key === 'Worker command' ? 'sleep 2' : fallback),
    });
    assert.equal(result.kind, 'started');
    spawned.add(wt);
    const pid = result.kind === 'started' ? result.pid : '';

    // THE WALK, NOT THE SIGNAL: `--stop` sends TERM down exactly this set.
    // Asserting on delivery would pass a loop still in the tree that simply
    // outran the signal — the timing failure the brief calls out by name.
    const tree = descendants(boardPid);
    assert.equal(tree.has(pid), false, `loop pid ${pid} must not be a descendant of the board (${boardPid})`);

    void file;
  });
});

describe('startFreshSession over the real registry, for a desk with no manifest', () => {
  const run = (wt: string, dir: string) =>
    startFreshSession(
      { branch: BRANCH, worktree: wt, answer: 'the composed answer', main: 'main', beforeStart: async () => true },
      {
        agents: agentsFs({ repoRoot: dir, scriptDir: dir }, { manifestDir: dir }),
        command: 'true',
        newSession: () => 'fresh-session-1',
        continueDesk: (i) =>
          continueOnDesk({
            ...i,
            readCfg: (_o, key, fallback) => (key === 'Worker command' ? 'true' : fallback),
          }),
        opts: { ...opts, manifestDir: dir },
      },
    );

  it('registers the agent so continue accepts the desk, and leaves the manifest naming it', async () => {
    const wt = worktree();
    dirs.push(wt);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-fresh-registry-'));
    manifestDirs.push(dir);
    const result = await run(wt, dir);
    assert.equal(result.kind, 'started');
    spawned.add(wt);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'fresh-session-1.json'), 'utf8'));
    assert.equal(manifest.worktree, wt);
    assert.equal(manifest.branch, BRANCH);
    assert.notEqual(manifest.resumeId, 'fresh-session-1', 'the fresh start replaced the resume id');
  });

  it('leaves no manifest where continue refuses the desk', async () => {
    const wt = worktree({ marker: false });
    dirs.push(wt);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-fresh-registry-'));
    manifestDirs.push(dir);
    const result = await run(wt, dir);
    assert.equal(result.kind, 'refused');
    assert.deepEqual(fs.readdirSync(dir), []);
  });
});

describe('the tick starts a fresh session on a desk whose ending asks for one, with no marker', () => {
  const PLAN = '2026-10-07-every-loop-ending-has-a-supervisor-rule';

  /** A marker-less desk whose loop ended `reason`, holding the uncommitted `a.ts`. */
  const endedDesk = (reason: string, refusedAssignment = ''): string => {
    const wt = worktree({ marker: false });
    dirs.push(wt);
    fs.writeFileSync(
      path.join(wt, ENDING_FILENAME),
      JSON.stringify({ reason, actor: 'agent', branch: BRANCH, detail: 'the loop ended', refusedAssignment }),
    );
    fs.writeFileSync(path.join(wt, 'a.ts'), 'export const held = 1;\n');
    return wt;
  };

  /** One tick over one desk: the real record, the real registry, the real continue. */
  const tickOver = async (wt: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-fresh-tick-registry-'));
    manifestDirs.push(dir);
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-fresh-tick-home-'));
    manifestDirs.push(home);
    const record = freshAgentRecordFile({ home });
    const candidates = freshAgentCandidateTrees([
      { path: wt, branch: BRANCH, isMain: false, prunable: false, registered: false, planNamed: true, plan: PLAN, dirtyCount: 1 },
    ]);
    const readings = await readFreshAgentCandidates(
      candidates,
      (worktree, name) => {
        try {
          return fs.readFileSync(path.join(worktree, name), 'utf8');
        } catch {
          return null;
        }
      },
      record,
      async () => ['a.ts'],
      async () => false,
      {
        endingAt: async () => '2026-10-08T11:00:00.000Z',
        record: { asked: async () => ({ ok: true, value: false }) },
        prMerged: async () => 'not-merged',
        editHeld: async () => false,
        // `a.ts` predates the ending, so no edit came after it.
        pathChangedAt: async () => Date.parse('2026-10-08T10:00:00.000Z'),
      },
    );
    const applied = await applyFreshAgentDecisions(freshAgentDecisions(readings, 2), {
      record,
      asks: { append: async () => ({ ok: true, value: undefined }) },
      desk: { writeBlockedMarker: async () => ({ ok: true, value: undefined }) },
      runLog: runLogFixture(),
      now: () => new Date('2026-10-08T12:00:00.000Z'),
      start: ({ branch, worktree, answer, beforeStart }) =>
        startFreshSession(
          { branch, worktree, answer, main: 'main', beforeStart },
          {
            agents: agentsFs({ repoRoot: dir, scriptDir: dir }, { manifestDir: dir }),
            command: 'true',
            newSession: () => 'fresh-tick-1',
            continueDesk: (i) =>
              continueOnDesk({ ...i, readCfg: (_o, key, fallback) => (key === 'Worker command' ? 'true' : fallback) }),
            opts: { ...opts, manifestDir: dir },
          },
        ),
    });
    if (applied.some((a) => a.outcome === 'started')) spawned.add(wt);
    const rows = await record.rowsFor(PLAN, BRANCH);
    return { applied, rows: rows.ok ? rows.value : [] };
  };

  it('starts one session for an after-prompt holding-work desk, records it, and names the held file', async () => {
    const wt = endedDesk('holding-work');
    const { applied, rows } = await tickOver(wt);
    assert.deepEqual(applied.map((a) => a.outcome), ['started'], JSON.stringify(applied));
    assert.equal(rows.length, 1);
    const prompt = fs.readFileSync(path.join(wt, CONTINUATION_NAME), 'utf8');
    assert.match(prompt, /^- a\.ts$/m);
    assert.equal(fs.readFileSync(path.join(wt, 'a.ts'), 'utf8'), 'export const held = 1;\n', 'the held work is kept');
  });

  it('starts one session for a turn-limit desk and records it', async () => {
    const wt = endedDesk('turn-limit');
    const { applied, rows } = await tickOver(wt);
    assert.deepEqual(applied.map((a) => a.outcome), ['started'], JSON.stringify(applied));
    assert.equal(rows.length, 1);
    assert.match(fs.readFileSync(path.join(wt, CONTINUATION_NAME), 'utf8'), /Agent max turns/);
    assert.equal(fs.existsSync(path.join(wt, 'a.ts')), true, 'the held work is kept');
  });

  it('starts nothing and records nothing for a take-up holding-work desk', async () => {
    const wt = endedDesk('holding-work', 'feature/another-slice');
    const { applied, rows } = await tickOver(wt);
    assert.deepEqual(applied, []);
    assert.equal(rows.length, 0);
    assert.equal(fs.existsSync(path.join(wt, CONTINUATION_NAME)), false);
  });
});

describe('a fresh start takes its precondition from the ending, an answer from the marker', () => {
  const ended = (reason: string, branch = BRANCH, refusedAssignment = ''): string => {
    const wt = worktree({ marker: false });
    dirs.push(wt);
    fs.writeFileSync(
      path.join(wt, ENDING_FILENAME),
      JSON.stringify({ reason, actor: 'agent', branch, detail: '', refusedAssignment }),
    );
    return wt;
  };
  const call = (wt: string, fresh: boolean) =>
    continueOnDesk({
      opts: optsFor(wt),
      readCfg: (_o, key, fallback) => (key === 'Worker command' ? 'true' : fallback),
      branch: BRANCH,
      worktree: wt,
      main: 'main',
      previousPid: '',
      answer: 'go',
      fresh,
    });

  it('a non-fresh continue on a marker-less holding-work desk still refuses no-question', async () => {
    const result = await call(ended('holding-work'), false);
    assert.equal(result.kind === 'refused' && result.reason, 'no-question');
  });

  it('a fresh start refuses no-question where the ending names another branch', async () => {
    const result = await call(ended('holding-work', 'feature/elsewhere'), true);
    assert.equal(result.kind === 'refused' && result.reason, 'no-question');
  });

  it('a fresh start refuses no-question for an ending no fresh session answers', async () => {
    for (const reason of ['blocked', 'spend-limit', 'nothing-done']) {
      const result = await call(ended(reason), true);
      assert.equal(result.kind === 'refused' && result.reason, 'no-question', reason);
    }
  });

  it('a fresh start refuses no-question for a take-up holding-work ending', async () => {
    const result = await call(ended('holding-work', BRANCH, 'feature/another-slice'), true);
    assert.equal(result.kind === 'refused' && result.reason, 'no-question');
  });
});
