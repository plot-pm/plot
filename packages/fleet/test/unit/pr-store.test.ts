import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hostShell, prIndexFile, scriptsShell } from '@plot-pm/domain/adapters';
import { decodePrIndex, PR_INDEX_VERSION, type PrIndex } from '@plot-pm/domain';

import {
  PR_PENDING_REASK_LIMIT, freshPrState, refreshPrs, type PrRecord, type PrState,
} from '../../src/shared/pr-refresh.js';
import { removeTree as rmTree } from '../rm-tree.mjs';

// THE SUBJECT: the fleet's `refreshPrs` reads a durable store before its host
// call and writes it after, so the ANSWER survives the process. The fleet is
// the PR index's only writer, so the tests that write the real file live here.
// The board folds into an in-memory overlay and writes no file.
//
// THE FULL READ'S FILTER IS `--rich-open` SINCE 2026-10-02 and the delta's is
// still `--rich`. A full read asks about a history that is almost entirely
// terminal — measured 2026-10-01, all 1000 rows were — so a verdict per row
// cost 36 s of a 43 s call for answers about heads nobody can act on. A delta
// asks about the rows that CHANGED, which is the population whose verdicts are
// worth buying. The assertions below hold both forms, and the delta ones are
// the lock: a flag change that leaked into the window would drop the verdicts
// of every PR that moved.
//
// The measurement behind it: one `gh pr list --state all` with the fields the
// board needs is 29 811 ms of a 32 105 ms scan, 96%. The board refreshes every
// 5 s against that, so under load it reported "No contact with the board server
// for 12 polls" while the server was alive and inside the call.
//
// EVERY ASSERTION HERE IS ABOUT THE FILE, not about the in-memory map. The
// outage paths already keep the map and are already tested; what is new is that
// they must leave the DISK alone, because the next process inherits the disk.

/** One `pr-list --rich` line, as `plot-host.sh` emits it. */
const line = (over: Record<string, unknown> = {}): string => JSON.stringify({
  number: 1,
  title: 'a pull request',
  state: 'OPEN',
  head: 'feature/one',
  draft: false,
  checks: 'green',
  mergeable: 'mergeable',
  review: '',
  url: 'https://example.invalid/1',
  updatedAt: '2026-09-20T12:00:00Z',
  failing_checks: [],
  ...over,
});

/**
 * A fake `plot-host.sh` answering `pr-list` with fixed rows and a fixed code.
 *
 * A SCRIPT RATHER THAN A STUBBED FUNCTION, because the seam under test is the
 * real one: `refreshPrs` locates `plot-host.sh` by path and shells out to it,
 * and exit code 7 — a partial answer — is a property of that boundary rather
 * than of any object a stub could return.
 */
const fakeHost = (rows: readonly string[], code = 0, stderr = ''): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-pr-store-'));
  const body = rows.map((r) => `printf '%s\\n' ${JSON.stringify(r)}`).join('\n');
  fs.writeFileSync(
    path.join(dir, 'plot-host.sh'),
    '#!/usr/bin/env bash\n'
    // EVERY INVOCATION IS RECORDED, APPENDED RATHER THAN OVERWRITTEN. The
    // window's whole contract is about WHICH arguments went out — a cold store
    // must issue the call unchanged, and a warm one must add `--since` with the
    // stored stamp. An overwriting record would show only the last call and
    // hide exactly the comparison these tests make.
    + `printf '%s\\n' "$*" >> ${JSON.stringify(path.join(dir, 'argv'))}\n`
    + 'if [ "$1" = pr-list ]; then\n'
    + `${body}\n`
    + (stderr ? `  printf '%s\\n' ${JSON.stringify(stderr)} >&2\n` : '')
    // A CLEAN ANSWER CLAIMS ITS PAGE WHOLE, as `plot-host.sh`'s
    // `pr_list_report_complete` does for a page below its limit. A page with no
    // claim reads `possibly-truncated`, and a full read that the adapter doubts
    // folds as truncated rather than whole.
    + (code === 0 && stderr === ''
      ? `  for s in all open merged closed declined; do printf '%s\\n' "plot-host: github pr-list state=$s page complete" >&2; done\n`
      : '')
    + `  exit ${code}\nfi\nexit 0\n`,
  );
  fs.chmodSync(path.join(dir, 'plot-host.sh'), 0o755);
  return dir;
};

/** Every `plot-host.sh` invocation that scripts directory saw, in order. */
const argvOf = (scriptsDir: string): string[] => {
  const file = path.join(scriptsDir, 'argv');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() !== '');
};

const dirs: string[] = [];
/** A scripts directory whose `plot-host.sh` answers as told. */
const host = (rows: readonly string[], code = 0, stderr = ''): string => {
  const dir = fakeHost(rows, code, stderr);
  dirs.push(dir);
  return dir;
};

/** A store home the suite owns, so it never touches the operator's own. */
const storeHome = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-pr-store-home-'));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of dirs.splice(0)) rmTree(dir);
  delete process.env.PLOT_PR_INDEX_HOME;
  delete process.env.PLOT_BUDGET_HOME;
});

/**
 * Drives one refresh against a fake host and a suite-owned store.
 *
 * `backend` is pinned on the entry rather than resolved, so the store's
 * filename is known to the test and no `plot-config.sh` lookup is needed.
 */
const refresh = async (
  scriptsDir: string, home: string, entry: PrState = freshPrState(),
): Promise<PrState> => {
  process.env.PLOT_PR_INDEX_HOME = home;
  // THE SLOT CLAIMS GO SOMEWHERE THIS SUITE OWNS TOO, and that is a correctness
  // fix rather than a speed one. `slotsFile()` defaults to `~/.plot/state/`,
  // which on a developer's machine holds the claims of every LIVE board and
  // worker — measured here: five accounts, `jwloka`, `plot-pm`, `quatico`
  // among them. Without this the suite waits on the operator's real
  // concurrency cap and takes slots from it: one test spent 215 s polling for
  // a slot a running board was holding, and passed or failed by timing.
  process.env.PLOT_BUDGET_HOME = home;
  entry.backend = 'github';
  // The gate is not consulted: `refreshPrs` is called directly, which is why it
  // is exported. Driving it through `fleetPrs` would prove the cadence gate was
  // open and nothing about the store.
  const context = { repoRoot: scriptsDir, scriptDir: scriptsDir };
  await refreshPrs(
    { scripts: scriptsShell(context), host: hostShell(context), store: prIndexFile({ cwd: scriptsDir }) },
    entry,
  );
  return entry;
};

/**
 * `refresh`, with the pass's clock pinned to `now` (epoch ms).
 *
 * The streak bound and the slow-path gate both read elapsed time off this
 * clock (`startedAt - headSince`, `startedAt - prReaskAt`), so a test proving
 * what happens after the bound is spent must move the clock itself rather
 * than wait — `refresh` always reads `Date.now()`.
 */
const refreshAt = async (
  now: number, scriptsDir: string, home: string, entry: PrState = freshPrState(),
): Promise<PrState> => {
  process.env.PLOT_PR_INDEX_HOME = home;
  process.env.PLOT_BUDGET_HOME = home;
  entry.backend = 'github';
  const context = { repoRoot: scriptsDir, scriptDir: scriptsDir };
  await refreshPrs(
    {
      scripts: scriptsShell(context), host: hostShell(context),
      store: prIndexFile({ cwd: scriptsDir }), now: () => now,
    },
    entry,
  );
  return entry;
};

/** The store as it sits on disk, or null where there is none. */
const onDisk = (home: string): PrIndex | null => {
  const file = path.join(home, 'github.json');
  if (!fs.existsSync(file)) return null;
  return decodePrIndex(fs.readFileSync(file, 'utf8'));
};

describe('a whole answer is written to the store', () => {
  it('writes the rows the host returned, keyed by number', async () => {
    const home = storeHome();
    await refresh(host([line(), line({ number: 2, head: 'feature/two' })]), home);
    const held = onDisk(home);
    expect(held?.rows.map((r) => r.number)).toEqual([1, 2]);
    expect(held?.complete).toBe(true);
  });

  it('takes the watermark from the returned rows, never from the clock', async () => {
    // THE DONE-WHEN, and the fixture data is deliberately OLD — a year behind
    // the wall clock this test runs under. An implementation stamping
    // `Date.now()` writes today; the skew bug the design names is exactly that,
    // and it closes the window permanently because it never reopens.
    const home = storeHome();
    await refresh(host([
      line({ updatedAt: '2025-01-01T00:00:00Z' }),
      line({ number: 2, head: 'feature/two', updatedAt: '2025-06-01T00:00:00Z' }),
    ]), home);
    expect(onDisk(home)?.watermark).toBe('2025-06-01T00:00:00Z');
  });

  it('stores both PRs of one branch', async () => {
    // THE DONE-WHEN: catches branch-keying, the `--limit 1` defect by another
    // route — `plot-pr-merged.sh` measured three branches reported unlanded
    // whose work was on main, each masked by a duplicate the fleet opened.
    const home = storeHome();
    const head = 'feature/reopened';
    await refresh(host([
      line({ number: 10, head, state: 'CLOSED' }),
      line({ number: 11, head, state: 'OPEN' }),
    ]), home);
    const held = onDisk(home);
    expect(held?.rows).toHaveLength(2);
    expect(held?.rows.map((r) => [r.number, r.state])).toEqual([[10, 'CLOSED'], [11, 'OPEN']]);
  });

  it('round-trips each absent-value shape rather than inventing a fourth', async () => {
    // `refreshPrs` normalizes three fields to three DIFFERENT absent values.
    // Writing `false` or `"none"` for a field the host never answered
    // manufactures the verdict `an-unasked-host-is-not-an-absent-pr` removes.
    const home = storeHome();
    await refresh(host([
      JSON.stringify({
        number: 1, state: 'OPEN', head: 'feature/sparse', draft: false,
        checks: 'unknown', review: '',
      }),
    ]), home);
    const row = onDisk(home)?.rows[0];
    expect(row?.url).toBe('');
    expect(row?.mergeable).toBe('unknown');
    expect(row?.failing_checks).toEqual([]);
    // The host answered no stamp, so the store can say nothing about freshness
    // — and says nothing, rather than saying the epoch.
    expect(row?.updatedAt).toBeUndefined();
    expect(onDisk(home)?.watermark).toBeNull();
  });
});

describe('whose a PR is survives the store', () => {
  it('reads the author into the map and writes it to the store', async () => {
    const home = storeHome();
    const entry = await refresh(host([line({ author: 'jwloka' })]), home);
    expect(entry.prsByNumber?.get(1)?.author).toBe('jwloka');
    expect(onDisk(home)?.rows[0]?.author).toBe('jwloka');
  });

  it('reads an unanswered author as \'\' in the map and stores no key for it', async () => {
    const home = storeHome();
    const entry = await refresh(host([line(), line({ number: 2, head: 'feature/two', author: '' })]), home);
    expect(entry.prsByNumber?.get(1)?.author).toBe('');
    expect(entry.prsByNumber?.get(2)?.author).toBe('');
    for (const row of onDisk(home)?.rows ?? []) expect(row).not.toHaveProperty('author');
  });

  it('seeds a restarted process with the stored author', async () => {
    const home = storeHome();
    await refresh(host([line({ author: 'jwloka' })]), home);
    const restarted = await refresh(host([], 3, 'the host is unreachable'), home, freshPrState());
    expect(restarted.prsByNumber?.get(1)?.author).toBe('jwloka');
  });
});

describe('a partial answer merges rather than replaces', () => {
  // THE DONE-WHEN: catches a whole-store write that deletes every PR belonging
  // to a state that did not answer. Bitbucket has no `all` state, so its arm
  // asks once per state and may reach some and not others — dropping those rows
  // is #912, nine branches reading "commits, no PR ever opened" while two had
  // live ones.
  it('keeps the rows a partial pass did not mention', async () => {
    const home = storeHome();
    await refresh(host([line(), line({ number: 2, head: 'feature/two' })]), home);
    expect(onDisk(home)?.rows.map((r) => r.number)).toEqual([1, 2]);

    // Exit 7 with one row: a real partial answer.
    await refresh(
      host([line({ number: 2, head: 'feature/two', state: 'MERGED' })], 7, 'closed state did not answer'),
      home,
    );
    const held = onDisk(home);
    expect(held?.rows.map((r) => r.number)).toEqual([1, 2]);
    expect(held?.rows.find((r) => r.number === 2)?.state).toBe('MERGED');
  });

  it('records the store as no longer whole', async () => {
    const home = storeHome();
    await refresh(host([line()]), home);
    expect(onDisk(home)?.complete).toBe(true);
    await refresh(host([line()], 7, 'a state did not answer'), home);
    // Completeness is RECORDED, never inferred — a partial store must never
    // license "asked, and there is no PR", which is
    // `plot-fleet-scan.sh:1031`'s failure: 28 of 29 fallthrough calls were for
    // branches with no ref and no PR, re-learning NONE forever.
    expect(onDisk(home)?.complete).toBe(false);
  });

  it('drops a row a WHOLE pass no longer lists', async () => {
    const home = storeHome();
    await refresh(host([line(), line({ number: 2, head: 'feature/two' })]), home);
    // THE SECOND PASS MUST BE A FULL READ TO REPLACE, and since the delta slice
    // a warm, whole, freshly-written store is narrowed instead. The store is
    // aged past the full-read cadence so the pass this test is about is the
    // pass that happens — asserting the fold's REPLACE rule, which is what the
    // test has always been for. A delta merging here is correct and is asserted
    // separately, in `the call asks only for the delta`.
    //
    // `wholeAt` IS THE CLOCK, so that is the stamp aged. `at` moves on every
    // fold and no longer decides when a full read is due.
    const file = path.join(home, 'github.json');
    const held = decodePrIndex(fs.readFileSync(file, 'utf8'))!;
    fs.writeFileSync(file, JSON.stringify({ ...held, wholeAt: '2026-01-01T00:00:00Z' }));
    await refresh(host([line()]), home);
    expect(onDisk(home)?.rows.map((r) => r.number)).toEqual([1]);
  });

  it('keeps the rows past the cut where a full read stopped at its limit, and stores it as truncated', async () => {
    const home = storeHome();
    await refresh(host([line(), line({ number: 2, head: 'feature/two', state: 'MERGED' })]), home);
    const file = path.join(home, 'github.json');
    const held = decodePrIndex(fs.readFileSync(file, 'utf8'))!;
    fs.writeFileSync(file, JSON.stringify({ ...held, wholeAt: '2026-01-01T00:00:00Z' }));
    const cut = 'plot-host: github pr-list state=all possibly truncated (1 rows, requested limit 1 unprovable)';
    await refresh(host([line({ number: 3, head: 'feature/three' })], 0, cut), home);
    const folded = onDisk(home);
    expect(folded?.rows.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(folded?.complete).toBe(false);
    expect(folded?.truncated).toBe(true);
  });

  it('stores a full read that claims its page whole as complete, with no truncated key', async () => {
    const home = storeHome();
    await refresh(host([line()]), home);
    const folded = onDisk(home);
    expect(folded?.complete).toBe(true);
    expect(folded !== null && 'truncated' in folded).toBe(false);
  });
});

describe('the outage paths leave the file alone', () => {
  // THE DONE-WHEN, and it asserts the FILE rather than the map: a dark map
  // written to disk is inherited by the next process as good data, where an
  // in-memory one dies with this one. That is why these paths matter more once
  // a store exists, not less.
  it('an all-unknown answer does not touch the store', async () => {
    const home = storeHome();
    await refresh(host([line()]), home);
    const before = fs.readFileSync(path.join(home, 'github.json'), 'utf8');

    const entry = await refresh(host([line({ state: 'unknown' })]), home);
    // The banner fires, which is what says this path was taken at all.
    expect(entry.prError).toContain('unknown');
    expect(fs.readFileSync(path.join(home, 'github.json'), 'utf8')).toBe(before);
  });

  it('a refused call does not touch the store', async () => {
    const home = storeHome();
    await refresh(host([line()]), home);
    const before = fs.readFileSync(path.join(home, 'github.json'), 'utf8');

    const entry = await refresh(host([], 3, 'could not reach the host'), home);
    expect(entry.prError).toBeTruthy();
    expect(fs.readFileSync(path.join(home, 'github.json'), 'utf8')).toBe(before);
  });

  it('a refused call against a COLD store writes nothing at all', async () => {
    // The stronger form: a first refresh that fails must not create a file
    // describing an outage, which the next process would read as an answer.
    const home = storeHome();
    await refresh(host([], 3, 'could not reach the host'), home);
    expect(onDisk(home)).toBeNull();
  });
});

describe('a cold store costs time and never answers', () => {
  it('produces the same maps as no store at all', async () => {
    // THE DONE-WHEN: catches an implementation that writes defaults into absent
    // fields — the store looks populated and the board has invented data.
    const rows = [line(), line({ number: 2, head: 'feature/two', state: 'MERGED' })];
    const cold = await refresh(host(rows), storeHome());
    const alsoCold = await refresh(host(rows), storeHome());
    expect([...alsoCold.prsByNumber!.entries()]).toEqual([...cold.prsByNumber!.entries()]);
    expect([...alsoCold.prs!.entries()]).toEqual([...cold.prs!.entries()]);
    expect([...alsoCold.prsByHead!.entries()]).toEqual([...cold.prsByHead!.entries()]);
  });

  it('a warm store produces the same maps a cold one does', async () => {
    // The store is an optimisation, so deleting it must never change an answer.
    //
    // ASSERTED ON EVERY FIELD `PrRecord` DECLARES, rather than on the parsed
    // object. Since the delta slice a warm refresh serves maps derived from
    // STORED rows, and the store holds what `PrIndexRowSchema` names — which
    // deliberately excludes `title`, a key that rides along on the host's JSON,
    // is declared by no type and is read by nothing. Comparing the raw objects
    // would fail on that passenger and say nothing about the board's answers.
    const fields = (pr: PrRecord) => [
      pr.number, pr.head, pr.state, pr.draft, pr.checks,
      pr.review, pr.url, pr.mergeable, pr.failing_checks,
    ];
    const rows = [line(), line({ number: 2, head: 'feature/two', state: 'MERGED' })];
    const home = storeHome();
    await refresh(host(rows), home);
    const warm = await refresh(host(rows), home);
    const cold = await refresh(host(rows), storeHome());
    expect([...warm.prsByNumber!].map(([n, pr]) => [n, fields(pr)]))
      .toEqual([...cold.prsByNumber!].map(([n, pr]) => [n, fields(pr)]));
    expect([...warm.prs!].map(([h, pr]) => [h, fields(pr)]))
      .toEqual([...cold.prs!].map(([h, pr]) => [h, fields(pr)]));
  });

  it('an unreadable store leaves the board working', async () => {
    // THE DONE-WHEN: a failed write leaves the board working. A read-only
    // filesystem must cost time, not answers.
    const home = storeHome();
    fs.chmodSync(home, 0o500);
    try {
      const entry = await refresh(host([line()]), home);
      expect(entry.prsByNumber?.get(1)?.head).toBe('feature/one');
      // The store's failure is NOT reported as the host's: `prError` is the
      // banner that names the connector, and a local disk problem there would
      // send an operator to look at GitHub.
      expect(entry.prError).toBeNull();
    } finally {
      fs.chmodSync(home, 0o700);
    }
  });

  it('an unrecognised version falls back to a full read and does not throw', async () => {
    const home = storeHome();
    fs.writeFileSync(
      path.join(home, 'github.json'),
      JSON.stringify({ v: 99, connector: 'github', watermark: null, complete: true, at: 'x', rows: [] }),
    );
    const entry = await refresh(host([line()]), home);
    expect(entry.prsByNumber?.get(1)).toBeDefined();
    // And the next whole answer replaces the unreadable file rather than
    // leaving the board stuck with it forever.
    expect(onDisk(home)?.v).toBe(PR_INDEX_VERSION);
  });
});

describe('the store seeds a cold process', () => {
  // WHAT A RESTART BUYS, and the whole of this slice's own measurable win. The
  // call is unchanged, so the store cannot make it cheaper here; what it does
  // is stop the board being blank for the 29 811 ms the call takes.
  it('fills the maps from disk before the host answers', async () => {
    const home = storeHome();
    await refresh(host([line(), line({ number: 2, head: 'feature/two' })]), home);

    // A new process: a fresh entry, and a host that answers nothing at all.
    const restarted = await refresh(host([], 3, 'the host is unreachable'), home,
      freshPrState());
    // The rows came from disk, because the host refused.
    expect(restarted.prsByNumber?.get(1)?.head).toBe('feature/one');
    expect(restarted.prsByNumber?.get(2)?.head).toBe('feature/two');
  });

  it('does not stamp prAt, so the operator is told how old the data is', async () => {
    const home = storeHome();
    await refresh(host([line()]), home);
    const restarted = await refresh(host([], 3, 'unreachable'), home, freshPrState());
    // `prAt` answers "how old is this DATA". A seeded map is as old as the
    // store, and stamping it now would report stale rows as fresh — the one lie
    // this path could tell, and `prAgeSeconds` is what an operator reads to
    // decide whether to trust the screen.
    expect(restarted.prAt).toBeNull();
  });

  it('never moves a live map backwards', async () => {
    // Disk is older than a map this process already built, by construction.
    //
    // EACH PASS IS FORCED TO BE A FULL READ, by ageing the full read's own
    // clock. The subject here is the SEED — that a process which has already
    // heard from the host is never re-seeded from disk — and a delta would
    // carry number 7 forward legitimately, through the fold rather than through
    // the seed, which is the fold's rule and not this test's.
    const home = storeHome();
    const file = path.join(home, 'github.json');
    const forceFullRead = (): void => {
      const held = decodePrIndex(fs.readFileSync(file, 'utf8'))!;
      fs.writeFileSync(file, JSON.stringify({ ...held, wholeAt: '2026-01-01T00:00:00Z' }));
    };

    await refresh(host([line({ number: 7, head: 'feature/old' })]), home);
    forceFullRead();
    const entry = await refresh(host([line({ number: 8, head: 'feature/new' })]), home);
    forceFullRead();
    // A second refresh on the SAME entry must not re-seed number 7 from disk.
    await refresh(host([line({ number: 8, head: 'feature/new' })]), home, entry);
    expect([...entry.prsByNumber!.keys()]).toEqual([8]);
  });
});

describe('the call asks only for the delta', () => {
  // THE SUBJECT OF THIS WAVE. One `gh pr list --state all` over 933 pull
  // requests takes 29 811 ms with the fields the board needs; the same call
  // with `--search "updated:>"` over one day takes 943 ms for 3 rows. Factor
  // 32, with every expensive field still included — which is why the answer is
  // a delta call rather than a cache in front of the same call.
  //
  // The window is only asked for once a store exists, carries a watermark and
  // has been proven whole. `prWindowFor` owns that rule and is tested against
  // it directly; what these assert is the SEAM — that the decision reaches the
  // arguments, and that the answer reaches the maps the board serves.

  /** The `pr-list` invocation from one recorded argv line. */
  const prListCall = (scriptsDir: string, nth = 0): string =>
    argvOf(scriptsDir).filter((l) => l.startsWith('pr-list'))[nth] ?? '';

  it('a cold store issues the unchanged full call', async () => {
    // THE DONE-WHEN, and it asserts the ARGUMENTS rather than that a call
    // happened. `--since` with an empty value would still "work" and would ask
    // GitHub for `updated:>`, a syntax error the host may answer with
    // everything or with nothing.
    const scripts = host([line()]);
    await refresh(scripts, storeHome());
    expect(prListCall(scripts)).toBe('pr-list --rich-open --state all --limit 1000');
  });

  it('a warm store sends the stored watermark, byte-for-byte', async () => {
    const home = storeHome();
    await refresh(host([line({ updatedAt: '2026-09-20T18:42:10Z' })]), home);
    expect(onDisk(home)?.watermark).toBe('2026-09-20T18:42:10Z');

    const second = host([]);
    await refresh(second, home, freshPrState());
    // The stamp the HOST wrote, not this machine's rendering of it. A client
    // two seconds fast excludes the PRs updated in that gap from every later
    // window — forever, because the window never reopens.
    expect(prListCall(second))
      .toBe('pr-list --rich --state all --limit 1000 --since 2026-09-20T18:42:10Z');
  });

  it('a delta whose window returns 3 rows still serves 933', async () => {
    // THE DEFECT THE PLAN DID NOT ANTICIPATE, and the one a store-only
    // assertion passes straight through. `entry.prs`, `prsByNumber` and
    // `prsByHead` were each built inside the parse loop and assigned wholesale
    // — correct for a full read, and for a delta it would replace the whole map
    // with the window's rows and report every other branch as having no PR.
    const home = storeHome();
    const many = Array.from({ length: 12 }, (_, i) =>
      line({ number: i + 1, head: `feature/b${i + 1}`, updatedAt: '2026-09-20T10:00:00Z' }));
    await refresh(host(many), home);
    expect(onDisk(home)?.rows).toHaveLength(12);

    // A new process, and a window answering about ONE pull request.
    const entry = await refresh(
      host([line({ number: 5, head: 'feature/b5', state: 'MERGED', updatedAt: '2026-09-20T18:00:00Z' })]),
      home, freshPrState());

    // The store is right AND the maps are right. Asserting only the first is
    // what lets the board render 1 PR while the file holds 12.
    expect(onDisk(home)?.rows).toHaveLength(12);
    expect(entry.prsByNumber?.size).toBe(12);
    // The window's own row won, because the host has just spoken about it.
    expect(entry.prsByNumber?.get(5)?.state).toBe('MERGED');
    // And a row outside the window survived untouched.
    expect(entry.prsByNumber?.get(11)?.head).toBe('feature/b11');
    // `prs` is the open-only map `classify` reads: the merged one left it and
    // the other eleven stayed.
    expect(entry.prs?.has('feature/b5')).toBe(false);
    expect(entry.prs?.size).toBe(11);
    expect(entry.prsByHead?.get('feature/b11')?.number).toBe(11);
  });

  it('a delta leaves a whole store whole, and merges rather than replacing', async () => {
    // THE DEFECT THIS SLICE REMOVES, and the test that pinned it. It read
    // *a delta never writes `complete: true`* and asserted `complete: false`,
    // because `refreshPrs` computed `window.complete && partialSaid === null`
    // and a delta's window said `complete: false`. The store went partial, the
    // next refresh read `!held.complete` and asked for everything, and the
    // board made its 43 s full listing on every second refresh.
    //
    // THE MERGE IS STILL THE MERGE. A delta may not REPLACE — that would delete
    // every PR outside its window, #912 reproduced on disk — and the two
    // assertions below are the pair: the store stays whole AND keeps the row
    // the window never mentioned.
    const home = storeHome();
    await refresh(host([line({ number: 1 }), line({ number: 2, head: 'feature/two' })]), home);
    expect(onDisk(home)?.complete).toBe(true);

    await refresh(host([line({ number: 2, head: 'feature/two', state: 'MERGED' })]),
      home, freshPrState());
    expect(onDisk(home)?.complete).toBe(true);
    // The rows the window did not mention are still there, which is what makes
    // the wholeness claim true rather than merely written.
    expect(onDisk(home)?.rows.map((r) => r.number)).toEqual([1, 2]);
    // And the full read's clock did NOT move, so the daily read still falls due.
    const wholeAt = onDisk(home)?.wholeAt;
    expect(wholeAt).toBeTruthy();
    expect(onDisk(home)?.at).not.toBe(wholeAt);
  });

  it('three refreshes send one full call and two windows', async () => {
    // THE BUG'S OWN SHAPE, AND A FOLD TEST ALONE PASSES WITHOUT IT. The store
    // alternated: a full read wrote `complete: true`, the delta that followed
    // wrote `complete: false`, and the third refresh asked for everything
    // again. Asserting the FILE after two refreshes catches the fold; only the
    // call sequence catches the controller still computing the kind itself.
    //
    // ONE scripts directory for all three, because the record is appended —
    // three separate fake hosts would each show one call and hide the sequence.
    const home = storeHome();
    const shared = host([line({ updatedAt: '2026-09-20T12:00:00Z' })]);
    for (let i = 0; i < 3; i += 1) await refresh(shared, home, freshPrState());

    const calls = argvOf(shared).filter((l) => l.startsWith('pr-list'));
    expect(calls).toHaveLength(3);
    expect(calls[0]).toBe('pr-list --rich-open --state all --limit 1000');
    expect(calls[1]).toBe('pr-list --rich --state all --limit 1000 --since 2026-09-20T12:00:00Z');
    expect(calls[2]).toBe('pr-list --rich --state all --limit 1000 --since 2026-09-20T12:00:00Z');
    // Stated as the property rather than as three strings: exactly one full
    // read, whatever the window stamps turn out to be.
    expect(calls.filter((c) => !c.includes('--since'))).toHaveLength(1);
  });

  it('serves every stored PR after a window that answered about none', async () => {
    // THE DEFECT A NAIVE FIX INTRODUCES. A delta fold now writes
    // `complete: true`, so a controller reading the FOLDED STORE's flag would
    // serve this pass's rows as the whole map — and a 0-row window would report
    // every branch as having no PR. #912's shape, produced by the fix for it.
    // `refreshPrs` therefore tests the ANSWER'S KIND, which describes the call.
    const home = storeHome();
    const many = Array.from({ length: 1000 }, (_, i) =>
      line({ number: i + 1, head: `feature/b${i + 1}`, updatedAt: '2026-09-20T10:00:00Z' }));
    await refresh(host(many), home);
    expect(onDisk(home)?.rows).toHaveLength(1000);

    // A quiet estate: the window answers about nothing at all.
    const entry = await refresh(host([]), home, freshPrState());
    expect(entry.prsByNumber?.size).toBe(1000);
    expect(entry.prs?.size).toBe(1000);
    expect(entry.prsByHead?.get('feature/b1000')?.number).toBe(1000);
    // And the store is still whole and still holds them all.
    expect(onDisk(home)?.complete).toBe(true);
    expect(onDisk(home)?.rows).toHaveLength(1000);
  });

  it('a delta returning zero rows is a success, not an outage', async () => {
    // THE NORMAL STEADY STATE ON A QUIET ESTATE. A path treating "nothing
    // changed" as "the host did not answer" would raise the outage banner every
    // minute on a healthy board.
    const home = storeHome();
    await refresh(host([line()]), home);
    const before = fs.readFileSync(path.join(home, 'github.json'), 'utf8');

    const entry = await refresh(host([]), home, freshPrState());
    expect(entry.prError).toBeNull();
    // The rows survived the empty window — the fold merged nothing into them.
    expect(entry.prsByNumber?.get(1)?.head).toBe('feature/one');
    // `prAt` was stamped, because the host DID answer. An empty answer is an
    // answer, and reporting the data as older than it is would be the same lie
    // the seed path refuses to tell in the other direction.
    expect(entry.prAt).not.toBeNull();
    // The store is rewritten rather than left alone — `at` moves, so the next
    // full read is measured from this pass. The rows are unchanged.
    expect(onDisk(home)?.rows).toEqual(decodePrIndex(before)?.rows);
  });

  it('a failed delta leaves the watermark where it was', async () => {
    // THE ONE DIRECTION THIS FEATURE MAY NOT FAIL IN. A skipped window is a
    // change nobody ever sees again, so the window must still be open on the
    // next pass. Catches a `catch` block that writes a store before rethrowing.
    const home = storeHome();
    await refresh(host([line({ updatedAt: '2026-09-20T18:42:10Z' })]), home);
    const before = fs.readFileSync(path.join(home, 'github.json'), 'utf8');

    const failed = host([], 3, 'could not reach the host');
    const entry = await refresh(failed, home, freshPrState());
    expect(entry.prError).toBeTruthy();
    // The file is untouched, watermark included.
    expect(fs.readFileSync(path.join(home, 'github.json'), 'utf8')).toBe(before);

    // AND THE NEXT PASS RE-ASKS THE SAME WINDOW, which is the half that
    // matters: a store left alone is only useful if the window reopens.
    const retry = host([]);
    await refresh(retry, home, freshPrState());
    expect(prListCall(retry)).toContain('--since 2026-09-20T18:42:10Z');
  });

  it('a full read is issued again once the delta has run long enough', async () => {
    // A DELTA CANNOT SEE A DELETION: a PR the host no longer has changes
    // nothing, it simply stops being listed. Only a whole answer replaces the
    // store, and only a replacement drops the row.
    //
    // THE CLOCK IS `wholeAt`, AND AGEING `at` WOULD PASS WITH THE OLD ONE STILL
    // IN PLACE. `at` moves on every fold, delta included, so once a delta keeps
    // a store whole a healthy board's `at` is never more than one refresh old —
    // and the daily full read would never fall due again. The fixture ages the
    // full read's own stamp and deliberately leaves `at` fresh, which is the
    // state a healthy board is actually in.
    //
    // Reached by ageing the stamp rather than by waiting: a test that slept a
    // day would be a test nobody runs.
    const home = storeHome();
    await refresh(host([line({ number: 1 }), line({ number: 2, head: 'feature/two' })]), home);
    const file = path.join(home, 'github.json');
    const aged = decodePrIndex(fs.readFileSync(file, 'utf8'))!;
    fs.writeFileSync(file, JSON.stringify({
      ...aged, wholeAt: '2026-01-01T00:00:00Z', at: new Date().toISOString(),
    }));

    // The full read answers about ONE PR, and the other leaves the store —
    // which is the whole point of keeping a full read at all.
    const full = host([line({ number: 1 })]);
    await refresh(full, home, freshPrState());
    expect(prListCall(full)).toBe('pr-list --rich-open --state all --limit 1000');
    expect(onDisk(home)?.rows.map((r) => r.number)).toEqual([1]);
    expect(onDisk(home)?.complete).toBe(true);
    // And the full read stamped its own clock, so the next one is a day away.
    expect(onDisk(home)?.wholeAt).not.toBe('2026-01-01T00:00:00Z');
  });

  it('a store written by an older Plot costs exactly one full read', async () => {
    // `PR_INDEX_VERSION` 3. A version-2 store carries no `wholeAt`, so a reader
    // accepting it would have to guess whether its full read was due — against
    // `at`, the clock this slice removed. `decodePrIndex` reads it as null,
    // which is *ask the host*, so the cost is ONE full read: not zero, which
    // would serve a store this Plot cannot reason about, and not two, which
    // would mean the replacement store was not written.
    const home = storeHome();
    fs.writeFileSync(path.join(home, 'github.json'), JSON.stringify({
      v: 2, connector: 'github', watermark: '2026-09-20T12:00:00Z', complete: true,
      at: new Date().toISOString(),
      rows: [{
        number: 9, head: 'feature/old', state: 'OPEN', draft: false,
        checks: 'green', review: '', url: '',
      }],
    }));

    const shared = host([line({ updatedAt: '2026-09-20T12:00:00Z' })]);
    await refresh(shared, home, freshPrState());
    await refresh(shared, home, freshPrState());

    const calls = argvOf(shared).filter((l) => l.startsWith('pr-list'));
    expect(calls.filter((c) => !c.includes('--since'))).toHaveLength(1);
    expect(calls[0]).toBe('pr-list --rich-open --state all --limit 1000');
    // The second refresh narrowed, which is what says the full read landed as a
    // version-3 store rather than being paid again.
    expect(calls[1]).toContain('--since 2026-09-20T12:00:00Z');
    expect(onDisk(home)?.v).toBe(PR_INDEX_VERSION);
    // The old store's row is gone: a full read REPLACES, and this one did.
    expect(onDisk(home)?.rows.map((r) => r.number)).toEqual([1]);
  });

  it('a full read that failed falls back to a window, and is asked again an hour later', async () => {
    // A 504 IS NO RATE LIMIT, so `hostReaction` names no wait, the next refresh
    // comes in 60 s and the full read is still due — the heaviest query on the
    // estate, every minute. #1087 measured 46-68 s per full listing.
    //
    // ONE ENTRY ACROSS THE THREE REFRESHES, deliberately: the failure is this
    // PROCESS's observation and lives on the entry, so a fresh entry is a
    // process that never saw it and would ask the full read again at once.
    const home = storeHome();
    await refresh(host([line({ updatedAt: '2026-09-20T12:00:00Z' })]), home);
    const file = path.join(home, 'github.json');
    const stored = decodePrIndex(fs.readFileSync(file, 'utf8'))!;
    const dueAgain = () => fs.writeFileSync(file, JSON.stringify({
      ...stored, wholeAt: '2026-01-01T00:00:00Z', at: new Date().toISOString(),
    }));

    // The full read is due and the host times out.
    dueAgain();
    const entry = freshPrState();
    const failing = host([], 1, 'HTTP 504: We could not respond to your request in time');
    await refresh(failing, home, entry);
    expect(prListCall(failing)).toBe('pr-list --rich-open --state all --limit 1000');
    expect(entry.prError).toContain('504');
    expect(entry.prFullReadFailedAt).not.toBeNull();
    // THE STORE IS UNTOUCHED by a failure, so the full read is still due.
    expect(decodePrIndex(fs.readFileSync(file, 'utf8'))?.wholeAt).toBe('2026-01-01T00:00:00Z');

    // The next refresh in the same process asks a WINDOW rather than repeating
    // the query that just ran too long.
    const after = host([]);
    await refresh(after, home, entry);
    expect(prListCall(after)).toBe(
      'pr-list --rich --state all --limit 1000 --since 2026-09-20T12:00:00Z');

    // AND THE OTHER HALF: one hour on, the full read is asked again. A fallback
    // with no expiry would never see a deleted PR again — one permanent cost
    // traded for one permanent blind spot.
    entry.prFullReadFailedAt = Date.now() - 61 * 60 * 1000;
    const later = host([line({ updatedAt: '2026-09-20T12:00:00Z' })]);
    await refresh(later, home, entry);
    expect(prListCall(later)).toBe('pr-list --rich-open --state all --limit 1000');
    // A full read that answered clears the latch, so the next failure gets its
    // own full hour rather than inheriting a spent one.
    expect(entry.prFullReadFailedAt).toBeNull();
  });

  it('a partial store is never narrowed against', async () => {
    // A partial store has rows it has NEVER seen — belonging to a state that
    // did not answer — and a window over `updated:>` would never see them
    // either, because they did not change. Narrowing against it makes the gap
    // permanent.
    //
    // THIS TEST PINNED STEP 3 OF THE ALTERNATION, and its subject is unchanged.
    // What changed is which answers reach it: a PARTIAL answer still unproves
    // the store, and a healthy delta no longer does. So the premise is stated
    // rather than left implicit — the store is partial because a state did not
    // answer, and for no other reason.
    const home = storeHome();
    await refresh(host([line({ updatedAt: '2026-09-20T18:42:10Z' })], 7, 'a state did not answer'), home);
    expect(onDisk(home)?.complete).toBe(false);
    expect(onDisk(home)?.watermark).toBe('2026-09-20T18:42:10Z');
    // A partial answer at a cold store proves no full read, so there is no
    // full-read clock either — and that alone would already force the full read.
    expect(onDisk(home)).not.toHaveProperty('wholeAt');

    const next = host([line()]);
    await refresh(next, home, freshPrState());
    expect(prListCall(next)).toBe('pr-list --rich-open --state all --limit 1000');
  });

  it('a partial full read falls back to a window inside the grace, and is asked again an hour later', async () => {
    // A PARTIAL ANSWER TO A FULL-READ WINDOW IS A FULL READ THAT FAILED FOR
    // SOME STATES. Paging a full read on Bitbucket costs one request per 50
    // rows, so repeating it every ordinary tick to re-ask a state that just
    // 429'd would spend the budget `PR_REQUESTS_PER_REFRESH.bitbucket` counts as 1 — the
    // same cost a thrown full-read failure already stands down for.
    const home = storeHome();
    await refresh(host([line({ updatedAt: '2026-09-20T12:00:00Z' })]), home);
    const file = path.join(home, 'github.json');
    const stored = decodePrIndex(fs.readFileSync(file, 'utf8'))!;
    fs.writeFileSync(file, JSON.stringify({
      ...stored, wholeAt: '2026-01-01T00:00:00Z', at: new Date().toISOString(),
    }));

    // The full read is due, and the merged state 429s while the rest answer.
    const entry = freshPrState();
    const partial = host([line({ updatedAt: '2026-09-20T12:00:00Z' })], 7, 'HTTP 429: rate limit for this resource');
    await refresh(partial, home, entry);
    expect(prListCall(partial)).toBe('pr-list --rich-open --state all --limit 1000');
    expect(entry.prError).toContain('429');
    expect(entry.prFullReadFailedAt).not.toBeNull();
    // The rows that did answer are kept: a partial answer is not a refusal.
    expect(onDisk(home)?.rows.map((r) => r.number)).toEqual([1]);
    expect(onDisk(home)?.complete).toBe(false);

    // The next refresh in the same process asks a WINDOW rather than repeating
    // the paged full read that just cost a throttled state.
    const after = host([]);
    await refresh(after, home, entry);
    expect(prListCall(after)).toBe(
      'pr-list --rich --state all --limit 1000 --since 2026-09-20T12:00:00Z');

    // AND THE OTHER HALF: one hour on, the full read is asked again.
    entry.prFullReadFailedAt = Date.now() - 61 * 60 * 1000;
    const later = host([line({ updatedAt: '2026-09-20T12:00:00Z' })]);
    await refresh(later, home, entry);
    expect(prListCall(later)).toBe('pr-list --rich-open --state all --limit 1000');
    expect(entry.prFullReadFailedAt).toBeNull();
  });

  it('a partial DELTA merges and stays partial', async () => {
    // The two facts are separate and both point the same way here: the answer
    // was neither a full read nor whole, so it may only merge.
    const home = storeHome();
    await refresh(host([
      line({ number: 1, updatedAt: '2026-09-20T10:00:00Z' }),
      line({ number: 2, head: 'feature/two', updatedAt: '2026-09-20T11:00:00Z' }),
    ]), home);

    const entry = await refresh(
      host([line({ number: 2, head: 'feature/two', state: 'MERGED', updatedAt: '2026-09-20T18:00:00Z' })],
        7, 'the closed state did not answer'),
      home, freshPrState());
    // The gap is still SAID — a short list reported as whole is the quiet wrong
    // answer this path refuses everywhere.
    expect(entry.prError).toContain('did not answer');
    expect(onDisk(home)?.complete).toBe(false);
    expect(onDisk(home)?.rows.map((r) => r.number)).toEqual([1, 2]);
    // And the maps carry both, not just the one row that answered.
    expect(entry.prsByNumber?.size).toBe(2);
  });
});

describe('the full read asks verdicts of open PRs only', () => {
  // THE SEAM THIS SLICE OWNS. The adapter makes the cheap call and the fold
  // keeps the held verdicts; what these assert is that the decision reaches the
  // ARGUMENTS, and that a terminal row arriving with absent verdicts does not
  // erase what the store already proved.

  /** The `pr-list` invocation from one recorded argv line. */
  const prListCall = (scriptsDir: string, nth = 0): string =>
    argvOf(scriptsDir).filter((l) => l.startsWith('pr-list'))[nth] ?? '';

  /** A terminal row as the plain half of `--rich-open` emits it. */
  const terminal = (over: Record<string, unknown> = {}): string => line({
    state: 'MERGED',
    checks: 'unknown',
    mergeable: 'unknown',
    review: '',
    failing_checks: [],
    ...over,
  });

  it('sends ONE pr-list call, and it carries --rich-open', async () => {
    // ONE CALL PER REFRESH, which is why `PR_REQUESTS_PER_REFRESH` needs no new
    // arithmetic: the adapter makes two HOST calls inside the one question, and
    // the budget counts questions. A second `pr-list` here would mean the board
    // had grown a call it never declared.
    const scripts = host([line()]);
    await refresh(scripts, storeHome());
    const calls = argvOf(scripts).filter((l) => l.startsWith('pr-list'));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe('pr-list --rich-open --state all --limit 1000');
    expect(calls[0]).not.toContain('--since');
  });

  it('leaves the store untouched when the split call exits non-zero', async () => {
    // THE FIXTURE THE BRIEF NAMES: the open half succeeds and the all half
    // fails. The adapter buffers both and prints neither, so this arrives as a
    // non-zero exit with no rows — and the store must be byte-identical. An
    // implementation that printed the open rows and exited 0 would fold a store
    // holding three PRs where the history holds a thousand.
    const home = storeHome();
    await refresh(host([line({ updatedAt: '2026-09-20T12:00:00Z' })]), home);
    const before = fs.readFileSync(path.join(home, 'github.json'), 'utf8');

    // Exit 3 with no rows is what a failed half produces.
    await refresh(host([], 3, 'plot-host: pr-list: gh: all call down'), home, freshPrState());
    expect(fs.readFileSync(path.join(home, 'github.json'), 'utf8')).toBe(before);
  });

  it('keeps a held MERGED row\'s verdicts across the split full read', async () => {
    // THE WHOLE POINT, THROUGH THE SEAM. The first refresh stores a rich
    // `MERGED` row; the second is a full read whose terminal row carries the
    // absent values, exactly as `--rich-open` now emits it. Without the fold's
    // half this is where every held verdict would become `unknown`.
    const home = storeHome();
    await refresh(host([line({
      number: 5, head: 'feature/five', state: 'MERGED',
      checks: 'green', mergeable: 'mergeable', review: 'APPROVED',
      updatedAt: '2026-09-20T12:00:00Z',
    })]), home);
    expect(onDisk(home)?.rows[0]).toMatchObject({ checks: 'green', review: 'APPROVED' });

    // A FULL READ, NOT A DELTA: the store's `wholeAt` is aged out so
    // `prWindowFor` asks for everything, which is the call that carries
    // `--rich-open`.
    const aged = onDisk(home) as PrIndex;
    fs.writeFileSync(path.join(home, 'github.json'), JSON.stringify({
      ...aged, wholeAt: '2026-09-01T00:00:00Z', at: '2026-09-01T00:00:00Z',
    }));
    const second = host([terminal({
      number: 5, head: 'feature/five', updatedAt: '2026-10-01T12:00:00Z',
    })]);
    await refresh(second, home, freshPrState());
    expect(prListCall(second)).toBe('pr-list --rich-open --state all --limit 1000');
    expect(onDisk(home)?.rows[0]).toMatchObject({
      number: 5,
      state: 'MERGED',
      // Held, because the split read did not ask.
      checks: 'green',
      mergeable: 'mergeable',
      review: 'APPROVED',
      // The host's, because it did answer this one.
      updatedAt: '2026-10-01T12:00:00Z',
    });
  });

  it('serves a terminal row with no held verdicts as unavailable, never green', async () => {
    // ABSENT IS NOT FALSE, at the boundary a reader sees. A PR the store has
    // never held arrives `unknown`, and `agentPr` is the one reader a terminal
    // row reaches — through `prsByHead`, for the link. `prStates` answers
    // `closed` for a CLOSED row before reading `checks` at all, and `unknown`
    // for a MERGED one whose mergeability it cannot read.
    const home = storeHome();
    const scripts = host([
      terminal({ number: 11, head: 'feature/merged', state: 'MERGED' }),
      terminal({ number: 12, head: 'feature/closed', state: 'CLOSED' }),
    ]);
    const entry = await refresh(scripts, home);
    const merged = entry.prsByHead?.get('feature/merged');
    const closed = entry.prsByHead?.get('feature/closed');
    expect(merged?.checks).toBe('unknown');
    expect(closed?.checks).toBe('unknown');
    // NOT in the open map, so no verdict of theirs reaches `classify`.
    expect(entry.prs?.get('feature/merged')).toBeUndefined();
    expect(entry.prs?.get('feature/closed')).toBeUndefined();
  });
});

describe('a pending check is asked again (#1277)', () => {
  // THE DEFECT: a completed check does not move `updatedAt`, so a plain delta
  // never sees it — a PR that finished CI stayed `pending` on screen for as
  // long as 24h, until the next full read. The fix asks the host a SECOND
  // question on a delta: by number, about every stored OPEN+`pending` row.
  //
  // THE DONE-WHEN THIS WAVE EXISTS FOR: a double answering every call
  // identically proves nothing, because the plain delta's own rows could
  // carry the fix by accident. `twoFacedHost` answers the PLAIN delta
  // (carries `--since`, no `--state open`-only shape) with one set of rows
  // and the RE-ASK (`--state open`, no `--since`) with a different set, so a
  // test can tell which call actually produced the PR landing as green.

  /** The `pr-list` invocation from one recorded argv line. */
  const prListCall = (scriptsDir: string, nth = 0): string =>
    argvOf(scriptsDir).filter((l) => l.startsWith('pr-list'))[nth] ?? '';

  const reaskArgv = 'pr-list --rich --state open';

  /**
   * A fake host that answers the re-ask (`--state open`, no `--since`)
   * differently from every other `pr-list` shape.
   *
   * Matches by the EXACT re-ask argv rather than "contains `--state open`",
   * because the plain full-read-from-cold call also has no `--since` and must
   * not be confused with a re-ask that only ever fires on a delta.
   */
  const twoFacedHost = (plainRows: readonly string[], reaskRows: readonly string[]): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-pr-store-'));
    const plainBody = plainRows.map((r) => `printf '%s\\n' ${JSON.stringify(r)}`).join('\n') || ':';
    const reaskBody = reaskRows.map((r) => `printf '%s\\n' ${JSON.stringify(r)}`).join('\n') || ':';
    fs.writeFileSync(
      path.join(dir, 'plot-host.sh'),
      '#!/usr/bin/env bash\n'
      + `printf '%s\\n' "$*" >> ${JSON.stringify(path.join(dir, 'argv'))}\n`
      + 'if [ "$1" = pr-list ]; then\n'
      + `  if [ "$*" = ${JSON.stringify(reaskArgv)} ]; then\n${reaskBody}\n`
      + `  else\n${plainBody}\n  fi\n`
      + 'fi\nexit 0\n',
    );
    fs.chmodSync(path.join(dir, 'plot-host.sh'), 0o755);
    dirs.push(dir);
    return dir;
  };

  /** A stored row, written by a full read, with the given `checks`/`state`. */
  const seedStore = async (home: string, over: Record<string, unknown> = {}): Promise<void> => {
    await refresh(host([line({
      number: 9, head: 'feature/nine', state: 'OPEN', checks: 'pending',
      updatedAt: '2026-09-20T12:00:00Z', ...over,
    })]), home);
  };

  it('re-asks by number when a stored OPEN PR is still pending', async () => {
    const home = storeHome();
    await seedStore(home);
    expect(onDisk(home)?.rows[0]).toMatchObject({ number: 9, checks: 'pending' });

    // A delta follows, carrying `--since`; nothing in ITS window mentions #9,
    // but the stored row is OPEN and `pending` so the re-ask fires too.
    const scripts = twoFacedHost(
      [],
      [line({
        number: 9, head: 'feature/nine', state: 'OPEN', checks: 'green',
        updatedAt: '2026-09-20T12:00:00Z',
      })],
    );
    const entry = await refresh(scripts, home, freshPrState());

    const calls = argvOf(scripts).filter((l) => l.startsWith('pr-list'));
    expect(calls).toHaveLength(2);
    expect(calls[1]).toBe(reaskArgv);
    expect(onDisk(home)?.rows.find((r) => r.number === 9)?.checks).toBe('green');
    expect(entry.prsByNumber?.get(9)?.checks).toBe('green');
  });

  it('does not re-ask a stored OPEN PR whose checks are already green', async () => {
    const home = storeHome();
    await refresh(host([line({ number: 9, head: 'feature/nine', checks: 'green' })]), home);

    const scripts = twoFacedHost([], [line({ number: 9, head: 'feature/nine', checks: 'green' })]);
    await refresh(scripts, home, freshPrState());
    expect(argvOf(scripts).filter((l) => l.startsWith('pr-list'))).toHaveLength(1);
  });

  it('does not re-ask a stored MERGED PR even if it is stored as pending', async () => {
    // A terminal row is never re-asked — merged or closed is the host's last
    // word, and `pendingOpenPrNumbers` filters on `state === 'OPEN'` for
    // exactly this reason.
    const home = storeHome();
    await refresh(host([line({
      number: 9, head: 'feature/nine', state: 'MERGED', checks: 'pending',
    })]), home);

    const scripts = twoFacedHost([], [line({ number: 9, head: 'feature/nine', checks: 'green' })]);
    await refresh(scripts, home, freshPrState());
    expect(argvOf(scripts).filter((l) => l.startsWith('pr-list'))).toHaveLength(1);
  });

  it('does not re-ask on a full read — the cold call already covers it', async () => {
    // `window.since === null` on a cold store, so `pendingOpenPrNumbers` is
    // never consulted: there is nothing stored yet to be pending FROM, and the
    // full read's own `--rich-open` already asks every open PR's verdict.
    const scripts = twoFacedHost([line()], [line({ checks: 'green' })]);
    await refresh(scripts, storeHome());
    expect(argvOf(scripts).filter((l) => l.startsWith('pr-list'))).toHaveLength(1);
    expect(prListCall(scripts)).toBe('pr-list --rich-open --state all --limit 1000');
  });

  it('keeps pending, the watermark, and the next --since when still unresolved', async () => {
    const home = storeHome();
    await seedStore(home);
    const watermarkBefore = onDisk(home)?.watermark;

    // The re-ask answers, and the PR is STILL pending with the SAME updatedAt
    // — no progress.
    const scripts = twoFacedHost(
      [],
      [line({
        number: 9, head: 'feature/nine', state: 'OPEN', checks: 'pending',
        updatedAt: '2026-09-20T12:00:00Z',
      })],
    );
    await refresh(scripts, home, freshPrState());

    expect(onDisk(home)?.rows.find((r) => r.number === 9)?.checks).toBe('pending');
    expect(onDisk(home)?.watermark).toBe(watermarkBefore);

    // And the NEXT delta's --since is unchanged by the re-ask having run.
    const next = twoFacedHost([], []);
    await refresh(next, home, freshPrState());
    expect(prListCall(next)).toBe(`pr-list --rich --state all --limit 1000 --since ${watermarkBefore}`);
  });

  it('leaves the stored pending row untouched when the re-ask call fails', async () => {
    const home = storeHome();
    await seedStore(home);
    const before = fs.readFileSync(path.join(home, 'github.json'), 'utf8');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-pr-store-'));
    dirs.push(dir);
    fs.writeFileSync(
      path.join(dir, 'plot-host.sh'),
      '#!/usr/bin/env bash\n'
      + `printf '%s\\n' "$*" >> ${JSON.stringify(path.join(dir, 'argv'))}\n`
      + 'if [ "$1" = pr-list ]; then\n'
      + `  if [ "$*" = ${JSON.stringify(reaskArgv)} ]; then\n`
      + '    printf \'%s\\n\' "plot-host: pr-list: gh: rate limited" >&2\n'
      + '    exit 3\n'
      + '  fi\n'
      + `${[line({
        number: 1, head: 'feature/one', updatedAt: '2026-09-20T13:00:00Z',
      })].map((r) => `printf '%s\\n' ${JSON.stringify(r)}`).join('\n')}\n`
      + 'fi\nexit 0\n',
    );
    fs.chmodSync(path.join(dir, 'plot-host.sh'), 0o755);

    const entry = await refresh(dir, home, freshPrState());
    expect(fs.readFileSync(path.join(home, 'github.json'), 'utf8')).not.toBe(before);
    expect(onDisk(home)?.rows.find((r) => r.number === 9)?.checks).toBe('pending');
    // A failed re-ask is not a failed FULL read — only `window.kind ===
    // 'whole'` sets this latch, and a re-ask never is one.
    expect(entry.prFullReadFailedAt).toBeNull();
  });

  it('stops re-asking a number once it has been stuck past the bound', async () => {
    const home = storeHome();
    await seedStore(home);

    const stillPending = [line({
      number: 9, head: 'feature/nine', state: 'OPEN', checks: 'pending',
      updatedAt: '2026-09-20T12:00:00Z',
    })];
    let entry = freshPrState();
    const scriptDirs: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const scripts = twoFacedHost([], stillPending);
      scriptDirs.push(scripts);
      entry = await refresh(scripts, home, entry);
    }

    // The limit is 5 consecutive no-progress answers: the 6th refresh's delta
    // must not carry a re-ask call anymore.
    const lastCalls = argvOf(scriptDirs[5]).filter((l) => l.startsWith('pr-list'));
    expect(lastCalls).toHaveLength(1);
    expect(lastCalls[0]).not.toBe(reaskArgv);
  });

  it(
    'a long-open PR past the streak bound still settles once checks go green (#2560)',
    async () => {
      // THE MEASURED SHAPE, PR #2550: a draft whose checks finished green while
      // its `updatedAt` stayed put, open long enough that `headSince` already
      // exceeds `Checks wait` by the time the streak is spent. Before the fix,
      // the slow path also gated on `headSince` being younger than `Checks
      // wait`; once both the streak limit AND that age gate were closed, the
      // filter at `askable` dropped the number for good — no more host calls
      // ask about it, ever, however long it keeps being asked about on every
      // later delta, and the row settles only on the next whole read (up to
      // 24h). The fix drops the age gate: the slow cadence keeps running.
      const home = storeHome();
      const t0 = 1_700_000_000_000;
      const checksWaitMs = 3_600_000; // `Checks wait`, 1h.
      const headSha = 'b4d003b51';

      // Seed: a full read at t0 stores #9 OPEN+pending, headSince = t0.
      await refreshAt(t0, host([line({
        number: 9, head: 'feature/nine', state: 'OPEN', checks: 'pending',
        updatedAt: '2026-09-20T12:00:00Z', headSha,
      })]), home);
      expect(onDisk(home)?.rows.find((r) => r.number === 9)?.headSince)
        .toBe(new Date(t0).toISOString());

      // Five deltas, one per minute, each re-asked and each answering
      // STILL pending with the same updatedAt/headSha — no progress each
      // time, so the streak reaches PR_PENDING_REASK_LIMIT (5).
      const stillPending = [line({
        number: 9, head: 'feature/nine', state: 'OPEN', checks: 'pending',
        updatedAt: '2026-09-20T12:00:00Z', headSha,
      })];
      let entry = freshPrState();
      const scriptDirs: string[] = [];
      for (let i = 1; i <= 5; i += 1) {
        const scripts = twoFacedHost([], stillPending);
        scriptDirs.push(scripts);
        // eslint-disable-next-line no-await-in-loop -- each pass depends on the entry the previous one produced.
        entry = await refreshAt(t0 + i * 60_000, scripts, home, entry);
      }
      expect(onDisk(home)?.rows.find((r) => r.number === 9)?.checks).toBe('pending');

      // One hour and one minute after the head was first seen — past `Checks
      // wait` — and spent past the streak limit. The host now answers green,
      // same head.
      const tPastBound = t0 + checksWaitMs + 60_000;
      const scriptsGreenHost = twoFacedHost([], [line({
        number: 9, head: 'feature/nine', state: 'OPEN', checks: 'green', headSha,
      })]);
      await refreshAt(tPastBound, scriptsGreenHost, home, entry);

      // THE FIX: the re-ask still fires past the age gate, and the row settles
      // to green on disk.
      const calls = argvOf(scriptsGreenHost).filter((l) => l.startsWith('pr-list'));
      expect(calls).toHaveLength(2);
      expect(calls[1]).toBe(reaskArgv);
      expect(onDisk(home)?.rows.find((r) => r.number === 9)?.checks).toBe('green');
    },
  );

  describe('two spent PRs share one re-ask schedule (#2605)', () => {
    const t0 = 1_700_000_000_000;
    const pendingRow = (number: number, checks = 'pending'): string => line({
      number, head: `feature/n${number}`, state: 'OPEN', checks,
      updatedAt: '2026-09-20T12:00:00Z',
    });

    /** A store holding #8 and #9 pending, and an entry whose streaks are spent with stamps 150 s apart. */
    const seedSpent = async (home: string): Promise<PrState> => {
      await refreshAt(t0, host([pendingRow(8), pendingRow(9)]), home);
      const entry = freshPrState();
      entry.prPendingReaskStreak.set(8, PR_PENDING_REASK_LIMIT);
      entry.prPendingReaskStreak.set(9, PR_PENDING_REASK_LIMIT);
      entry.prReaskAt.set(8, t0 - 240_000);
      entry.prReaskAt.set(9, t0 - 90_000);
      return entry;
    };

    it('asks at most two re-asks over ten minutes of deltas', async () => {
      const home = storeHome();
      let entry = await seedSpent(home);
      let reasks = 0;
      for (let i = 1; i <= 10; i += 1) {
        const scripts = twoFacedHost([], [pendingRow(8), pendingRow(9)]);
        // eslint-disable-next-line no-await-in-loop -- each pass depends on the entry the previous one produced.
        entry = await refreshAt(t0 + i * 60_000, scripts, home, entry);
        reasks += argvOf(scripts).filter((l) => l === reaskArgv).length;
      }
      expect(reasks).toBeLessThanOrEqual(2);
    });

    it('folds the answer into both rows when only the older one is due', async () => {
      const home = storeHome();
      const entry = await seedSpent(home);
      const scripts = twoFacedHost([], [pendingRow(8, 'green'), pendingRow(9, 'green')]);
      await refreshAt(t0 + 60_000, scripts, home, entry);
      expect(argvOf(scripts).filter((l) => l === reaskArgv)).toHaveLength(1);
      const rows = onDisk(home)?.rows ?? [];
      expect(rows.find((r) => r.number === 8)?.checks).toBe('green');
      expect(rows.find((r) => r.number === 9)?.checks).toBe('green');
    });
  });
});

describe('the index records the review', () => {
  // THE SHAPE: these rows are the GitHub rollup arm's real output. The four
  // field values below (`plotReview`/`plotReviewSha`/`plotReviewAt`/`ciChecks`)
  // were produced by running the committed `plot_review_ctx`/`ci_checks_of` jq
  // against `gh`'s OWN executed GraphQL rollup for this repository's PR #2928 —
  // a CI-green PR whose `plot/review` status context answered SUCCESS. The
  // `pending`/`failure` variants substitute that one context's `state` field on
  // the same captured JSON, because this repository's full `plot/review`
  // history (100 PRs scanned, 2026-10-29) never recorded any non-SUCCESS
  // answer to substitute verbatim — reported as a judgement call.
  const headSha = 'f3a9c21b7e4d5681af02c9de4b7281a6c9d4e5f0';

  const reaskArgv = 'pr-list --rich --state open';

  /**
   * A fake host that answers the re-ask (`--state open`, no `--since`)
   * differently from every other `pr-list` shape. Same shape as the
   * `twoFacedHost` inside `'a pending check is asked again (#1277)'` above,
   * copied rather than hoisted — this file's convention is a per-describe
   * local helper (`prListCall` is defined three times already).
   *
   * MATCHES BY PREFIX, NOT EXACT EQUALITY, unlike the #1277 block's own
   * `twoFacedHost`: every row here carries `checksSha`, which makes
   * `pr-refresh.ts`'s rotation append `--bound-shas {...}` to the re-ask argv.
   * An exact-equality match against the bare `reaskArgv` would silently fall
   * through to the plain branch and never prove anything.
   */
  const twoFacedHost = (plainRows: readonly string[], reaskRows: readonly string[]): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-pr-store-'));
    const plainBody = plainRows.map((r) => `printf '%s\\n' ${JSON.stringify(r)}`).join('\n') || ':';
    const reaskBody = reaskRows.map((r) => `printf '%s\\n' ${JSON.stringify(r)}`).join('\n') || ':';
    fs.writeFileSync(
      path.join(dir, 'plot-host.sh'),
      '#!/usr/bin/env bash\n'
      + `printf '%s\\n' "$*" >> ${JSON.stringify(path.join(dir, 'argv'))}\n`
      + 'if [ "$1" = pr-list ]; then\n'
      + `  case "$*" in\n    ${JSON.stringify(reaskArgv)}*)\n${reaskBody}\n      ;;\n`
      + `    *)\n${plainBody}\n      ;;\n  esac\n`
      + 'fi\nexit 0\n',
    );
    fs.chmodSync(path.join(dir, 'plot-host.sh'), 0o755);
    dirs.push(dir);
    return dir;
  };

  const reviewedLine = (over: Record<string, unknown> = {}): string => line({
    number: 1, head: 'feature/one', checks: 'green', headSha, checksSha: headSha,
    plotReview: 'success', plotReviewSha: headSha, plotReviewAt: '2026-10-20T10:00:00Z',
    ciChecks: 'green',
    ...over,
  });

  it('writes plotReview, plotReviewSha, plotReviewAt and ciChecks from a whole read', async () => {
    const home = storeHome();
    await refresh(host([reviewedLine()]), home);
    const row = onDisk(home)?.rows[0];
    expect(row).toMatchObject({
      plotReview: 'success', plotReviewSha: headSha,
      plotReviewAt: '2026-10-20T10:00:00Z', ciChecks: 'green',
    });
  });

  it('writes plotReview: "absent" with no sha or timestamp when the rollup names no review context', async () => {
    const home = storeHome();
    await refresh(host([line({
      number: 1, head: 'feature/one', checks: 'green', headSha, checksSha: headSha,
      plotReview: 'absent', ciChecks: 'green',
    })]), home);
    const row = onDisk(home)?.rows[0];
    expect(row?.plotReview).toBe('absent');
    expect(row?.plotReviewSha).toBeUndefined();
    expect(row?.plotReviewAt).toBeUndefined();
  });

  it('leaves plotReview, plotReviewSha, plotReviewAt and ciChecks absent on a plain row with none of the four fields', async () => {
    // Jenkins and Bitbucket never request a rollup, so `pr-refresh.ts`'s
    // `storeRow` must not invent a value for a PR none of the four arrived on.
    const home = storeHome();
    await refresh(host([line({ number: 1, head: 'feature/one' })]), home);
    const row = onDisk(home)?.rows[0];
    expect(row).not.toHaveProperty('plotReview');
    expect(row).not.toHaveProperty('plotReviewSha');
    expect(row).not.toHaveProperty('plotReviewAt');
    expect(row).not.toHaveProperty('ciChecks');
  });

  it('round-trips a pending review distinctly from a failing one, both on a CI-green row', async () => {
    // THE DONE-WHEN THIS TEST IS FOR: CI-red and review-failure must not
    // collapse into the same `checks` reading. Both rows below keep
    // `checks: 'green'` and `ciChecks: 'green'` — only `plotReview` differs.
    const home = storeHome();
    await refresh(host([
      reviewedLine({ number: 1, head: 'feature/one', plotReview: 'pending' }),
      reviewedLine({ number: 2, head: 'feature/two', plotReview: 'failure' }),
    ]), home);
    const rows = onDisk(home)?.rows ?? [];
    expect(rows.find((r) => r.number === 1)).toMatchObject({ checks: 'green', ciChecks: 'green', plotReview: 'pending' });
    expect(rows.find((r) => r.number === 2)).toMatchObject({ checks: 'green', ciChecks: 'green', plotReview: 'failure' });
  });

  it('reads ciChecks: "none" on a row whose rollup carries only the review context', async () => {
    const home = storeHome();
    await refresh(host([line({
      number: 1, head: 'feature/one', checks: 'green', headSha, checksSha: headSha,
      plotReview: 'success', plotReviewSha: headSha, plotReviewAt: '2026-10-20T10:00:00Z',
      ciChecks: 'none',
    })]), home);
    expect(onDisk(home)?.rows[0]).toMatchObject({ ciChecks: 'none', plotReview: 'success' });
  });

  it('re-asks a green row whose review is still absent, and settles it to success within one re-ask', async () => {
    // MODELED ON `'re-asks by number when a stored OPEN PR is still pending'`
    // ABOVE — the same two-faced host proves which call produced the landed
    // review, rather than the plain delta happening to carry it.
    const home = storeHome();
    await refresh(host([line({
      number: 9, head: 'feature/nine', state: 'OPEN', checks: 'green', headSha, checksSha: headSha,
      plotReview: 'absent', ciChecks: 'green', updatedAt: '2026-09-20T12:00:00Z',
    })]), home);
    expect(onDisk(home)?.rows[0]).toMatchObject({ checks: 'green', plotReview: 'absent' });

    // First delta: the review is now pending. Nothing in the plain window
    // mentions #9 — only the re-ask call carries the new state.
    const pendingHost = twoFacedHost(
      [],
      [line({
        number: 9, head: 'feature/nine', state: 'OPEN', checks: 'green', headSha, checksSha: headSha,
        plotReview: 'pending', plotReviewSha: headSha, plotReviewAt: '2026-09-20T12:05:00Z',
        ciChecks: 'green', updatedAt: '2026-09-20T12:00:00Z',
      })],
    );
    const afterPending = await refresh(pendingHost, home, freshPrState());
    const pendingCalls = argvOf(pendingHost).filter((l) => l.startsWith('pr-list'));
    expect(pendingCalls).toHaveLength(2);
    expect(pendingCalls[1]?.startsWith(reaskArgv)).toBe(true);
    expect(onDisk(home)?.rows.find((r) => r.number === 9)?.plotReview).toBe('pending');

    // Second delta: the review lands as success.
    const successHost = twoFacedHost(
      [],
      [line({
        number: 9, head: 'feature/nine', state: 'OPEN', checks: 'green', headSha, checksSha: headSha,
        plotReview: 'success', plotReviewSha: headSha, plotReviewAt: '2026-09-20T12:10:00Z',
        ciChecks: 'green', updatedAt: '2026-09-20T12:00:00Z',
      })],
    );
    await refresh(successHost, home, afterPending);
    const successCalls = argvOf(successHost).filter((l) => l.startsWith('pr-list'));
    expect(successCalls).toHaveLength(2);
    expect(successCalls[1]?.startsWith(reaskArgv)).toBe(true);
    expect(onDisk(home)?.rows.find((r) => r.number === 9)).toMatchObject({
      plotReview: 'success', plotReviewSha: headSha,
    });
  });

  it('does not re-ask a row whose review is already success on the current checksSha', async () => {
    const home = storeHome();
    await refresh(host([reviewedLine({
      number: 9, head: 'feature/nine', state: 'OPEN', checks: 'green',
      updatedAt: '2026-09-20T12:00:00Z',
    })]), home);

    const scripts = twoFacedHost([], [reviewedLine({ number: 9, head: 'feature/nine' })]);
    await refresh(scripts, home, freshPrState());
    expect(argvOf(scripts).filter((l) => l.startsWith('pr-list'))).toHaveLength(1);
  });

  it('re-asks a row whose stored review is bound to a sha older than the current checksSha', async () => {
    // A stale `plotReviewSha` means the review on file predates the commit CI
    // just passed — settled for a commit this PR no longer carries.
    const home = storeHome();
    const oldSha = 'a'.repeat(40);
    await refresh(host([line({
      number: 9, head: 'feature/nine', state: 'OPEN', checks: 'green',
      headSha, checksSha: headSha, ciChecks: 'green',
      plotReview: 'success', plotReviewSha: oldSha, plotReviewAt: '2026-09-20T11:00:00Z',
      updatedAt: '2026-09-20T12:00:00Z',
    })]), home);

    const scripts = twoFacedHost([], [reviewedLine({ number: 9, head: 'feature/nine' })]);
    await refresh(scripts, home, freshPrState());
    const calls = argvOf(scripts).filter((l) => l.startsWith('pr-list'));
    expect(calls).toHaveLength(2);
    expect(calls[1]?.startsWith(reaskArgv)).toBe(true);
    expect(onDisk(home)?.rows.find((r) => r.number === 9)?.plotReviewSha).toBe(headSha);
  });
});

describe('a merge into a base re-asks open mergeability (#4033)', () => {
  // A MERGE INTO A BASE MOVES NO OPEN PR'S `updatedAt`, so a delta never reads
  // the open rows into that base again, and a stored `mergeable` stays while
  // the host already answers `conflicting`.
  const reaskArgv = 'pr-list --rich --state open';

  /** A fake host answering the delta with `plainRows` and the open re-ask with `reaskRows`. */
  const twoFacedHost = (plainRows: readonly string[], reaskRows: readonly string[]): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-pr-store-'));
    const body = (rows: readonly string[]): string =>
      rows.map((r) => `printf '%s\\n' ${JSON.stringify(r)}`).join('\n') || ':';
    fs.writeFileSync(
      path.join(dir, 'plot-host.sh'),
      '#!/usr/bin/env bash\n'
      + `printf '%s\\n' "$*" >> ${JSON.stringify(path.join(dir, 'argv'))}\n`
      + 'if [ "$1" = pr-list ]; then\n'
      + `  if [ "$*" = ${JSON.stringify(reaskArgv)} ]; then\n${body(reaskRows)}\n`
      + `  else\n${body(plainRows)}\n  fi\n`
      + 'fi\nexit 0\n',
    );
    fs.chmodSync(path.join(dir, 'plot-host.sh'), 0o755);
    dirs.push(dir);
    return dir;
  };

  const prListCalls = (scriptsDir: string): string[] =>
    argvOf(scriptsDir).filter((l) => l.startsWith('pr-list'));

  const open10 = (mergeable: string): string => line({
    number: 10, head: 'feature/ten', base: 'main', mergeable, updatedAt: '2026-09-20T10:00:00Z',
  });
  const open11 = line({ number: 11, head: 'feature/eleven', base: 'main', updatedAt: '2026-09-20T11:00:00Z' });
  const merged11 = line({
    number: 11, head: 'feature/eleven', base: 'main', state: 'MERGED', updatedAt: '2026-09-20T13:00:00Z',
  });

  /** A store holding PR 10 and PR 11 OPEN into `main`, both green and mergeable. */
  const seeded = async (extra: readonly string[] = []): Promise<string> => {
    const home = storeHome();
    await refresh(host([open10('mergeable'), open11, ...extra]), home);
    expect(onDisk(home)?.rows.find((r) => r.number === 10)?.mergeable).toBe('mergeable');
    return home;
  };

  it('asks the open listing once and stores conflicting after a merge into main', async () => {
    const home = await seeded();
    const scripts = twoFacedHost([merged11], [open10('conflicting')]);
    await refresh(scripts, home, freshPrState());

    const calls = prListCalls(scripts);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toBe(reaskArgv);
    expect(onDisk(home)?.rows.find((r) => r.number === 10)?.mergeable).toBe('conflicting');
    expect(onDisk(home)?.rows.find((r) => r.number === 11)?.state).toBe('MERGED');
  });

  it('keeps one re-ask listing where a pending re-ask runs in the same pass', async () => {
    const pending9 = line({
      number: 9, head: 'feature/nine', base: 'main', checks: 'pending', updatedAt: '2026-09-20T09:00:00Z',
    });
    const home = await seeded([pending9]);
    const scripts = twoFacedHost(
      [merged11],
      [open10('conflicting'), line({
        number: 9, head: 'feature/nine', base: 'main', checks: 'green', updatedAt: '2026-09-20T09:00:00Z',
      })],
    );
    await refresh(scripts, home, freshPrState());

    expect(prListCalls(scripts).filter((c) => c === reaskArgv)).toHaveLength(1);
    expect(onDisk(home)?.rows.find((r) => r.number === 10)?.mergeable).toBe('conflicting');
    expect(onDisk(home)?.rows.find((r) => r.number === 9)?.checks).toBe('green');
  });

  it('asks an owed row on three passes and not on the fourth, keeping the stored word over unknown', async () => {
    const home = await seeded();
    let entry = freshPrState();
    const asked: number[] = [];
    for (let pass = 0; pass < 4; pass += 1) {
      const scripts = twoFacedHost(pass === 0 ? [merged11] : [], [open10('unknown')]);
      entry = await refresh(scripts, home, entry);
      asked.push(prListCalls(scripts).filter((c) => c === reaskArgv).length);
    }
    expect(asked).toEqual([1, 1, 1, 0]);
    expect(onDisk(home)?.rows.find((r) => r.number === 10)?.mergeable).toBe('mergeable');
    expect(entry.prMergeabilityOwed.size).toBe(0);
  });
});
