import { describe, it, expect } from 'vitest';

import { clockSystem } from '../src/adapters/clock/clock-system.ts';
import { hostShell } from '../src/adapters/host/host-shell.ts';
import { machineSystem } from '../src/adapters/machine/machine-system.ts';
import { planStoreShell } from '../src/adapters/plan-store/plan-store-shell.ts';
import { processesShell, parseEtime } from '../src/adapters/processes/processes-shell.ts';
import { processesFiles } from '../src/adapters/processes/processes-files.ts';
import { refsGit } from '../src/adapters/refs/refs-git.ts';
import { shellContext } from '../src/adapters/scripts.ts';
import { treesGit } from '../src/adapters/trees/trees-git.ts';
import { headroomFor } from '../src/entities/machine.ts';
import { isAnswered } from '../src/port-result.ts';

/**
 * The slice's own Done-when: the domain can be handed this repository's real
 * state through ports only.
 *
 * These run against the checkout the suite is in — no fixtures, and no host
 * beyond what git already holds locally. A fixture agrees with whatever wrote
 * it; this file is the first evidence that the adapters read the same estate
 * production reads.
 *
 * Nothing here asserts a COMPARISON with production's own reading. That is the
 * Agreeing slice, which runs `plot-plan-meta.sh` and the adapter over all the
 * repository's plans and matches them field for field. What is asserted here is
 * narrower and is the precondition for it: every port answers, and what it
 * answers is the shape the domain declared.
 */

const REPO_ROOT = new URL('../../..', import.meta.url).pathname;
const context = shellContext(REPO_ROOT);

describe('PlanStore reads this repository’s plans', () => {
  it('lists plans and parses one of them', async () => {
    const store = planStoreShell(context);

    const files = await store.listPlans();
    expect(files.ok).toBe(true);
    if (!isAnswered(files)) return;
    expect(files.value.length).toBeGreaterThan(0);

    const plan = await store.readPlan(files.value[0]!);
    expect(plan.ok).toBe(true);
    if (!isAnswered(plan)) return;
    expect(plan.value.file).toBe(files.value[0]);
    expect(typeof plan.value.phase).toBe('string');
  });

  it('reads every plan in one call, and reports each one’s phase', async () => {
    const store = planStoreShell(context);
    const files = await store.listPlans();
    if (!isAnswered(files)) throw new Error('could not list plans');

    const plans = await store.readPlans(files.value);
    expect(plans.ok).toBe(true);
    if (!isAnswered(plans)) return;
    expect(plans.value.length).toBeGreaterThan(0);
    // Every plan is one of the lifecycle phases, or one of the parser's two
    // ABSENCES — and those two are not the same answer. `NONE` is a file that
    // stated no phase, which in `docs/plans/` means a decision log or a worker
    // report rather than a malformed plan; `UNKNOWN` is a plan whose phase
    // nobody recognises. Collapsing them here would hide the second behind the
    // first, which is the failure this whole layer is shaped against.
    const KNOWN = [
      'draft',
      'design',
      'approved',
      'delivered',
      'released',
      'rejected',
      'superseded',
      'NONE',
      'UNKNOWN',
    ];
    // Asserted as ONE empty-array comparison rather than a loop of `toContain`.
    // `it.each` cannot serve here — the cases only exist after `readPlans`
    // resolves, and it needs them at collection time. What the loop cost was
    // diagnosis: over 170 plans it reported "expected [...8 values] to contain
    // 'weird'" and named neither the plan nor how many were wrong. The offenders
    // carry their file, so a failure prints what to open.
    const unknown = plans.value
      .filter((plan) => !KNOWN.includes(plan.phase))
      .map((plan) => `${plan.file}: ${plan.phase}`);
    expect(unknown).toEqual([]);
    // And the estate really does hold a lifecycle phase somewhere, so this is
    // not vacuous. Any lifecycle phase counts: an estate whose every plan is
    // released, rejected or superseded is a finished estate, not an unread one, while a
    // parser that read nothing reports only `NONE` and `UNKNOWN`.
    expect(
      plans.value.some((plan) => plan.phase !== 'NONE' && plan.phase !== 'UNKNOWN'),
    ).toBe(true);
  });

  it('finds this plan and the slice that produced this branch', async () => {
    const store = planStoreShell(context);
    const files = await store.listPlans();
    if (!isAnswered(files)) throw new Error('could not list plans');
    const plans = await store.readPlans(files.value);
    if (!isAnswered(plans)) throw new Error('could not read plans');

    const owning = plans.value.find((plan) =>
      plan.branches.includes('feature/the-ports-have-adapters'),
    );
    expect(owning).toBeDefined();
    // The slice spelling resolves whichever heading the plan used: the parser
    // still emits `waves`, and a reader that took only one spelling would
    // report a plan with branches and no slices.
    expect(owning?.slices.length).toBeGreaterThan(0);
  });

  it('reads a config key, and falls back where there is none', async () => {
    const store = planStoreShell(context);

    const dir = await store.config('Plan directory', 'unset');
    expect(dir).toEqual({ ok: true, value: 'docs/plans/' });

    const absent = await store.config('No Such Key At All', 'the-fallback');
    expect(absent).toEqual({ ok: true, value: 'the-fallback' });
  });
});

describe('Refs reads this repository’s git state', () => {
  // THESE TWO ASSERT THE ADAPTER, NOT THE CHECKOUT. Both failed in CI while
  // passing locally, and the reason is the environment rather than the code:
  // `actions/checkout` clones one ref at depth 1, so there is no local branch
  // list and no `origin/HEAD` to read a default branch from. A test that needs
  // a developer's full clone is testing the clone.
  //
  // So they assert SHAPE and TOTALITY: the port answers rather than throwing,
  // and what it answers is the declared type. An empty list is a valid answer
  // — a repository can genuinely have no other branch — and a port that
  // reported that as a failure would make callers retry something that will
  // never succeed. Which values come back is what the corpus tier compares,
  // against a checkout that has them.
  it('answers for the default branch without throwing', async () => {
    const refs = refsGit(context);
    const main = await refs.defaultBranch();
    if (isAnswered(main)) {
      expect(typeof main.value).toBe('string');
    } else {
      // A shallow clone has no origin/HEAD; `unaskable` is the honest answer,
      // and it must not be `failed` — nothing here is broken.
      expect(main.why).toBe('unaskable');
    }
  });

  it('lists local branches as strings, empty being a valid answer', async () => {
    const refs = refsGit(context);
    const branches = await refs.listBranches(false);
    expect(branches.ok).toBe(true);
    if (isAnswered(branches)) {
      expect(Array.isArray(branches.value)).toBe(true);
      branches.value.forEach((branch) => expect(typeof branch).toBe('string'));
    }
  });

  it('resolves a ref to a sha', async () => {
    const refs = refsGit(context);
    const sha = await refs.resolve('HEAD');
    expect(sha.ok).toBe(true);
    if (isAnswered(sha)) expect(sha.value).toMatch(/^[0-9a-f]{40}$/);
  });

  it('fails on a ref that does not exist rather than answering', async () => {
    const refs = refsGit(context);
    const sha = await refs.resolve('refs/heads/no-such-branch-xyz');
    expect(sha.ok).toBe(false);
  });

  it('answers merge status with three values, never a boolean', async () => {
    const refs = refsGit(context);
    const status = await refs.isMergedByAncestry('feature/the-ports-have-adapters');
    expect(status.ok).toBe(true);
    if (isAnswered(status)) {
      expect(['merged', 'not-merged', 'unknown']).toContain(status.value);
    }
  });

  /**
   * THE MERGE COMMITS THE DEFECT WAS MEASURED ON, read from real git.
   *
   * `5d7644ec` is PR #811 — the claim commit alone, zero files. `dab631d4` is
   * #821 — a `PLOT-BLOCKED.md` and nothing else. `682349a6` is #809, one real
   * file, and it is here so the two empty verdicts are not the only ones the
   * reading can produce.
   *
   * `900285499` HAS TWO PARENTS, and it is the discriminating row: a true merge
   * reads 0 files under `git show --name-only` alone and 3 under
   * `-m --first-parent`, so this row fails against the unfixed reading and
   * passes against the fixed one. It is the fixture rather than `109cce0ac`
   * because that merge carries `board-server.mjs`, a generated artifact whose
   * path would churn.
   *
   * READ BY SHA, NOT BY BRANCH, which is the property under test: all three
   * branches lost their refs at merge, so nothing here could be expressed as a
   * diff against a branch name.
   *
   * SKIPPED WHERE THE COMMITS ARE ABSENT. A shallow clone or a fork has none of
   * them, and a test that failed there would be asserting which checkout it ran
   * in — the defect the tests above this one were fixed for.
   */
  it.each([
    ['5d7644ec73bd71a6f81c323ee8ddf234ba4b4f7a', [] as string[]],
    ['dab631d4e988629b957b737e447aeaeccdc0e58c', ['PLOT-BLOCKED.md']],
    ['682349a6b4877b62526414114a91926250915fa5', ['packages/domain/src/entities/build.ts']],
    [
      '900285499433f9109b24884bad0c77f6c7c68aea',
      [
        '.changeset/a-harness-this-machine-cannot-run-refuses.md',
        'skills/plot/scripts/plot-dispatch.sh',
        'test/reconcile/launch-resolution.test.mjs',
      ],
    ],
  ])('reads what merge commit %s changed', async (sha, expected) => {
    const refs = refsGit(context);
    // `rev-parse <full sha>` ECHOES THE ARGUMENT AND EXITS 0 whether or not the
    // object is there — measured 2026-09-08 on a sha of all zeroes. So the guard
    // has to ask for the commit, which `^{commit}` does and a bare sha does not.
    const present = await refs.resolve(`${sha}^{commit}`);
    if (!isAnswered(present)) return;
    const files = await refs.commitFiles(sha);
    expect(files.ok).toBe(true);
    if (isAnswered(files)) expect([...files.value]).toEqual(expected);
  });

  it('reads a file at a ref rather than from the working tree', async () => {
    // A phase read from the working tree is an approval nobody else can see.
    const refs = refsGit(context);
    const content = await refs.showFile('HEAD', 'CLAUDE.md');
    expect(content.ok).toBe(true);
    if (isAnswered(content)) expect(content.value).toContain('Plot Config');
  });
});

describe('Trees reads the worktrees on this machine', () => {
  it('lists them, this one among them', async () => {
    const trees = treesGit(context);
    const all = await trees.list();
    expect(all.ok).toBe(true);
    if (!isAnswered(all)) return;
    expect(all.value.length).toBeGreaterThan(0);
    expect(all.value.filter((tree) => tree.isMain)).toHaveLength(1);
  });

  it('answers null for a branch no worktree holds, rather than failing', async () => {
    // Finding nothing is an answer. A caller that got a failure here would
    // retry a question that is already settled.
    const trees = treesGit(context);
    const found = await trees.forBranch('branch/that-never-existed-xyz');
    expect(found).toEqual({ ok: true, value: null });
  });

  it('reports no markers where a tree carries none', async () => {
    const trees = treesGit(context);
    const markers = await trees.markers(REPO_ROOT, 'PLOT-NO-SUCH-MARKER');
    expect(markers).toEqual({ ok: true, value: [] });
  });
});

describe('Processes reads this machine’s process table', () => {
  it('knows its own pid is alive', async () => {
    const processes = processesShell(context);
    expect(await processes.isAlive(process.pid)).toEqual({ ok: true, value: true });
  });

  it('reports an absent worker as `none` rather than failing', async () => {
    // A desk with no worker is a reading, not a broken question.
    const processes = processesFiles(context);
    const reading = await processes.workerState('/tmp/plot-no-such-worktree-xyz', false);
    expect(reading.ok).toBe(true);
    if (isAnswered(reading)) expect(reading.value.state).toBe('none');
  });

  it('measures its own uptime, and reads a dead pid as null rather than zero', async () => {
    const processes = processesShell(context);

    const mine = await processes.uptimeSeconds(process.pid);
    expect(mine.ok).toBe(true);
    // A NUMBER, not a specific one: this process has been running for however
    // long the suite has taken. Zero is a legitimate answer for a process
    // started this second, so the assertion is on the type and the sign.
    if (isAnswered(mine)) {
      expect(typeof mine.value).toBe('number');
      expect(mine.value as number).toBeGreaterThanOrEqual(0);
    }

    // `ps` exits non-zero for a pid nobody is running, and THAT IS THE READING
    // — *nothing is running under this pid* — which the panel renders as an
    // absent uptime. A failure here would make a dead worker indistinguishable
    // from a host that could not be asked.
    const dead = await processes.uptimeSeconds(99_998);
    expect(dead).toEqual({ ok: true, value: null });
  });

  it('refuses a pid at or below zero before asking `ps`', async () => {
    // `kill -0 0` signals the caller's WHOLE PROCESS GROUP, and the equivalent
    // trap has been sprung in this repo before. Zero and negatives answer null
    // rather than reaching a process table at all.
    const processes = processesShell(context);
    expect(await processes.uptimeSeconds(0)).toEqual({ ok: true, value: null });
    expect(await processes.uptimeSeconds(-1)).toEqual({ ok: true, value: null });
    expect(await processes.uptimeSeconds(1.5)).toEqual({ ok: true, value: null });
  });
});

describe('parseEtime reads the four shapes `ps` prints', () => {
  it('reads each documented format', () => {
    expect(parseEtime('05')).toBe(null);       // seconds alone: not a shape ps prints
    expect(parseEtime('01:30')).toBe(90);       // MM:SS
    expect(parseEtime('2:03:04')).toBe(7_384);  // H:MM:SS
    expect(parseEtime('1-02:03:04')).toBe(93_784); // D-HH:MM:SS
  });

  it('answers null for a shape it does not recognise, never zero', () => {
    // AN UNPARSED READING IS AN ABSENT UPTIME. Zero would render as *up 0s* on
    // a process that has been running for hours — a localised `ps` or a future
    // format must produce nothing rather than a plausible wrong number.
    expect(parseEtime('')).toBe(null);
    expect(parseEtime('   ')).toBe(null);
    expect(parseEtime('elapsed')).toBe(null);
    expect(parseEtime('1:2:3:4:5')).toBe(null);
  });
});

describe('Clock and Machine answer about now and here', () => {
  it('reads a time that is a time', () => {
    const now = clockSystem().now();
    expect(now.ok).toBe(true);
    if (isAnswered(now)) expect(now.value).toBeGreaterThan(1_700_000_000_000);
  });

  it('measures a spawn cost the domain can read as headroom', async () => {
    const machine = machineSystem(context);
    const reading = await machine.measure(3);
    expect(reading.ok).toBe(true);
    if (!isAnswered(reading)) return;
    expect(reading.value.cores).toBeGreaterThan(0);
    // The adapter measured; the DOMAIN decides. An adapter that returned a
    // verdict would be an adapter deciding.
    expect(['clear', 'tight', 'starved', 'unmeasured']).toContain(
      headroomFor(reading.value.spawnCostMs),
    );
  });

  it('refuses to measure zero samples rather than dividing by them', async () => {
    const machine = machineSystem(context);
    expect(await machine.measure(0)).toEqual({ ok: false, why: 'failed' });
  });

  it('names this machine', async () => {
    const named = await machineSystem(context).hostname();
    expect(named.ok).toBe(true);
    if (isAnswered(named)) expect(named.value.length).toBeGreaterThan(0);
  });
});

describe('Host reads the git host', () => {
  it('names the backend', async () => {
    const answer = await hostShell(context).backend();
    expect(answer.ok).toBe(true);
    if (isAnswered(answer)) expect(['github', 'bitbucket']).toContain(answer.value);
  });

  it('answers the merged question with three values', async () => {
    // The operation this slice added to plot-host.sh. `unknown` is a payload:
    // every caller of this is deciding whether to remove something, so a host
    // that cannot be asked must not answer `not-merged`.
    const answer = await hostShell(context).prMerged('branch/that-never-existed-xyz');
    if (isAnswered(answer)) {
      expect(['merged', 'not-merged', 'unknown']).toContain(answer.value);
    } else {
      // A machine without host credentials cannot reach the host, and the port
      // says so rather than guessing. Which of the two refusals it gives is the
      // script's contract, not this test's business: `plot-host.sh` reserves
      // exit 4 / `unaskable` for a host that STRUCTURALLY has no answer, and
      // uses exit 1 / `failed` when it could have answered but could not be
      // reached. Both are correct here depending on the machine, and asserting
      // either one specifically would make this test about the environment
      // again — which is the defect the two tests above were just fixed for.
      expect(['failed', 'unaskable']).toContain(answer.why);
    }
  });

  it('answers for its own limit, and every reading says how it knows', async () => {
    // AGAINST THE REAL HOST, so the header path is exercised rather than
    // described. The numbers are the environment's and are not asserted; what
    // is asserted is the contract every reading must satisfy — a basis from the
    // closed set, and a null limit wherever the basis is `unknown`.
    //
    // A machine with no host credentials cannot read a header, and the port
    // says `failed` rather than reporting a connector with no budget. Both
    // outcomes are correct here depending on the machine; asserting a number
    // would make this test about the environment.
    const answer = await hostShell(context).limit();
    if (!isAnswered(answer)) {
      expect(['failed', 'unaskable']).toContain(answer.why);
      return;
    }
    for (const reading of answer.value) {
      expect(['actual', 'predicted', 'unknown']).toContain(reading.basis);
      expect(typeof reading.connector).toBe('string');
      // UNKNOWN IS NEVER A NUMBER, and never `free`. The repo has twice shipped
      // a collapse of *cannot answer* into a value.
      if (reading.basis === 'unknown') expect(reading.limit).toBeNull();
      // A prediction is about the ceiling; a connector reporting no limit
      // reports no spend against one either.
      if (reading.basis === 'predicted') expect(reading.limit).toBeGreaterThan(0);
    }
  });
});

describe('the package exposes the ports and hides the adapters', () => {
  it('exports every port as a type, the Machine port disambiguated', async () => {
    // A type-only assertion: these compile or they do not, and `tsc --noEmit`
    // in CI is what runs it. The entity and the port share the name `Machine`
    // because DESIGN-ports.md names a port for what it is asked ABOUT — so the
    // barrel renames one and each file keeps the name its own spec gives it.
    const index: typeof import('../src/package-entry.ts') = await import('../src/package-entry.ts');
    type Ports = [
      import('../src/package-entry.ts').PlanStore,
      import('../src/package-entry.ts').Refs,
      import('../src/package-entry.ts').Host,
      import('../src/package-entry.ts').Tracker,
      import('../src/package-entry.ts').Processes,
      import('../src/package-entry.ts').Trees,
      import('../src/package-entry.ts').Clock,
      import('../src/package-entry.ts').MachinePort,
    ];
    const declared: Ports[number] extends never ? never : true = true;
    expect(declared).toBe(true);
    // The entity keeps its own name alongside the port.
    expect(index.headroomFor(1)).toBe('clear');
  });

  it('keeps the adapters off the barrel', async () => {
    // An `export *` from adapters/ would put node:child_process on the import
    // graph of every module that reads an entity, making the purity boundary
    // depend on tree-shaking rather than on the module graph.
    const index = await import('../src/package-entry.ts');
    expect(Object.keys(index)).not.toContain('runScript');
    expect(Object.keys(index)).not.toContain('hostShell');
  });
});
