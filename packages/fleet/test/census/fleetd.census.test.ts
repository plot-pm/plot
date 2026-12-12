import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCAN_LISTING_FILENAME } from '@plot-pm/domain/adapters/scan-listing-index/scan-listing-file';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { between, treeOf } from './census-session.ts';
import { CENSUS_ROWS, recordCount, rowTitle } from './census-rows.ts';
import type { CensusFixture } from './census-report.ts';
import { buildFleetdEntry, type FleetdEntry } from './fleetd-entry-build.ts';
import { startFleetd } from './fleetd-driver.ts';
import { buildSandbox, githubPr, type Sandbox } from './sandbox.ts';
import { BITBUCKET_ROUTE, JENKINS_ROUTE, REALM_ROUTE } from './stub-host.ts';
import { passWindows } from './census-settle.ts';
import { censusGate, findStrace } from './strace-run.ts';
import type { ExecRecord, StraceCensus } from './strace-execs.ts';

// fleetd per completed pass (S4, S5, S6, S8, P2, P3, P4, P5, P7, P8, P9, P10, P11), counted under `strace -f`
// over the census entry, which runs fleetd's `run` in its loop mode on a clock
// it drives. Pass 1 warms every loop and is never counted; passes 2 and 3 are
// idle; on the GitHub fixture with desks, pass 4 follows one desk commit (S5)
// and pass 5 follows one PR's CI turning green (S6). The last three passes on
// every fixture are safety-net passes (S8): each moves the clock by the
// safety-net interval, so the full read it holds is a safety-net read, and S8
// records their mean as S4 records the mean of its two idle passes.

const gate = censusGate({ stracePath: findStrace(process.env['PATH'] ?? ''), platform: process.platform });

const IDLE_PASSES = ['pass-2', 'pass-3'] as const;

/** The safety-net passes S8 averages over. */
const NET_PASSES = 3;

/** The product's `SAFETY_NET_MS`: the least time between two safety-net reads. */
const SAFETY_NET_MS = 600_000;

/** The idle fixtures of S4: GitHub with no desk and with three, Bitbucket with three. */
const FIXTURES: CensusFixture[] = [
  { host: 'github', desks: 0, openPrs: 5 },
  { host: 'github', desks: 3, openPrs: 5 },
  { host: 'bitbucket', desks: 3, openPrs: 5 },
  // The Jenkins fixture records S4, which the default-branch read's tip read still answers, and gates every other row.
  {
    host: 'bitbucket',
    desks: 3,
    openPrs: 5,
    ci: 'jenkins',
    recordOnly: ['S4'],
  },
];

const basename = (path: string): string => path.split('/').pop() ?? path;

/** The safety net's stamp in the sandbox's `fleetd.json`; `undefined` where the file holds none. */
const lastSafetyNetAtOf = (box: Sandbox): number | null | undefined => {
  const path = join(box.repo, '.plot', 'state', 'fleetd.json');
  if (!existsSync(path)) return undefined;
  return (JSON.parse(readFileSync(path, 'utf8')) as { lastSafetyNetAt?: number | null }).lastSafetyNetAt;
};

const isFixedAnswer = (e: ExecRecord): boolean =>
  basename(e.path) === 'git' &&
  e.argv.includes('rev-parse') &&
  (e.argv.includes('--show-toplevel') || e.argv.includes('--git-common-dir'));

const isGitDirProbe = (e: ExecRecord): boolean =>
  basename(e.path) === 'git' && e.argv.includes('rev-parse') && e.argv.includes('--git-dir');

const isGitFetch = (e: ExecRecord): boolean => basename(e.path) === 'git' && e.argv.includes('fetch');

const isBackendAsk = (e: ExecRecord): boolean =>
  basename(e.path) === 'bash' && e.argv.some((a) => a.endsWith('/plot-host.sh')) && e.argv.includes('backend');

/** A beat reader P9 counts: `plot-host.sh spend-rate`, `plot-state-sync.mjs` or `plot-merger-token.mjs`. */
const isBeatReader = (e: ExecRecord): boolean => {
  const words = [e.path, ...e.argv];
  return (
    (words.some((a) => a.endsWith('/plot-host.sh')) && e.argv.includes('spend-rate')) ||
    words.some((a) => a.endsWith('/plot-state-sync.mjs') || a.endsWith('/plot-merger-token.mjs'))
  );
};

/**
 * A Jira read P11 counts: a `curl` of any kind, or `plot-host.sh` asked for
 * `issue-list`, `ticket-projects` or `spend-rate --connector jira`.
 */
const isJiraRead = (e: ExecRecord): boolean =>
  basename(e.path) === 'curl' ||
  (basename(e.path) === 'bash' &&
    e.argv.some((a) => a.endsWith('/plot-host.sh')) &&
    (e.argv.includes('issue-list') ||
      e.argv.includes('ticket-projects') ||
      (e.argv.includes('spend-rate') && e.argv.includes('jira'))));

/**
 * A Jenkins read P12 counts: a `jen` process, or `plot-host.sh` asked for
 * `pr-list`, `runs`, `run-for-sha`, `runs-for-sha` or `pr-state`.
 */
const isJenkinsRead = (e: ExecRecord): boolean =>
  basename(e.path) === 'jen' ||
  (basename(e.path) === 'bash' &&
    e.argv.some((a) => a.endsWith('/plot-host.sh')) &&
    ['pr-list', 'runs', 'run-for-sha', 'runs-for-sha', 'pr-state'].some((verb) => e.argv.includes(verb)));

const isKillZero = (e: ExecRecord): boolean =>
  basename(e.path) === 'bash' && e.argv[1] === '-c' && /^kill -0 \d+/.test(e.argv[2] ?? '');

/**
 * A host read P5 counts: the stub `gh` listing PRs, issues or runs, or
 * `plot-host.sh` asked for one. A `gh pr list --head` is a per-branch merge
 * question (`pr-merged`, `pr-merged-heads`), which this plan leaves on the shell.
 */
const isGithubRead = (e: ExecRecord): boolean =>
  (basename(e.path) === 'gh' && /^(pr|issue|run)$/.test(e.argv[1] ?? '') && e.argv[2] === 'list' && !e.argv.includes('--head')) ||
  (basename(e.path) === 'bash' &&
    e.argv.some((a) => a.endsWith('/plot-host.sh')) &&
    e.argv.some((a) => a === 'pr-list' || a === 'issue-list' || a === 'runs-for-sha'));

/** The stub `gh` listing calls in the stub log so far: `gh pr list`, `gh issue list`, `gh run list`, with no `--head`. */
const ghReadsLogged = (box: Sandbox): number =>
  existsSync(box.stubLog)
    ? readFileSync(box.stubLog, 'utf8').split('\n').filter((l) => /^gh (pr|issue|run) list\b/.test(l) && !/ --head /.test(l)).length
    : 0;

/**
 * The in-process requests the stub API answered so far. On GitHub two
 * once-per-process requests are left out: `GET /user`, which names the token's
 * login, and the search-type introspection, which `gh` keeps in its on-disk
 * cache and so sends at most once a day. On Bitbucket only the requests under
 * the Bitbucket route count: the Jira reads share the server.
 */
const apiReads = (box: Sandbox): number =>
  (box.api?.requests() ?? []).filter((r) =>
    box.size.host === 'bitbucket'
      ? r.path.startsWith(`${BITBUCKET_ROUTE}/`)
      : r.path !== '/user' && !r.body.includes('SearchType_enumValues'),
  ).length;

/** The stub `bb api` calls in the stub log so far. */
const bbApiLogged = (box: Sandbox): number =>
  existsSync(box.stubLog) ? readFileSync(box.stubLog, 'utf8').split('\n').filter((l) => /^bb api\b/.test(l)).length : 0;

/**
 * A Bitbucket read P10 counts: a stub `bb api` listing, or `plot-host.sh` asked
 * for `pr-list`. A per-branch merge question (`pr-merged`: a `bb api` whose
 * query names `source.branch.name`) and the capability probes the shell runs
 * before any `bb` call (`bb --version`, `bb pr list --help`) stay on the shell,
 * as P5 leaves `gh pr list --head` there.
 */
const isBitbucketRead = (e: ExecRecord): boolean =>
  (basename(e.path) === 'bb' && e.argv[1] === 'api' && !e.argv.some((a) => a.includes('source.branch.name'))) ||
  (basename(e.path) === 'bash' && e.argv.some((a) => a.endsWith('/plot-host.sh')) && e.argv.includes('pr-list'));

/** The in-process Jenkins requests the stub API answered so far: the Jenkins route, token route not included. */
const jenkinsRequests = (box: Sandbox): number => (box.api?.requests() ?? []).filter((r) => r.path.startsWith(`${JENKINS_ROUTE}/`)).length;

/** The in-process requests to the stub realm's token route so far; reported apart from the Jenkins reads. */
const tokenRequests = (box: Sandbox): number => (box.api?.requests() ?? []).filter((r) => r.path.startsWith(`${REALM_ROUTE}/`)).length;

/** The stub `jen api`, `jen job view` and `jen job list` calls in the stub log so far: the Jenkins reads the shell makes. */
const jenReadsLogged = (box: Sandbox): number =>
  existsSync(box.stubLog) ? readFileSync(box.stubLog, 'utf8').split('\n').filter((l) => /^jen (?:-I \S+ )?(api|job view|job list)\b/.test(l)).length : 0;

/** The `checks` word of every row in the sandbox's PR store, as `number:word` sorted by number; empty where the store holds none. The issue index and fleetd's scan listing share the directory and are not PR stores. */
const storedChecks = (box: Sandbox): string[] => {
  const dir = join(box.repo, '.git', '.plot', 'state', 'index');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f !== 'issues.json' && f !== SCAN_LISTING_FILENAME)
    .flatMap((f) => {
      const parsed = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { rows?: { number: number; checks: string }[] };
      return (parsed.rows ?? []).map((r) => ({ number: r.number, word: r.checks }));
    })
    .sort((a, b) => a.number - b.number)
    .map((r) => `${r.number}:${r.word}`);
};

/** The stub `curl` calls in the stub log so far: the shell's Jira REST requests. */
const curlReadsLogged = (box: Sandbox): number =>
  existsSync(box.stubLog) ? readFileSync(box.stubLog, 'utf8').split('\n').filter((l) => l.startsWith('curl ')).length : 0;

/** The in-process Jira requests the stub API answered so far, whatever their path below `/rest/api/`. */
const jiraRequests = (box: Sandbox): number => (box.api?.requests() ?? []).filter((r) => r.path.startsWith('/rest/api/')).length;

/** Per-pass deltas of a running count, sampled after passes 1..n. */
const deltas = (samples: readonly number[]): number[] => samples.slice(1).map((n, i) => n - (samples[i] ?? 0));

let entry: FleetdEntry | undefined;

beforeAll(async () => {
  if (gate.kind === 'run') entry = await buildFleetdEntry();
}, 120_000);

afterAll(() => {
  entry?.remove();
});

describe.skipIf(gate.kind !== 'run').each(FIXTURES)('fleetd on $host, $desks desks, $openPrs open PRs', (fixture) => {
  let box: Sandbox;
  let census: StraceCensus;
  let root = 0;
  const withChanges = fixture.host === 'github' && fixture.desks > 0;
  /** The images each idle pass started, by its closing mark. */
  const idle = new Map<string, ExecRecord[]>();
  /** In-process requests per idle pass (passes 2 and 3), and the shell's `gh` listing calls per idle pass on the same fixture. */
  let requests: number[] = [];
  let baseline: number[] = [];
  /** The in-process Jira requests per idle pass, and the shell's `curl` calls per idle pass on the same fixture. */
  let jiraRequestsPerPass: number[] = [];
  /** The in-process Jenkins requests per idle pass. */
  let jenkinsRequestsPerPass: number[] = [];
  /** The in-process Jenkins requests over all three passes: the first pass reads, and the idle passes after it read nothing until something changes. */
  let jenkinsRequestsTotal = 0;
  /** The in-process token-route requests over the three passes, the shell's `jen` read calls per idle pass, and each run's stored `checks` words. */
  let tokenRequestsTotal = 0;
  let jenBaseline: number[] = [];
  let storedInProcess: string[] = [];
  let storedShell: string[] = [];
  let jiraBaseline: number[] = [];
  /** The last safety-net pass's number, and the stamps before the first and after fleetd stopped. */
  let netPass = 0;
  /** How long each safety-net pass took, in ms of the real clock. */
  const netMs: number[] = [];
  /** Ticks and real ms of the S5 pass, then the S6 pass. */
  const changeTicks: number[] = [];
  const changeMs: number[] = [];
  let beforeNet: number | null | undefined;
  let afterNet: number | null | undefined;

  beforeAll(async () => {
    box = await buildSandbox(fixture);
    const fleetd = startFleetd(entry as FleetdEntry, box, { trace: true });
    const sampled: number[] = [];
    const jiraSampled: number[] = [];
    const jenkinsSampled: number[] = [];
    try {
      for (let n = 0; n < 3; n += 1) {
        await fleetd.pass();
        sampled.push(apiReads(box));
        jiraSampled.push(jiraRequests(box));
        jenkinsSampled.push(jenkinsRequests(box));
      }
      requests = deltas(sampled);
      jiraRequestsPerPass = deltas(jiraSampled);
      jenkinsRequestsPerPass = deltas(jenkinsSampled);
      tokenRequestsTotal = tokenRequests(box);
      jenkinsRequestsTotal = jenkinsSampled.at(-1) ?? 0;
      if (withChanges) {
        const desk = box.desks[0];
        if (desk === undefined) throw new Error('process census: the fixture holds no desk');
        writeFileSync(join(desk.worktree, 'census.txt'), 'one desk commit\n');
        box.git(desk.worktree, 'add', 'census.txt');
        box.git(desk.worktree, 'commit', '--quiet', '-m', 'census: one desk commit');
        // THE WATCH DELIVERS THE COMMIT'S TRIGGER LATE: a pass started at once runs its tick one pass later (measured without strace: 0 ticks, then 1).
        await new Promise((r) => setTimeout(r, 1_500));
        const deskPassAt = Date.now();
        changeTicks.push(fleetd.ticksOf(await fleetd.pass()) ?? 0);
        changeMs.push(Date.now() - deskPassAt);
        const sha = box.git(box.repo, 'rev-parse', 'HEAD');
        const green = Array.from({ length: fixture.openPrs }, (_, i) =>
          githubPr(i + 1, `feature/census-slice-${i + 1}`, sha, i === 0 ? 'SUCCESS' : 'PENDING', i === 0 ? '2026-01-02T00:00:00Z' : undefined),
        );
        box.answer('gh', 'pr-list-open', green);
        box.answer('gh', 'pr-list-all', green);
        box.answer('gh', 'pr-list-open-head-feature_census-slice-1', [green[0]]);
        box.answer('gh', 'pr-list-all-head-feature_census-slice-1', [green[0]]);
        const prPassAt = Date.now();
        changeTicks.push(fleetd.ticksOf(await fleetd.pass()) ?? 0);
        changeMs.push(Date.now() - prPassAt);
      }
      beforeNet = lastSafetyNetAtOf(box);
      for (let n = 0; n < NET_PASSES; n += 1) {
        const startedAt = Date.now();
        netPass = await fleetd.safetyNet();
        netMs.push(Date.now() - startedAt);
      }
    } finally {
      const end = await fleetd.stop();
      afterNet = lastSafetyNetAtOf(box);
      if (end.census === null) throw new Error('process census: the fleetd run was not traced');
      census = end.census;
      storedInProcess = storedChecks(box);
    }
    const launcher = census.execs.find((e) => e.ppid === null && e.argv.some((a) => a.endsWith('launch.mjs')));
    if (launcher === undefined) throw new Error('process census: no fleetd node process in the trace');
    root = launcher.pid;
    for (const label of IDLE_PASSES) {
      const from = label === 'pass-2' ? 'pass-1' : 'pass-2';
      idle.set(label, treeOf(census, between(census.execs, from, label), root));
    }
    // THE BASELINE: the same fixture read through the shell, untraced, so P5
    // and P10 can hold the in-process requests to the `gh` or `bb api` calls
    // they replace, and P11 the Jira requests to the `curl` calls they replace.
    // The one switch moves every connector to the shell, so one run gives both.
    {
      const shellBox = await buildSandbox(fixture);
      try {
        shellBox.env['PLOT_HOST_TRANSPORT'] = 'shell';
        const shellFleetd = startFleetd(entry as FleetdEntry, shellBox, { trace: false });
        const logged: number[] = [];
        const curlLogged: number[] = [];
        const jenLogged: number[] = [];
        try {
          for (let n = 0; n < 3; n += 1) {
            await shellFleetd.pass();
            logged.push(fixture.host === 'github' ? ghReadsLogged(shellBox) : bbApiLogged(shellBox));
            curlLogged.push(curlReadsLogged(shellBox));
            jenLogged.push(jenReadsLogged(shellBox));
          }
        } finally {
          await shellFleetd.stop();
        }
        baseline = deltas(logged);
        jiraBaseline = deltas(curlLogged);
        jenBaseline = deltas(jenLogged);
        storedShell = storedChecks(shellBox);
      } finally {
        await shellBox.remove();
      }
    }
  }, 900_000);

  afterAll(async () => {
    await box?.remove();
  });

  /** A row listed in the fixture's `recordOnly` records its count and asserts nothing. */
  const holds = (id: string, check: () => void): void => {
    if (!(fixture.recordOnly ?? []).includes(id)) check();
  };

  const perPass = (pick: (e: ExecRecord) => boolean): { mean: number; each: number[]; execs: ExecRecord[] } => {
    const each = IDLE_PASSES.map((l) => (idle.get(l) ?? []).filter(pick).length);
    const execs = IDLE_PASSES.flatMap((l) => (idle.get(l) ?? []).filter(pick));
    return { mean: each.reduce((a, b) => a + b, 0) / each.length, each, execs };
  };

  it(rowTitle(CENSUS_ROWS.S8, fixture), () => {
    const windows = passWindows(netPass, NET_PASSES).map(([from, to]) => treeOf(census, between(census.execs, from, to), root));
    const each = windows.map((execs) => execs.length);
    const mean = each.reduce((a, b) => a + b, 0) / each.length;
    recordCount(CENSUS_ROWS.S8, fixture, mean, windows.flat());
    console.log(`process census S8 ${fixture.host} ${fixture.desks} desks: execve per safety-net pass ${each.join(', ')}; ms per pass ${netMs.join(', ')}`);
    each.forEach((n) => expect(n).toBeGreaterThan(0));
    // EVERY SAFETY-NET PASS LANDED ITS OWN FULL READ: two stamps lie at least
    // SAFETY_NET_MS apart, so NET_PASSES reads move the stamp past this.
    expect(beforeNet).toEqual(expect.any(Number));
    expect(afterNet).toBeGreaterThan((beforeNet ?? Number.POSITIVE_INFINITY) + (NET_PASSES - 1) * SAFETY_NET_MS);
  });

  it('traces fleetd through its warm pass and two idle passes', () => {
    expect(root).toBeGreaterThan(0);
    expect(treeOf(census, between(census.execs, null, 'pass-1'), root).length).toBeGreaterThan(0);
  });

  it(rowTitle(CENSUS_ROWS.S4, fixture), () => {
    const { mean, each, execs } = perPass(() => true);
    recordCount(CENSUS_ROWS.S4, fixture, mean, execs);
    holds('S4', () => expect(each).toEqual([0, 0]));
  });

  if (fixture.desks > 0) {
    it(rowTitle(CENSUS_ROWS.P2, fixture), () => {
      const { mean, each, execs } = perPass(isKillZero);
      recordCount(CENSUS_ROWS.P2, fixture, mean, execs);
      holds('P2', () => expect(each).toEqual([0, 0]));
    });
  }

  it(rowTitle(CENSUS_ROWS.P3, fixture), () => {
    const { mean, each, execs } = perPass((e) => e.ppid === root && (isFixedAnswer(e) || isBackendAsk(e)));
    recordCount(CENSUS_ROWS.P3, fixture, mean, execs);
    holds('P3', () => expect(each).toEqual([0, 0]));
  });

  it(rowTitle(CENSUS_ROWS.P4, fixture), () => {
    const { mean, each, execs } = perPass(isFixedAnswer);
    recordCount(CENSUS_ROWS.P4, fixture, mean, execs);
    holds('P4', () => expect(each).toEqual([0, 0]));
  });

  it(rowTitle(CENSUS_ROWS.P7, fixture), () => {
    const { mean, each, execs } = perPass(isGitDirProbe);
    recordCount(CENSUS_ROWS.P7, fixture, mean, execs);
    holds('P7', () => expect(each).toEqual([0, 0]));
  });

  it(rowTitle(CENSUS_ROWS.P8, fixture), () => {
    const { mean, each, execs } = perPass(isGitFetch);
    recordCount(CENSUS_ROWS.P8, fixture, mean, execs);
    const parentOf = (e: ExecRecord): string => census.execs.find((p) => p.pid === e.ppid)?.argv.join(' ') ?? 'unknown';
    const started = execs.map((e) => `${e.argv.join(' ')} <- ${parentOf(e)}`).join('\n');
    holds('P8', () => expect(each, started).toEqual([0, 0]));
  });

  if (fixture.host === 'github') {
    it(rowTitle(CENSUS_ROWS.P9, fixture), () => {
      const { mean, each, execs } = perPass(isBeatReader);
      recordCount(CENSUS_ROWS.P9, fixture, mean, execs);
      expect(each).toEqual([0, 0]);
    });

    it(rowTitle(CENSUS_ROWS.P5, fixture), () => {
      const { mean, each, execs } = perPass(isGithubRead);
      recordCount(CENSUS_ROWS.P5, fixture, mean, execs);
      console.log(`process census P5 ${fixture.desks} desks: in-process requests per idle pass ${requests.join(', ')}; shell gh listing calls ${baseline.join(', ')}`);
      expect(each).toEqual([0, 0]);
      expect(requests).toHaveLength(2);
      expect(baseline).toHaveLength(2);
      // OVER BOTH IDLE PASSES, NOT PASS BY PASS: a periodic read falls in either
      // pass, and the in-process and shell runs need not phase alike.
      const sum = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0);
      expect(sum(requests)).toBeLessThanOrEqual(sum(baseline));
    });
  }

  if (fixture.host === 'bitbucket') {
    it(rowTitle(CENSUS_ROWS.P10, fixture), () => {
      const { mean, each, execs } = perPass(isBitbucketRead);
      recordCount(CENSUS_ROWS.P10, fixture, mean, execs);
      console.log(`process census P10 ${fixture.desks} desks: in-process requests per idle pass ${requests.join(', ')}; shell bb api calls ${baseline.join(', ')}`);
      holds('P10', () => expect(each).toEqual([0, 0]));
      holds('P10', () => expect(requests).toHaveLength(2));
      holds('P10', () => expect(baseline).toHaveLength(2));
      const sum = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0);
      holds('P10', () => expect(sum(requests)).toBeLessThanOrEqual(sum(baseline)));
    });

    if (fixture.ci === 'jenkins') {
      // The row holds the zero and a lower bound: the stub's Jenkins route receives requests over
      // the three passes. Measured on CI run 44316759954 (9b95ab92e): the idle passes 2 and 3 read
      // no listing on this fixture, in-process or on the shell (P10 reads 0, 0 and the shell run's
      // `jen` calls 0, 0), so the bound over the idle passes alone held 0 and failed; pass 1 carries
      // the reads. The store's `checks` words equal the shell run's,
      // and one of them is a bound green word, so a Jenkins read that answers nothing fails here.
      it(rowTitle(CENSUS_ROWS.P12, fixture), () => {
        const { mean, each, execs } = perPass(isJenkinsRead);
        recordCount(CENSUS_ROWS.P12, fixture, mean, execs);
        console.log(`process census P12: in-process Jenkins requests per idle pass ${jenkinsRequestsPerPass.join(', ')}, over three passes ${jenkinsRequestsTotal}; token-route requests ${tokenRequestsTotal}`);
        expect(each).toEqual([0, 0]);
        expect(jenkinsRequestsTotal).toBeGreaterThan(0);
        expect(storedInProcess).toEqual(storedShell);
        expect(storedInProcess.some((w) => w.endsWith(':green'))).toBe(true);
      });

      // The in-process reads do not exceed the shell's `jen api`, `jen job view` and `jen job list`
      // calls over both idle passes. The token-route requests are reported apart: the shell's `jen` refreshes in its own process.
      it('in-process Jenkins requests stay within the shell run\'s jen read calls', () => {
        const sum = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0);
        console.log(`process census P12 requests: in-process ${jenkinsRequestsPerPass.join(', ')}; shell jen calls ${jenBaseline.join(', ')}; token route ${tokenRequestsTotal}`);
        expect(jenBaseline).toHaveLength(2);
        expect(sum(jenkinsRequestsPerPass)).toBeLessThanOrEqual(sum(jenBaseline));
      });
    }

    it(rowTitle(CENSUS_ROWS.P11, fixture), () => {
      const { mean, each, execs } = perPass(isJiraRead);
      recordCount(CENSUS_ROWS.P11, fixture, mean, execs);
      console.log(`process census P11: in-process Jira requests per idle pass ${jiraRequestsPerPass.join(', ')}; shell curl calls ${jiraBaseline.join(', ')}`);
      holds('P11', () => expect(each).toEqual([0, 0]));
      holds('P11', () => expect(jiraRequestsPerPass).toHaveLength(2));
      holds('P11', () => expect(jiraBaseline).toHaveLength(2));
      // OVER BOTH IDLE PASSES, as P5 is: a periodic read falls in either pass.
      const sum = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0);
      holds('P11', () => expect(sum(jiraRequestsPerPass)).toBeLessThanOrEqual(sum(jiraBaseline)));
    });
  }

  if (withChanges) {
    it(rowTitle(CENSUS_ROWS.S5, fixture), () => {
      const execs = treeOf(census, between(census.execs, 'pass-3', 'pass-4'), root);
      recordCount(CENSUS_ROWS.S5, fixture, execs.length, execs);
      console.log(`process census S5 ${fixture.host} ${fixture.desks} desks: ticks ${changeTicks[0]}; ms per pass ${changeMs[0]}`);
      expect(changeTicks[0]).toBeGreaterThanOrEqual(1);
      expect(execs.length).toBeGreaterThan(0);
    });

    it(rowTitle(CENSUS_ROWS.S6, fixture), () => {
      const execs = treeOf(census, between(census.execs, 'pass-4', 'pass-5'), root);
      recordCount(CENSUS_ROWS.S6, fixture, execs.length, execs);
      console.log(`process census S6 ${fixture.host} ${fixture.desks} desks: ticks ${changeTicks[1]}; ms per pass ${changeMs[1]}`);
      expect(changeTicks[1]).toBeGreaterThanOrEqual(1);
      expect(execs.length).toBeGreaterThan(0);
    });
  }
});
