// The last good pulse survives a restart — asserted across an ACTUAL process
// restart, never a cleared in-memory map.
//
// That distinction is the whole test file. `fleet.ts` already keeps a per-repo
// cache that every request reads while the scan refreshes it asynchronously,
// and that design is right — it is why the tab polls at 4 s without running a
// scan per request. It is process memory, and losing it on restart IS the
// defect: measured on 2026-08-17 with five agents in flight, three of them
// editing `packages/board/`, the Agents tab rendered `0 branches across 0
// plans` — an EMPTY view, not a stale one, because the operator's board runs
// under `node --watch` and every save restarts it. A test that emptied the Map
// and refilled it would pass without ever touching the mechanism at fault.
//
// So: a real git repo, the real `plot-fleet-scan.sh`, the built artifact, and
// two server processes with a kill between them.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { startServer, fetchRaw, SCRIPTS_DIR, git, rmTree, type RunningServer } from './helpers.ts';

const BRIDGE = '.plot/state/last-pulse.json';

const PLAN = `# The board survives its own restart

## Status
- **Phase:** Approved
- **Type:** bug

## Branches

### Continuity

- \`feature/board-bridges-its-restart\` — the pulse outlives the process
`;

/**
 * A repo with a real remote and a real claim, so the pulse it produces has
 * something in it worth losing. Same shape as `claimed.test.ts` builds, and
 * for the same reason: a claim is an empty `plot: claim …` commit pushed as a
 * ref, not an annotation anyone writes into the plan.
 */
function makeRepo() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-board-bridge-'));
  const repo = path.join(tmp, 'work');
  const remote = path.join(tmp, 'remote.git');
  fs.mkdirSync(repo, { recursive: true });

  execFileSync('git', ['init', '--bare', '-b', 'main', remote], { stdio: 'ignore' });
  const g = git(repo);
  g('init', '-b', 'main');
  g('config', 'user.email', 'test@example.invalid');
  g('config', 'user.name', 'Plot Test');
  g('config', 'commit.gpgsign', 'false');

  const plans = path.join(repo, 'docs/plans');
  fs.mkdirSync(path.join(plans, 'active'), { recursive: true });
  const planName = '2026-08-17-board-survives-restart.md';
  fs.writeFileSync(path.join(plans, planName), PLAN, 'utf8');
  fs.symlinkSync(path.join(plans, planName), path.join(plans, 'active', planName));

  g('add', '-A');
  g('commit', '-m', 'plan: the board survives its own restart');
  g('remote', 'add', 'origin', remote);
  g('push', '-u', 'origin', 'main');

  const claimed = 'feature/board-bridges-its-restart';
  g('checkout', '-b', claimed);
  g('commit', '--allow-empty', '-m', `plot: claim ${claimed}`);
  g('push', 'origin', claimed);
  g('checkout', 'main');

  return { tmp, repo, cleanup: () => rmTree(tmp) };
}

/**
 * A `plot-fleetctl.sh` that reports the supervisor `down`, with a summary line:
 * a run that prints none reads `unknown`, and an unknown supervisor with a fresh
 * bridge leaves the scan with the fleet. The board reads the
 * supervisor through that script, and a developer machine runs a real one: left
 * real, a fresh bridge there makes the board treat the fleet as the scan's
 * owner and spawn none, which these tests are not about.
 */
function writeNoFleet(dir: string) {
  fs.writeFileSync(path.join(dir, 'plot-fleetctl.sh'), '#!/usr/bin/env bash\necho "summary: supervisor=down"\nexit 1\n', { mode: 0o755 });
}

/** The real helper scripts with no supervisor reading — a board that scans for itself. */
function makeNoFleetScripts() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-board-nofleet-'));
  for (const name of fs.readdirSync(SCRIPTS_DIR)) {
    if (name === 'plot-fleetctl.sh') continue;
    fs.symlinkSync(path.join(SCRIPTS_DIR, name), path.join(dir, name));
  }
  writeNoFleet(dir);
  return { dir, cleanup: () => rmTree(dir) };
}

/**
 * A scripts dir whose `plot-fleet-scan.sh` and plan parser always fail, every
 * other helper symlinked from the real one. The board's scan walks in process
 * and parses every plan through `plot-plan-meta.sh`, so a parser that cannot
 * run is a scan that cannot succeed, whether it reads `origin/<main>` or the
 * checkout.
 *
 * This is how "the file answered" is separated from "a fast rescan answered".
 * Both mechanisms are wanted and both are asserted — but a server whose scan
 * cannot possibly succeed has only the bridge to serve from, so a populated
 * `/api/fleet` under it can have come from nowhere else.
 */
function makeBrokenScan() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-board-brokenscan-'));
  for (const name of fs.readdirSync(SCRIPTS_DIR)) {
    if (name === 'plot-fleet-scan.sh' || name === 'plot-fleetctl.sh' || name === 'plot-plan-meta.sh') continue;
    fs.symlinkSync(path.join(SCRIPTS_DIR, name), path.join(dir, name));
  }
  writeNoFleet(dir);
  fs.writeFileSync(
    path.join(dir, 'plot-fleet-scan.sh'),
    '#!/usr/bin/env bash\necho "scan is broken on purpose" >&2\nexit 3\n',
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(dir, 'plot-plan-meta.sh'),
    '#!/usr/bin/env bash\necho "plan parser is broken on purpose" >&2\nexit 3\n',
    { mode: 0o755 },
  );
  return { dir, cleanup: () => rmTree(dir) };
}

/**
 * Stand in for `plot-fleetd`, the bridge's only writer. The board reads the
 * bridge and writes none, so a restart test needs the fleet's half done by
 * hand: one real scan of the repo, recorded in the version-1 shape the file
 * adapter reads.
 */
function fleetdWrites(repo: string) {
  const out = execFileSync('bash', [path.join(SCRIPTS_DIR, 'plot-fleet-scan.sh'), '--json'], {
    cwd: repo,
    env: { ...process.env, PLOT_SCAN_RECORD: '0' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const file = path.join(repo, BRIDGE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    version: 1, at: Date.now(), pulse: JSON.parse(out),
    ages: [], branchUrlBase: '', approvedAt: [], ideaPlans: [],
  }), 'utf8');
}

const fetchFleet = async (port: any) => JSON.parse((await fetchRaw(port, '/api/fleet')).body);

/**
 * Plant a bridge file by hand, describing a repository state that does not
 * exist. Every row it carries is therefore identifiable as having come off the
 * disk rather than out of git — which is what lets "expired" and "outranked by
 * a real scan" be asserted at all.
 */
function plantBridge(repo: string, { at, plan, branch }: { at: number; plan: string; branch: string; }) {
  const file = path.join(repo, BRIDGE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    at,
    pulse: {
      main: 'main',
      head: 'main',
      plans: [{
        file: plan,
        phase: 'approved',
        waves: [{
          name: 'Ghosts',
          verdict: 'eligible',
          branches: [{ branch, state: 'open', deferred: false, claimed: '' }],
        }],
      }],
      summary: {
        plans: 1, waves: 1, branches: 1, claimed: 0, eligible: 1, blocked: 0, deferred: 0,
      },
    },
    ages: [],
    branchUrlBase: '',
    approvedAt: [],
    ideaPlans: [],
  }), 'utf8');
  return file;
}

/**
 * How long a test waits for a real scan to land.
 *
 * 120 SECONDS, NOT 20, AND THE EXPIRY THROWS. The old bound was 80 iterations
 * of 250 ms and a runner slower than a development machine reached it on two
 * pull requests that touched neither the bridge nor the scan.
 */
const WAIT_MS = 120_000;

/**
 * Poll until the scan has landed AND been written down.
 *
 * The two are not the same moment, and conflating them made an earlier version
 * of this suite fail for the wrong reason. `entry.pulse` is assigned as soon as
 * the scan parses — which is what flips `ready` — while the branch ages, the
 * origin, the approval dates and the idea plans are each fetched after it. The
 * bridge is written once ALL of them are in, because a payload missing half its
 * facts is not the last good answer.
 *
 * So the file is what this waits for. It is also the honest thing to wait for:
 * the restart below can only be served by something already on disk.
 */
async function waitForBridge(repo: string, port: any, { rows = 1 } = {}) {
  // A BOUND THAT EXPIRES MUST SAY SO. 80 x 250 ms was 20 seconds, and a runner
  // slower than this machine reached it: the loop returned a fleet that had not
  // scanned yet, and an assertion two lines later reported the SYMPTOM -- a
  // bridged row surviving -- rather than the cause. Measured 2026-09-13 by
  // shrinking the loop to 3 iterations here, which reproduces CI's failure
  // exactly. The bound is now 120 seconds and its expiry throws.
  const deadline = Date.now() + WAIT_MS;
  let last;
  while (Date.now() < deadline) {
    last = await fetchFleet(port);
    if (last.ready && last.rows.length >= rows) {
      fleetdWrites(repo);
      return last;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.fail(
    `the scan did not land within ${WAIT_MS}ms: ready=${last?.ready} rows=${last?.rows?.length ?? 0}`,
  );
}

describe('bridge: the last good pulse outlives the process', () => {
  let fixture: { repo: any; cleanup: any; tmp?: string; }, broken: { dir: any; cleanup: any; }, nofleet: { dir: any; cleanup: any; }, first: RunningServer | null, second: RunningServer, beforeRestart: { ready: unknown; rows: any[]; summary: { branches: any; }; ageSeconds: number; }, firstRequest: { ready: unknown; rows: string|any[]; }, afterRestart: { error: any; ready: unknown; rows: any[]; summary: { branches: unknown; }; ageSeconds: number; };

  before(async () => {
    fixture = makeRepo();
    broken = makeBrokenScan();

    // ONE: a healthy server, a real scan, a real pulse.
    nofleet = makeNoFleetScripts();
    first = await startServer(fixture.repo, { PLOT_SCRIPTS_DIR: nofleet.dir });
    beforeRestart = await waitForBridge(fixture.repo, first.port);
    first.kill();
    first = null;
    // The kill is asynchronous; the file is already written by then (the scan
    // that produced `beforeRestart` wrote it), so nothing is waited for here
    // beyond the port being free of the old listener.
    await new Promise((r) => setTimeout(r, 300));

    // TWO: the same repo, a scan that CANNOT succeed. Anything this server
    // serves came off the disk.
    second = await startServer(fixture.repo, { PLOT_SCRIPTS_DIR: broken.dir });
    // The VERY FIRST request, kept separately: this is the window the whole
    // branch exists to close. A board that only recovered once its own scan
    // finished would still serve `0 branches across 0 plans` for the measured
    // 500–1050 ms (21.2 s on a cold boot) — and under a `--watch` restart storm
    // that window is most of what an operator sees.
    firstRequest = await fetchFleet(second.port);
    // The bridge is served from the FIRST request onwards — it is read
    // synchronously in `ensureCache`, before anything is awaited. The wait here
    // is only for the failing scan to report itself, which is what makes the
    // "no second vocabulary" assertion below about the real pairing of a served
    // pulse with a live error rather than about a server that had not looked.
    for (let i = 0; i < 40; i++) {
      afterRestart = await fetchFleet(second.port);
      if (afterRestart.error) break;
      await new Promise((r) => setTimeout(r, 250));
    }
  });

  after(() => {
    first?.kill();
    second?.kill();
    broken?.cleanup();
    nofleet?.cleanup();
    fixture?.cleanup();
  });

  it('holds the pulse the fleet recorded in .plot/state/last-pulse.json', () => {
    const file = path.join(fixture.repo, BRIDGE);
    assert.ok(fs.existsSync(file), `${BRIDGE} should exist once the fleet has recorded a scan`);
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(typeof payload.at, 'number');
    assert.ok(payload.pulse.plans.length >= 1, 'the written pulse should carry the plan');
  });

  it('had a real pulse before the restart', () => {
    assert.equal(beforeRestart.ready, true);
    assert.ok(beforeRestart.rows.length >= 1, 'the first server should see the claimed branch');
  });

  it('answers the FIRST request after a restart with the previous pulse', () => {
    // The window the branch exists to close, asserted at its narrowest point:
    // no poll, no timer, no scan — the first request a page makes.
    assert.equal(firstRequest.ready, true, 'the first request must not report "no data yet"');
    assert.ok(firstRequest.rows.length >= 1, 'the first request must not render 0 branches');
  });

  it('serves the previous pulse after a restart rather than 0 branches', () => {
    // THE HEADLINE. Without the bridge this is `ready: false` with zero rows —
    // the measured `0 branches across 0 plans`.
    assert.equal(afterRestart.ready, true, 'a restarted board must not report "no data yet"');
    assert.deepEqual(
      afterRestart.rows.map((r: { branch: any; }) => r.branch).sort(),
      beforeRestart.rows.map((r: { branch: any; }) => r.branch).sort(),
    );
    assert.equal(afterRestart.summary.branches, beforeRestart.summary.branches);
  });

  it('labels the bridged pulse with its real age, not with the restart moment', () => {
    // The age is what makes it honest. `ageSeconds` drives #141's banner, the
    // `(frozen)` footer and the stopped clocks; dating a bridged payload from
    // when it was LOADED would present a ten-minute-old answer as fresh, which
    // is the one thing worse than showing nothing.
    assert.ok(
      afterRestart.ageSeconds >= beforeRestart.ageSeconds,
      `bridged age (${afterRestart.ageSeconds}s) should not be younger than the scan it came from`,
    );
  });

  it('feeds the existing stale rendering rather than inventing a second one', () => {
    // `error` + `ready: true` is exactly the pair AgentList already renders as
    // "Last scan failed: … — showing the last successful pulse below." No new
    // field, no second vocabulary for "these numbers are old".
    assert.match(afterRestart.error ?? '', /estate stage|scan/i);
  });

  it('does not overwrite the file when a scan FAILS', async () => {
    // One-directional, like every other signal here: a failure must not destroy
    // the last good answer, which is the only thing standing between a restart
    // and an empty board. The second server has been failing its scan on a 5 s
    // timer since it started.
    const file = path.join(fixture.repo, BRIDGE);
    const written = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(written.pulse.plans.length >= 1, 'the good pulse should still be on disk');
    // Wait past a refresh tick and confirm the payload is byte-identical.
    const raw = fs.readFileSync(file, 'utf8');
    await new Promise((r) => setTimeout(r, 6_000));
    assert.equal(fs.readFileSync(file, 'utf8'), raw, 'a failing scan must not rewrite the bridge');
  });
});

describe('bridge: a real scan wins immediately over the file', () => {
  let fixture: { repo: any; cleanup: any; tmp?: string; }, nofleet: { dir: any; cleanup: any; }, server: RunningServer, fleet: { rows: any[]; ready: unknown; error: unknown; };

  before(async () => {
    fixture = makeRepo();
    // A bridge from a DIFFERENT repository state: a plan and a branch that no
    // longer exist. If the file ever outranked a live scan, this row would show
    // up in the served pulse.
    plantBridge(fixture.repo, {
      at: Date.now(),
      plan: '2020-01-01-a-plan-that-is-gone.md',
      branch: 'feature/a-branch-that-is-gone',
    });

    nofleet = makeNoFleetScripts();
    server = await startServer(fixture.repo, { PLOT_SCRIPTS_DIR: nofleet.dir });
    // Wait for the REAL scan to land AND be written down — identified by the
    // branch only git knows about. The two moments differ (see
    // `waitForBridge`), and the second assertion below is about the file.
    // Same bound and the same reason as `waitForBridge`: an expiry that only
    // `break`s hands the assertions a pre-scan fleet, and they then fail about
    // the bridged row rather than about the scan that never arrived.
    const deadline = Date.now() + WAIT_MS;
    let landed = false;
    while (Date.now() < deadline) {
      fleet = await fetchFleet(server.port);
      const live = fleet.rows.some((r: { branch: string; }) => r.branch === 'feature/board-bridges-its-restart');
      // THE BRIDGED ROW'S ABSENCE IS WAITED FOR, not merely asserted after.
      //
      // This loop tested two facts and kept a third. `live` says the scan has
      // ARRIVED; it does not say the bridged rows have been REPLACED, and the
      // served payload can carry both while the replacement is in flight. The
      // snapshot kept in `fleet` was then handed to an assertion about the
      // bridged row that the loop had never checked.
      //
      // Measured 2026-09-23 in CI (run 35890754523): the suite finished in
      // 2008 ms — nowhere near the 120 s bound — with two of three sub-tests
      // passing and only `no bridged row may survive a completed scan`
      // failing. The scan had landed; the snapshot was taken one poll early.
      const stale = fleet.rows.some((r: { branch: string; }) => r.branch === 'feature/a-branch-that-is-gone');
      if (live && !stale) {
        landed = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(landed, `the real scan did not fully replace the bridge within ${WAIT_MS}ms — the assertions below would report its absence as a bridge defect`);
  });

  after(() => {
    server?.kill();
    nofleet?.cleanup();
    fixture?.cleanup();
  });

  it('replaces every bridged row the moment a scan completes', () => {
    assert.ok(
      fleet.rows.some((r: { branch: string; }) => r.branch === 'feature/board-bridges-its-restart'),
      'the live scan should have landed',
    );
    assert.ok(
      !fleet.rows.some((r: { branch: string; }) => r.branch === 'feature/a-branch-that-is-gone'),
      'no bridged row may survive a completed scan',
    );
  });

  it('leaves the file alone — the fleet is its only writer', () => {
    const written = JSON.parse(fs.readFileSync(path.join(fixture.repo, BRIDGE), 'utf8'));
    assert.ok(
      JSON.stringify(written).includes('a-branch-that-is-gone'),
      'the board must not rewrite the bridge after its own scan',
    );
  });

  it('issues the startup scan alongside the file read', () => {
    // Both, never one. The file alone leaves the board stale until the next
    // poll; the scan alone leaves the measured 500–1050 ms window (21.2 s on a
    // cold boot) empty. This assertion is the "scan" half — the board reached a
    // live answer on its own at start-up, with nothing but the initial warm to
    // do it — and the restart suite above is the "file" half.
    assert.equal(fleet.ready, true);
    assert.equal(fleet.error, null);
  });
});

describe('bridge: a repository with no origin still gets a pulse', () => {
  let fixture: { repo: any; cleanup: any; tmp?: string; }, nofleet: { dir: any; cleanup: any; }, server: RunningServer, fleet: { error: unknown; rows: any[]; };

  before(async () => {
    fixture = makeRepo();
    // No `origin`: `origin/main` does not resolve and the fetch fails. The scan
    // reads the plans from the checkout, as `plot-fleet-scan.sh` did.
    execFileSync('git', ['remote', 'remove', 'origin'], { cwd: fixture.repo, stdio: 'ignore' });
    nofleet = makeNoFleetScripts();
    server = await startServer(fixture.repo, { PLOT_SCRIPTS_DIR: nofleet.dir });
    const deadline = Date.now() + WAIT_MS;
    while (Date.now() < deadline) {
      fleet = await fetchFleet(server.port);
      if (fleet.error || fleet.rows.some((r: { branch: string; }) => r.branch === 'feature/board-bridges-its-restart')) break;
      await new Promise((r) => setTimeout(r, 250));
    }
  });

  after(() => {
    server?.kill();
    nofleet?.cleanup();
    fixture?.cleanup();
  });

  it('serves the checkout\'s plans with no scan error', () => {
    assert.equal(fleet.error, null, `the scan must not fail for a repository with no origin: ${fleet.error}`);
    assert.ok(
      fleet.rows.some((r: { branch: string; }) => r.branch === 'feature/board-bridges-its-restart'),
      'the plan in the checkout should be served',
    );
  });
});

describe('bridge: a stale-enough file is not served', () => {
  let fixture: { repo: any; cleanup: any; tmp?: string; }, broken: { dir: any; cleanup: any; }, server: RunningServer, fleet: { error: unknown; ready: unknown; rows: unknown; summary: { branches: unknown; }; };

  before(async () => {
    fixture = makeRepo();
    broken = makeBrokenScan();
    // Sixteen minutes old — past the fifteen-minute expiry. A bridge that never
    // expires is a store, and a store of git-derived state is a second source
    // of truth that can disagree with the repository (Principle 1).
    plantBridge(fixture.repo, {
      at: Date.now() - 16 * 60_000,
      plan: '2020-01-01-ancient.md',
      branch: 'feature/ancient',
    });

    server = await startServer(fixture.repo, { PLOT_SCRIPTS_DIR: broken.dir });
    // Give the failing scan a moment to land its error, so this is not merely
    // "the server had not looked yet".
    for (let i = 0; i < 40; i++) {
      fleet = await fetchFleet(server.port);
      if (fleet.error) break;
      await new Promise((r) => setTimeout(r, 250));
    }
  });

  after(() => {
    server?.kill();
    broken?.cleanup();
    fixture?.cleanup();
  });

  it('says no data rather than serving an expired pulse', () => {
    assert.equal(fleet.ready, false, 'an expired bridge must not be served');
    assert.deepEqual(fleet.rows, []);
    assert.equal(fleet.summary.branches, 0);
  });

  it('still reports the scan failure, so the page is not silently empty', () => {
    assert.ok(fleet.error, 'the failing scan must still surface its own words');
  });
});
