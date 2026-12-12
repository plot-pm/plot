// `POST /api/registry/drop`: it removes the manifest the READER found, or it
// does not claim to.
//
// **THE BUG THIS FILE PINS.** #420 taught the reader to resolve the manifest
// directory through `plot-config.sh` (the `Agent registry` key), so a board
// served from one worktree reads the dispatcher's manifests in another. The
// write path was left joining the raw `.plot/agents` constant, so a Drop looked
// in the BOARD's own worktree while the file sat in the dispatcher's checkout —
// and answered `dropped=true` over a manifest that still existed. The row
// returned on the next pulse and nothing distinguished the action from a no-op.
//
// The load-bearing assertions are therefore two, and both are asserted with the
// **configured directory differing from the repo-relative default** — a test
// using the default alone passes against the broken code:
//
//   1. Item 7 — a drop removes the file the reader found, in the configured dir.
//   2. Item 8 — a drop that removes nothing does not report success by looking
//      in the wrong place. A manifest present in the configured dir is never
//      answered "no manifest found" because the endpoint looked at the default.
import { afterEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { handleDrop, type DropOptions, type DropResult } from '../../src/server/drop.ts';
import { AGENT_MANIFEST_DIR, type LivenessResolver, type WorktreeLister } from '@plot-pm/fleet/shared/registry';
import type { PrIndex } from '@plot-pm/domain/entities/pr-index';
import { rmTree } from '../helpers.mjs';

/** The real helper scripts, so a test can resolve the directory through the shell. */
const SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');

const made: string[] = [];
afterEach(() => {
  while (made.length) {
    const dir = made.pop();
    if (dir) rmTree(dir);
  }
});

/** A repo root, nested one level down so a spawning command's scratch lands inside it. */
function repo(): string {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-drop-'));
  made.push(parent);
  const dir = path.join(parent, 'repo');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Point the `Agent registry` key at a repo-relative directory. */
function configFile(root: string, value: string): void {
  fs.writeFileSync(
    path.join(root, 'CLAUDE.md'),
    `# Repo\n\n## Plot Config\n\n- **Agent registry:** \`${value}\`\n`,
  );
}

/** Write a manifest naming a session and a worktree, under an arbitrary directory. */
function manifest(dir: string, session: string, worktree: string, branch = 'feature/x'): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${session}.json`);
  fs.writeFileSync(
    file,
    JSON.stringify({ session, branch, worktree, startedAt: '2026-08-25T10:00:00Z' }),
  );
  return file;
}

/** A PR index whose one row is a MERGED, non-draft PR with the given head branch. */
function mergedIndex(head: string): PrIndex {
  return {
    v: 4,
    connector: 'github',
    watermark: null,
    complete: true,
    at: '2026-10-17T00:00:00Z',
    rows: [
      { number: 1, head, state: 'MERGED', draft: false, checks: 'green', review: 'approved', url: '' },
    ],
  };
}

/** A same-origin POST carrying `body`. */
function request(body: unknown): http.IncomingMessage {
  const req = Readable.from([JSON.stringify(body)]) as unknown as http.IncomingMessage;
  req.headers = {};
  req.method = 'POST';
  return req;
}

interface Captured {
  status: number;
  body: Record<string, unknown>;
  /** How often the helper's default worktree lister ran; 0 when a case passed its own. */
  listed: number;
}

/** A response that records rather than writes. */
function response(): { res: http.ServerResponse; got: Captured } {
  const got: Captured = { status: 0, body: {}, listed: 0 };
  const res = {
    headersSent: false,
    writeHead(status: number) { got.status = status; return this; },
    end(payload?: string) { got.body = payload ? JSON.parse(payload) : {}; return this; },
  } as unknown as http.ServerResponse;
  return { res, got };
}

/** A liveness resolver that answers one fixed state for every worktree. */
function fixedLiveness(state: string): LivenessResolver {
  return (worktrees) => worktrees.map(() => state);
}

/** A worktree lister that reports exactly one path checked out on `branch`. */
function fixedWorktrees(path: string, branch: string): WorktreeLister {
  return () => [{ path, branch, isMain: false }];
}

/** Run `handleDrop` with the given options and body, returning the captured response. */
async function drop(
  session: string,
  opts: Partial<DropOptions> & { repoRoot: string },
): Promise<Captured> {
  const { res, got } = response();
  const full: DropOptions = {
    repoRoot: opts.repoRoot,
    scriptsDir: opts.scriptsDir ?? SCRIPTS,
    host: opts.host ?? 'localhost',
    port: opts.port ?? 7777,
    // `finished` is droppable; injected so the test needs no live process.
    liveness: opts.liveness ?? fixedLiveness('finished'),
    // FORWARDED RATHER THAN DEFAULTED. Omitted, the production `deskPidAlive`
    // runs — which is what the default-reading test below asserts — so this
    // must pass `undefined` through rather than substituting a stub.
    ...(opts.pidAlive === undefined ? {} : { pidAlive: opts.pidAlive }),
    ...(opts.prIndex === undefined ? {} : { prIndex: opts.prIndex }),
    // A counting lister that answers `[]` unless the case passes its own, so no
    // case starts a `git` process and the count shows where the lister ran.
    worktrees: opts.worktrees ?? (() => {
      got.listed += 1;
      return [];
    }),
    manifestDir: opts.manifestDir,
  };
  await handleDrop(request({ session }), res, full);
  return got;
}

describe('drop removes the manifest the reader found — the configured directory, not the default', () => {
  it('item 7: resolves the directory through plot-config.sh and unlinks the file there', async () => {
    const root = repo();
    // The reader is pointed at a shared registry that is NOT `.plot/agents`.
    configFile(root, 'shared-registry');
    const file = manifest(path.join(root, 'shared-registry'), 'sess-cfg', '/wt/cfg');
    // Prove the bug's shape: the default directory is empty, so a drop that
    // joined the raw constant would find nothing and answer a false success.
    assert.ok(!fs.existsSync(path.join(root, AGENT_MANIFEST_DIR, 'sess-cfg.json')));

    const got = await drop('sess-cfg', { repoRoot: root });

    assert.equal(got.status, 200);
    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true, 'the manifest was actually removed');
    assert.ok(!fs.existsSync(file), 'the file the reader found is gone');
  });

  it('item 8: a manifest in the configured dir is never answered "no manifest found"', async () => {
    // The sharper half. With the config pointing elsewhere and the file present
    // ONLY in the configured directory, the broken code looked at the default,
    // saw nothing, and reported `dropped=true` with "no manifest found" — over a
    // file that still existed. That answer is now unreachable: the endpoint reads
    // where the reader reads.
    const root = repo();
    configFile(root, 'shared-registry');
    const file = manifest(path.join(root, 'shared-registry'), 'sess-live', '/wt/live');
    // This entry is LIVE — so if the endpoint reads the right file, it must
    // REFUSE (not report a bogus success), and the file must survive.
    const got = await drop('sess-live', {
      repoRoot: root,
      liveness: fixedLiveness('running'),
    });

    assert.equal(got.status, 200);
    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false, 'a live worker is refused, not falsely dropped');
    assert.match(body.reason, /running/, 'the refusal names the live state, not "no manifest found"');
    assert.ok(fs.existsSync(file), 'the reader\'s file is untouched by the refusal');
  });

  it('an explicit manifestDir seam bypasses the shell and is used for read and unlink alike', async () => {
    const root = repo();
    const elsewhere = path.join(root, 'somewhere-else');
    const file = manifest(elsewhere, 'sess-seam', '/wt/seam');

    const got = await drop('sess-seam', { repoRoot: root, manifestDir: elsewhere });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true);
    assert.ok(!fs.existsSync(file), 'the unlink targeted the same directory the read did');
  });

  it('a single-checkout project with no key set still drops from .plot/agents', async () => {
    // Item 6's shape, applied to the write path: no config key, the default
    // `.plot/agents` is read and written, so today's behaviour is unchanged.
    const root = repo();
    const file = manifest(path.join(root, AGENT_MANIFEST_DIR), 'sess-default', '/wt/default');

    const got = await drop('sess-default', { repoRoot: root });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true);
    assert.ok(!fs.existsSync(file), 'the default-path manifest is removed');
  });

  it('a genuinely absent manifest is an honest idempotent success', async () => {
    // The legitimate `dropped=true`: the reader's directory holds no such
    // session, so the entry was synthesized or already reaped. This is now
    // honest — it is the SAME directory the reader read, not a wrong-place look.
    const root = repo();
    configFile(root, 'shared-registry');
    fs.mkdirSync(path.join(root, 'shared-registry'), { recursive: true });

    const got = await drop('sess-missing', { repoRoot: root });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true);
    assert.match(body.reason, /no manifest found/);
  });
});

describe('a GONE worktree is droppable; an unknown one that EXISTS is not', () => {
  // Items 5 and 5b. `classifyState` collapsed three unlike situations into
  // `unknown` — probe unrecognisable, resolver missing, worktree DELETED — and
  // only the first two mean "might be alive". Measured 2026-08-27: rows refused
  // with advice to "check the worktree manually", naming directories that had
  // been reaped and did not exist.
  //
  // Both directions are asserted, because a fix that simply drops every
  // `unknown` passes item 5 while discarding a running agent's record.

  it('item 5: an unknown entry whose worktree was deleted drops', async () => {
    const root = repo();
    configFile(root, 'shared-registry');
    // A path that is RECORDED and ABSENT — the reaped-worktree shape. This is
    // the case the old guard never asked about: it checked `!entry.worktree`
    // (no path at all) and never `existsSync` of a path it had.
    const gone = path.join(root, 'plot-wt-feature-reaped');
    const file = manifest(path.join(root, 'shared-registry'), 'sess-gone', gone);
    assert.ok(!fs.existsSync(gone), 'the fixture worktree must be absent');

    // Liveness cannot answer for a directory that is not there; that is exactly
    // how these entries reached `unknown` in production.
    const got = await drop('sess-gone', {
      repoRoot: root,
      liveness: fixedLiveness('unknown'),
    });

    assert.equal(got.status, 200);
    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true, 'a worktree that does not exist runs nothing');
    assert.ok(!fs.existsSync(file), 'the stranded manifest is removed');
  });

  it('item 5b: an unknown entry whose worktree EXISTS is still refused', async () => {
    const root = repo();
    configFile(root, 'shared-registry');
    // The live-worker case the guard was written for: the state could not be
    // verified AND the directory is there, so it might hold a running agent.
    const present = path.join(root, 'plot-wt-feature-live');
    fs.mkdirSync(present, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-present', present);

    const got = await drop('sess-present', {
      repoRoot: root,
      liveness: fixedLiveness('unknown'),
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false, 'unverifiable AND present must still refuse');
    assert.match(body.reason, /could not be verified/);
    assert.ok(fs.existsSync(file), 'the manifest survives a refusal');
  });

  it('an entry recording NO worktree path is still refused', async () => {
    // The pre-existing `!entry.worktree` case, unchanged. An agent between
    // checkouts records no path, and absence of a path is not absence of an
    // agent — so it must not be swept up by the gone-worktree widening.
    const root = repo();
    configFile(root, 'shared-registry');
    const file = manifest(path.join(root, 'shared-registry'), 'sess-nopath', '');

    const got = await drop('sess-nopath', {
      repoRoot: root,
      liveness: fixedLiveness('finished'),
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false, 'no path recorded is not the same as no directory');
    assert.ok(fs.existsSync(file), 'the manifest survives');
  });

  it('a FAILED worker whose worktree exists drops — a recorded exit IS verification', async () => {
    // The second copy of the collapse, removed 2026-09-04. `classifyState`
    // carried its own four-state list and folded `failed` into `unknown`, so a
    // worker whose process reported exit 3 was refused with *state could not be
    // verified* — a refusal whose premise the desk had already disproved. The
    // guard is unchanged in kind: it still refuses what nobody could measure.
    const root = repo();
    configFile(root, 'shared-registry');
    const present = path.join(root, 'plot-wt-feature-failed');
    fs.mkdirSync(present, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-failed', present);

    const got = await drop('sess-failed', {
      repoRoot: root,
      liveness: fixedLiveness('failed'),
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true, 'a measured non-zero exit is not an unverifiable state');
    assert.ok(!fs.existsSync(file), 'the manifest is removed');
  });

  it('a WAITING worker whose worktree exists is refused as live', async () => {
    // `waiting` is live: the agent stopped to ask and its worktree still holds a
    // half-done branch. Dropping its record would lose the question.
    const root = repo();
    configFile(root, 'shared-registry');
    const present = path.join(root, 'plot-wt-feature-asking');
    fs.mkdirSync(present, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-waiting', present);

    const got = await drop('sess-waiting', {
      repoRoot: root,
      liveness: fixedLiveness('waiting'),
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false);
    assert.match(body.reason, /still running/);
    assert.ok(fs.existsSync(file), 'the manifest survives');
  });

  it('refuses an agent BETWEEN SLICES — a finished desk whose pid is alive', async () => {
    // `the-row-reads-the-process`. The drop shares the ROW's rule rather than
    // inventing a guard: `plot-worker-state.sh` answers `finished` for a desk
    // whose wrapper sleeps between slices, and dropping that manifest would
    // remove the record of a worker still on the machine.
    //
    // `rowState` promotes it to `running`, and the existing `LIVE_STATES` guard
    // one line below does the refusing — no second rule, no second place to
    // drift.
    const root = repo();
    configFile(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-between');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-between', wt);

    const got = await drop('sess-between', {
      repoRoot: root,
      liveness: fixedLiveness('finished'),
      pidAlive: () => true,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false, 'a live process outranks a finished desk');
    assert.match(body.reason, /running/);
    assert.ok(fs.existsSync(file), 'the manifest survives');
  });

  it('still drops a finished desk whose pid is gone', async () => {
    // THE OTHER SIDE, and the reason the refinement is safe to share. A
    // refinement that promoted every finished desk would make the drop refuse
    // the whole population it exists to clean up.
    const root = repo();
    configFile(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-done');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-done', wt);

    const got = await drop('sess-done', {
      repoRoot: root,
      liveness: fixedLiveness('finished'),
      pidAlive: () => false,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true, 'a finished desk with no live process still drops');
    assert.ok(!fs.existsSync(file), 'the manifest is gone');
  });

  it('the default pid reading answers `false` for a desk holding no pid file', async () => {
    // THE DEFAULT IS LOAD-BEARING and is pinned rather than inherited. Every
    // other test in this file omits `pidAlive`, so the production default runs
    // — and it must leave `finished` droppable for a desk with no
    // `.plot-worker.pid`, or this refinement would refuse the entire estate.
    const root = repo();
    configFile(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-nopid');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-nopid', wt);

    // No `pidAlive` override: `deskPidAlive` reads the real (absent) file.
    const got = await drop('sess-nopid', {
      repoRoot: root,
      liveness: fixedLiveness('finished'),
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true, 'no pid record means no live worker');
    assert.ok(!fs.existsSync(file));
  });

  it('a RUNNING worker whose worktree is gone is still refused as live', async () => {
    // Ordering guard. The live check runs BEFORE the gone check, so a resolver
    // that positively reports `running` outranks the directory's absence. A fix
    // that tested the worktree first would drop a live worker's record the
    // moment its path became unreadable.
    const root = repo();
    configFile(root, 'shared-registry');
    const gone = path.join(root, 'plot-wt-feature-vanished');
    const file = manifest(path.join(root, 'shared-registry'), 'sess-running', gone);

    const got = await drop('sess-running', {
      repoRoot: root,
      liveness: fixedLiveness('running'),
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false, 'a positive running verdict outranks a missing directory');
    assert.match(body.reason, /still running/);
    assert.ok(fs.existsSync(file), 'the manifest survives');
  });
});

describe('#1564 — a waiting desk whose branch already merged is droppable', () => {
  // `classifyState` read the shell's `waiting` answer and returned it unrefined,
  // never asking whether the branch had since merged — the one refinement
  // `refreshStates` already applies via `mergedDeskState`. A desk whose worker
  // exited after its branch merged stayed `waiting` forever, and `LIVE_STATES`
  // refused the drop with "the agent is still running" over a desk with nothing
  // running and its work already on `main`.

  it('a waiting desk with a merged PR-index row and a dead pid drops', async () => {
    const root = repo();
    configFile(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-merged-waiting');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-merged-waiting', wt, 'bug/merged-already');

    const got = await drop('sess-merged-waiting', {
      repoRoot: root,
      liveness: fixedLiveness('waiting'),
      prIndex: () => mergedIndex('bug/merged-already'),
      pidAlive: () => false,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true, 'a waiting desk whose branch merged and whose worker exited is droppable');
    assert.ok(!fs.existsSync(file), 'the manifest is removed');
  });

  it('a waiting desk with a merged PR-index row but a LIVE pid still refuses', async () => {
    // The promotion only ever fires for a dead worker — `mergedDeskState`'s own
    // guard. A live pid means the agent is still sitting on the branch, perhaps
    // mid-slice on new work, and the drop must not remove its record.
    const root = repo();
    configFile(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-merged-waiting-alive');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-merged-alive', wt, 'bug/merged-already-alive');

    const got = await drop('sess-merged-alive', {
      repoRoot: root,
      liveness: fixedLiveness('waiting'),
      prIndex: () => mergedIndex('bug/merged-already-alive'),
      pidAlive: () => true,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false, 'a live pid outranks the merge — the agent might still be asking');
    assert.match(body.reason, /still running/);
    assert.ok(fs.existsSync(file), 'the manifest survives');
  });

  it('a waiting desk with NO merged row still refuses — the fix only promotes a merged waiting desk', async () => {
    const root = repo();
    configFile(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-still-asking');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-still-asking', wt, 'bug/not-merged-yet');

    const got = await drop('sess-still-asking', {
      repoRoot: root,
      liveness: fixedLiveness('waiting'),
      prIndex: () => mergedIndex('some/other-branch'),
      pidAlive: () => false,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false, 'no merged row for this branch means still waiting');
    assert.match(body.reason, /still running/);
    assert.ok(fs.existsSync(file), 'the manifest survives');
  });

  it('a waiting desk whose PR-index read throws leaves the shell answer standing, never invents a promotion', async () => {
    const root = repo();
    configFile(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-unreadable-index');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(path.join(root, 'shared-registry'), 'sess-unreadable', wt, 'bug/merged-already');

    const got = await drop('sess-unreadable', {
      repoRoot: root,
      liveness: fixedLiveness('waiting'),
      prIndex: () => {
        throw new Error('store unreadable');
      },
      pidAlive: () => false,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false, 'a throwing index read must not be read as "confirmed not merged"');
    assert.match(body.reason, /still running/);
    assert.ok(fs.existsSync(file), 'the manifest survives');
  });

  it('a waiting desk whose manifest branch was cleared still resolves from the worktree — the divergence this fixes', async () => {
    // `clearAssignment` writes `manifest.branch = ''` once a desk is freed. A
    // desk that is still `waiting` (a PLOT-BLOCKED marker) but whose
    // assignment was already cleared has `entry.branch === ''`, and
    // `deskBranchMerged(index, '')` is `false` by construction — never mind
    // what the PR index says about the branch actually checked out on disk.
    // Before the fix, `classifyState` asked `deskBranchMerged` about
    // `entry.branch` directly and this desk stayed `waiting` forever.
    const root = repo();
    configFile(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-sealed-waiting');
    fs.mkdirSync(wt, { recursive: true });
    // The manifest's own branch field is empty — sealed by `clearAssignment`.
    const file = manifest(path.join(root, 'shared-registry'), 'sess-sealed-waiting', wt, '');

    const got = await drop('sess-sealed-waiting', {
      repoRoot: root,
      liveness: fixedLiveness('waiting'),
      // The worktree is still checked out on the branch that merged — the
      // registry's `branchOf` reading, which this resolves the same way.
      worktrees: fixedWorktrees(wt, 'bug/merged-already'),
      prIndex: () => mergedIndex('bug/merged-already'),
      pidAlive: () => false,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true, 'the worktree\'s own branch, not the cleared manifest field, decides the merge');
    assert.ok(!fs.existsSync(file), 'the manifest is removed');
  });

  it('the default PR-index reader answers null with no scriptsDir, leaving a waiting desk waiting', async () => {
    // THE DEFAULT IS LOAD-BEARING, pinned the same way the default pid test
    // above is. No `prIndex` override: `defaultPrIndex` runs for real and,
    // with no scripts directory, degrades to null rather than throwing.
    //
    // `manifestDir` is passed explicitly (the seam `DropOptions` already
    // carries) rather than relying on `scriptsDir` to resolve the configured
    // directory via `plot-config.sh` — with `scriptsDir: ''` that resolution
    // itself degrades to the repo-relative default, which would read from the
    // wrong directory and mask this test's real subject.
    const root = repo();
    const dir = path.join(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-no-scripts-dir');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(dir, 'sess-no-scripts', wt, 'bug/merged-already');

    const got = await drop('sess-no-scripts', {
      repoRoot: root,
      scriptsDir: '',
      manifestDir: dir,
      liveness: fixedLiveness('waiting'),
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false, 'no scripts directory means the default reader answers null, not merged');
    assert.ok(fs.existsSync(file), 'the manifest survives');
  });
});

describe('drop matches a desk to its listed worktree by either path form', () => {
  /** A real desk directory and a symlink to it; `real` is the resolved form of the desk. */
  const linkedDesk = (root: string, name: string): { link: string; real: string } => {
    const target = path.join(root, `${name}-target`);
    fs.mkdirSync(target, { recursive: true });
    const link = path.join(root, `${name}-link`);
    fs.symlinkSync(target, link);
    return { link, real: fs.realpathSync(target) };
  };

  it('drops a merged desk recorded on the symlink and listed on the real path', async () => {
    const root = repo();
    const dir = path.join(root, 'shared-registry');
    const { link, real } = linkedDesk(root, 'desk-a');
    const file = manifest(dir, 'sess-link-real', link, '');

    const got = await drop('sess-link-real', {
      repoRoot: root,
      manifestDir: dir,
      liveness: fixedLiveness('waiting'),
      worktrees: fixedWorktrees(real, 'bug/merged-link'),
      prIndex: () => mergedIndex('bug/merged-link'),
      pidAlive: () => false,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true);
    assert.equal(body.reason, 'manifest removed — agent was finished');
    assert.ok(!fs.existsSync(file), 'the manifest is removed');
  });

  it('drops a merged desk recorded on the real path and listed on the symlink', async () => {
    const root = repo();
    const dir = path.join(root, 'shared-registry');
    const { link, real } = linkedDesk(root, 'desk-b');
    const file = manifest(dir, 'sess-real-link', real, '');

    const got = await drop('sess-real-link', {
      repoRoot: root,
      manifestDir: dir,
      liveness: fixedLiveness('waiting'),
      worktrees: fixedWorktrees(link, 'bug/merged-real'),
      prIndex: () => mergedIndex('bug/merged-real'),
      pidAlive: () => false,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true);
    assert.equal(body.reason, 'manifest removed — agent was finished');
    assert.ok(!fs.existsSync(file), 'the manifest is removed');
  });

  it('still refuses a live agent on a desk matched by the other path form', async () => {
    const root = repo();
    const dir = path.join(root, 'shared-registry');
    const { link, real } = linkedDesk(root, 'desk-c');
    const file = manifest(dir, 'sess-live-link', link, '');

    const got = await drop('sess-live-link', {
      repoRoot: root,
      manifestDir: dir,
      liveness: fixedLiveness('waiting'),
      worktrees: fixedWorktrees(real, 'bug/merged-live'),
      prIndex: () => mergedIndex('bug/merged-live'),
      pidAlive: () => true,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, false);
    assert.match(body.reason, /still running/);
    assert.ok(fs.existsSync(file), 'the manifest survives');
  });

  it('a waiting case with no worktrees option asks the counting lister once and answers from the manifest branch', async () => {
    const root = repo();
    const dir = path.join(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-counted');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(dir, 'sess-counted', wt, 'bug/merged-counted');

    const got = await drop('sess-counted', {
      repoRoot: root,
      manifestDir: dir,
      liveness: fixedLiveness('waiting'),
      prIndex: () => mergedIndex('bug/merged-counted'),
      pidAlive: () => false,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(got.listed, 1, 'the helper\'s lister ran once');
    assert.equal(body.dropped, true, 'the manifest branch decided the merge');
    assert.ok(!fs.existsSync(file), 'the manifest is removed');
  });

  it('under the production lister, a merged manifest branch still drops the desk', async () => {
    // No `worktrees` option and no spy: `gitWorktrees` runs for real. The temp
    // desk is never listed, so the manifest's branch decides.
    const root = repo();
    const dir = path.join(root, 'shared-registry');
    const wt = path.join(root, 'plot-wt-default-lister');
    fs.mkdirSync(wt, { recursive: true });
    const file = manifest(dir, 'sess-default-lister', wt, 'bug/merged-default');

    const { res, got } = response();
    await handleDrop(request({ session: 'sess-default-lister' }), res, {
      repoRoot: root,
      scriptsDir: SCRIPTS,
      host: 'localhost',
      port: 7777,
      manifestDir: dir,
      liveness: fixedLiveness('waiting'),
      prIndex: () => mergedIndex('bug/merged-default'),
      pidAlive: () => false,
    });

    const body = got.body as unknown as DropResult;
    assert.equal(body.dropped, true);
    assert.ok(!fs.existsSync(file), 'the manifest is removed');
  });
});
