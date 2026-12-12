import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeTree } from '../rm-tree.mjs';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { RunLog, RunLogLine } from '@plot-pm/domain/ports/run-log';
import { personOutcome } from '@plot-pm/domain/rules/person-outcome';
import { hostFixture } from '@plot-pm/domain/adapters/host/host-fixture';
import { planStoreFixture, planRecord } from '@plot-pm/domain/adapters/plan-store/plan-store-fixture';
import { refsFixture } from '@plot-pm/domain/adapters/refs/refs-fixture';
import type { CommitStatusWrite, Host, HostRefusal } from '@plot-pm/domain/ports/host';
import type { Pr } from '@plot-pm/domain/entities/pr';
import type { PortResult } from '@plot-pm/domain';
import type { PlanStore } from '@plot-pm/domain/ports/plan-store';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import type { Trees } from '@plot-pm/domain/ports/trees';
import type { TicketPlanRecordStore } from '@plot-pm/domain/ports/ticket-plan-record';
import { perform, Refused, shapeReadingFrom, type Context } from '../../src/server/entry/approve.ts';
import type { PushLock } from '../../src/server/entry/ladder.ts';

const answered = <T>(value: T): PortResult<T> => ({ ok: true, value });
const HEAD = 'a'.repeat(40);
const SLUG = 'a-plan';
const FILE = `docs/plans/active/${SLUG}.md`;
/** The plan's real path, as a PR head's `changed` files name it — `isPlanFile` only matches a path directly under the plan directory, never the active-index copy. */
const REAL_FILE = `docs/plans/2026-10-17-${SLUG}.md`;

/** A `Scripts` stub answering only the `## Plot Config` keys and `host()` calls this path reaches. */
const scriptsStub = (calls: string[][]): Scripts => ({
  planMeta: async () => answered(''),
  planMetaSync: () => answered(''),
  config: async (key, fallback) => answered(({
    'Plan directory': 'docs/plans/',
    'Active index': 'docs/plans/active/',
    'Sprint directory': 'docs/sprints/',
    People: 'jwloka=Jan Wloka',
  })[key] ?? fallback),
  configSync: (_key, fallback) => answered(fallback),
  agentSettings: async () => ({ stdout: '', stderr: '', code: 0 }),
  host: async (args) => {
    calls.push([...args]);
    // The merge call: recorded, then refused so the test never reaches the
    // booking-worktree write pipeline this ordering assertion does not need.
    if (args[0] === 'pr-merge') return { ok: false, why: 'failed' };
    return answered('');
  },
  hostSaid: async () => ({ answer: 'answered', stdout: '' }),
  awaited: async () => ({ stdout: '', stderr: '', code: 0 }),
  start: () => ({ pid: 0, started: false }),
  stream: async () => undefined,
  sourced: () => answered(''),
  pathOf: (script: string) => `/repo/skills/plot/scripts/${script}`,
} as unknown as Scripts);

/** A `Trees` stub: `originHead` answers so `resolveMain` never asks the host. */
const treesStub = (): Trees => ({
  originHead: async () => answered('main'),
  hasRef: async () => answered(false),
  fetch: async () => answered(undefined),
  hasStagedChanges: async () => answered(false),
} as unknown as Trees);

/** A `Trees` stub for the `Impl: same branch` path: the plan's branch is local, and every write succeeds. */
const sameBranchTreesStub = (staged: string[][]): Trees => ({
  originHead: async () => answered('main'),
  hasRef: async (_root, ref) => answered(ref === `refs/heads/feature/${SLUG}`),
  fetch: async () => answered(undefined),
  hasStagedChanges: async () => answered(true),
  stage: async (_root, paths) => {
    staged.push([...paths]);
    return answered(undefined);
  },
  commitStaged: async () => answered(undefined),
  currentBranch: async () => answered(`feature/${SLUG}`),
} as unknown as Trees);

/** A fixture `Context` whose plan-PR lookup resolves on the FIRST ask (`idea/<slug>`): the named PR's head is git-held at `HEAD` and carries `REAL_FILE`. */
const ctxFor = (statuses: CommitStatusWrite[], calls: string[][]): Context => ({
  repoRoot: '/repo',
  scriptDir: '/repo/skills/plot/scripts',
  host: hostFixture({
    prs: [{
      number: 42, repo: '', head: `idea/${SLUG}`, state: 'OPEN', mergedAt: null, mergeCommit: '',
      draft: false, mergeable: 'mergeable', review: 'none', checks: 'passing', failingChecks: [],
      url: '', author: '', headSha: HEAD,
    }],
    commitStatuses: statuses,
  }),
  planStore: planStoreFixture({
    files: { [FILE]: 'placeholder' },
    plans: [planRecord({
      file: FILE, phase: 'draft', review: 'pr', impl: 'own-branches', branches: ['feature/one'],
    })],
  }),
  refs: refsFixture({ shas: { [`${HEAD}^{commit}`]: HEAD }, changedFiles: { [HEAD]: [REAL_FILE] } }),
  scripts: scriptsStub(calls),
  trees: treesStub(),
});

describe('approve perform — plan-PR merge ordering', () => {
  it('writes plot/review on the PR head, naming the merged PR', async () => {
    const statuses: CommitStatusWrite[] = [];
    const calls: string[][] = [];
    const ctx = ctxFor(statuses, calls);

    await expect(
      perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {}),
    ).rejects.toThrow(Refused);

    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toMatchObject({ sha: HEAD, state: 'success', context: 'plot/review' });

    const mergeCallIndex = calls.findIndex((args) => args[0] === 'pr-merge');
    expect(mergeCallIndex).toBeGreaterThanOrEqual(0);
    expect(calls[mergeCallIndex]).toContain(String(42));
  });

  it('writes the status BEFORE calling pr-merge — a single combined sequence, not two independent facts', async () => {
    const sequence: string[] = [];
    const statuses: CommitStatusWrite[] = [];
    const calls: string[][] = [];
    const ctx = ctxFor(statuses, calls);
    const originalCommitStatus = ctx.host.commitStatus.bind(ctx.host);
    ctx.host.commitStatus = async (write) => {
      sequence.push('commitStatus');
      return originalCommitStatus(write);
    };
    const originalHost = ctx.scripts.host.bind(ctx.scripts);
    ctx.scripts.host = async (args, options) => {
      if (args[0] === 'pr-merge') sequence.push('pr-merge');
      return originalHost(args, options);
    };

    await expect(
      perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {}),
    ).rejects.toThrow(Refused);

    expect(sequence).toEqual(['commitStatus', 'pr-merge']);
  });

  it('refuses a plan-PR with no head SHA, and calls no pr-merge', async () => {
    const statuses: CommitStatusWrite[] = [];
    const calls: string[][] = [];
    const ctx = ctxFor(statuses, calls);
    ctx.host = hostFixture({
      prs: [{
        number: 42, repo: '', head: `idea/${SLUG}`, state: 'OPEN', mergedAt: null, mergeCommit: '',
        draft: false, mergeable: 'mergeable', review: 'none', checks: 'passing', failingChecks: [],
        url: '', author: '', headSha: '',
      }],
      commitStatuses: statuses,
    });

    await expect(
      perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {}),
    ).rejects.toThrow(Refused);

    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });

  const withHead = (ctx: Context, statuses: CommitStatusWrite[], headSha: string, backend: string): void => {
    ctx.host = hostFixture({
      backend,
      prs: [{
        number: 42, repo: '', head: `idea/${SLUG}`, state: 'OPEN', mergedAt: null, mergeCommit: '',
        draft: false, mergeable: 'mergeable', review: 'none', checks: 'passing', failingChecks: [],
        url: '', author: '', headSha,
      }],
      commitStatuses: statuses,
    });
  };

  it('refuses a plan-PR with no head SHA on bitbucket too, which pins like every host', async () => {
    const statuses: CommitStatusWrite[] = [];
    const calls: string[][] = [];
    const ctx = ctxFor(statuses, calls);
    withHead(ctx, statuses, '', 'bitbucket');

    await expect(
      perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {}),
    ).rejects.toThrow(Refused);

    expect(calls.filter((args) => args[0] === 'pr-merge')).toEqual([]);
  });

  it('pins the merge to the head SHA on a host that can pin', async () => {
    const statuses: CommitStatusWrite[] = [];
    const calls: string[][] = [];
    const ctx = ctxFor(statuses, calls);
    withHead(ctx, statuses, HEAD, 'github');

    await expect(
      perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {}),
    ).rejects.toThrow(Refused);

    expect(calls.filter((args) => args[0] === 'pr-merge')).toEqual([['pr-merge', '42', '--match-head', HEAD, '--delete-branch']]);
  });
});

describe('approve perform — sprint annotation by sprintOfPlan, not by directory scan', () => {
  const SPRINT_FILE = 'docs/sprints/2026-10-20-w43.md';
  // `applyLocalWrites` and `annotateSprint` run on `ctx.repoRoot` directly for
  // the `Impl: same branch` path, with no booking worktree — so they build
  // absolute targets (`path.join(root, rel)`) the fixture must hold under.
  const ABS_PLAN = '/repo/docs/plans/active/a-plan.md';
  const ABS_SPRINT = `/repo/${SPRINT_FILE}`;
  const PLAN_TEXT = '# P\n\n## Status\n\n- **State:** Approved\n- **Approved:** 2026-10-01 by jw\n';

  /** The `Impl: same branch` path: no merge, so `applyLocalWrites` runs on `ctx.repoRoot` directly and reaches `annotateSprint`. */
  const ctxSameBranch = (files: Record<string, string>, staged: string[][]): Context => ({
    repoRoot: '/repo',
    scriptDir: '/repo/skills/plot/scripts',
    host: hostFixture({
      prs: [{
        number: 42, repo: '', head: `feature/${SLUG}`, state: 'OPEN', mergedAt: null, mergeCommit: '',
        draft: false, mergeable: 'mergeable', review: 'none', checks: 'passing', failingChecks: [],
        url: '', author: '', headSha: HEAD,
      }],
      commitStatuses: [],
    }),
    planStore: planStoreFixture({
      files: Object.assign(files, { [FILE]: PLAN_TEXT, [ABS_PLAN]: PLAN_TEXT }),
      plans: [FILE, ABS_PLAN].map((file) => planRecord({
        file, phase: 'approved', review: 'pr', impl: 'same-branch', branches: [`feature/${SLUG}`], sprint: '',
        approvedRaw: '2026-10-01 by jw',
      })),
    }),
    refs: refsFixture({ shas: { [`${HEAD}^{commit}`]: HEAD }, changedFiles: { [HEAD]: [FILE] } }),
    scripts: scriptsStub([]),
    trees: sameBranchTreesStub(staged),
  });

  it('annotates the sprint item although the plan carries no Sprint: field', async () => {
    const staged: string[][] = [];
    const files: Record<string, string> = {
      [ABS_SPRINT]: ['### Must Have', '', `- [ ] [${SLUG}] the plan`, ''].join('\n'),
    };
    const ctx = ctxSameBranch(files, staged);

    await perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {});

    expect(files[ABS_SPRINT]).toContain(`pr: #42`);
    expect(staged.flat()).toContain(SPRINT_FILE);
  });
});

describe('approve perform — an in-session approval of a sprint member records no PR', () => {
  const SPRINT_FILE = 'docs/sprints/2026-10-20-w43.md';
  const ABS_SPRINT = `/repo/${SPRINT_FILE}`;
  // Already recorded, so the booking writes only the sprint line: the fixture store parses no text.
  const PLAN_TEXT = '# P\n\n## Status\n\n- **State:** Approved\n- **Approved:** 2026-10-01, jwloka, in-session\n';

  /** Reads and writes in the booking worktree land on the same `/repo` files. */
  const bookedAt = (store: PlanStore): PlanStore => {
    const inRepo = (file: string): string => file.replace(/^.*\/\.plot-approve-[^/]+/, '/repo');
    return {
      ...store,
      readPlan: (file) => store.readPlan(inRepo(file)),
      listDir: (dir) => store.listDir(inRepo(dir)),
      readText: (file) => store.readText(inRepo(file)),
      writeText: (file, content) => store.writeText(inRepo(file), content),
    };
  };

  const ctxInSession = (files: Record<string, string>): Context & { lock: PushLock } => ({
    repoRoot: '/repo',
    scriptDir: '/repo/skills/plot/scripts',
    host: hostFixture({ prs: [], commitStatuses: [] }),
    planStore: bookedAt(planStoreFixture({
      files: Object.assign(files, { [FILE]: PLAN_TEXT, [`/repo/${FILE}`]: PLAN_TEXT }),
      plans: [FILE, `/repo/${FILE}`].map((file) => planRecord({
        file, phase: 'approved', review: 'in-session', impl: 'own-branches', branches: ['feature/one'], sprint: '',
        approvedRaw: '2026-10-01, jwloka, in-session',
      })),
    })),
    refs: refsFixture({}),
    scripts: scriptsStub([]),
    trees: {
      originHead: async () => answered('main'),
      hasRef: async () => answered(false),
      fetch: async () => answered(undefined),
      mainRoot: async () => answered('/repo'),
      excludePath: async () => answered(undefined),
      addBranch: async () => answered(undefined),
      stage: async () => answered(undefined),
      hasStagedChanges: async () => answered(false),
      removeWithBranch: async () => answered(undefined),
    } as unknown as Trees,
    lock: { take: async () => 'taken', release: async () => {} } as unknown as PushLock,
  });

  it('writes pr: none over pr: #0 and never names PR 0', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '');
    const files: Record<string, string> = {
      [ABS_SPRINT]: ['### Must Have', '', `- [ ] [${SLUG}] the plan <!-- pr: #0, branch: feature/one -->`, ''].join('\n'),
    };
    try {
      await perform(ctxInSession(files), { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {});
    } finally {
      vi.unstubAllEnvs();
    }

    expect(files[ABS_SPRINT]).toContain(`- [ ] [${SLUG}] the plan <!-- pr: none, branch: feature/one -->`);
  });
});

describe('approve perform — a refused open-PR listing is reported as a host refusal', () => {
  const REFUSAL_429: HostRefusal = { kind: 'failed', said: 'HTTP 429: rate limit exceeded' };

  /** Wraps a `hostFixture` so `prState(idea/<slug>)` answers "no PR", and `prList` refuses — the production report's host answers. */
  const hostRefusingOpenList = (): Host => {
    const base = hostFixture({});
    return {
      ...base,
      prState: async (ref) => (String(ref) === `idea/${SLUG}` ? { ok: true, value: null } : base.prState(ref)),
      prList: async () => ({ ok: false, why: 'failed' }),
      lastRefusal: (): HostRefusal | null => REFUSAL_429,
    };
  };

  /** A plan in the checkout (the idea-worktree shape): `findPlanFile` resolves it locally, so `perform` never reads `origin/<main>`. */
  const ctxInCheckout = (calls: string[][]): Context => ({
    repoRoot: '/repo',
    scriptDir: '/repo/skills/plot/scripts',
    host: hostRefusingOpenList(),
    planStore: planStoreFixture({
      files: { [FILE]: 'placeholder' },
      plans: [planRecord({
        file: FILE, phase: 'draft', review: 'pr', impl: 'own-branches', branches: ['feature/one'],
      })],
    }),
    refs: refsFixture(),
    scripts: scriptsStub(calls),
    trees: treesStub(),
  });

  it('reports the host refusal, not "no PR found", when pr-list refuses from the idea-worktree shape', async () => {
    const calls: string[][] = [];
    const ctx = ctxInCheckout(calls);

    let message = '';
    try {
      await perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {});
      expect.fail('expected perform() to throw Refused');
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      message = (err as Error).message;
    }

    expect(message).toContain('the host could not list its open PRs');
    expect(message).toContain('HTTP 429: rate limit exceeded');
    expect(message).not.toContain('no PR found');
    expect(message).not.toContain('/plot-idea');
  });

  /** A plan not in the checkout (the default-branch shape): `findPlanFile` finds nothing locally, so `remotePlanOf` reads `origin/<main>` and, finding no plan there, lists the open PRs — where the refusal fires. */
  const ctxDefaultBranch = (calls: string[][]): Context => ({
    repoRoot: '/repo',
    scriptDir: '/repo/skills/plot/scripts',
    host: hostRefusingOpenList(),
    planStore: planStoreFixture({ files: {} }),
    refs: refsFixture(),
    scripts: scriptsStub(calls),
    trees: treesStub(),
  });

  it('reports the host refusal, not "no plan found", when pr-list refuses from the default-branch-checkout shape', async () => {
    const calls: string[][] = [];
    const ctx = ctxDefaultBranch(calls);

    let message = '';
    try {
      await perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {});
      expect.fail('expected perform() to throw Refused');
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      message = (err as Error).message;
    }

    expect(message).toContain('the host could not list its open PRs');
    expect(message).toContain('HTTP 429: rate limit exceeded');
    expect(message).not.toContain('no plan found');
    expect(message).not.toContain('/plot-idea');
  });

  /**
   * `slice-unnamed` is computed from `readings.slices`, not `readings.pr`,
   * and the domain reaches it before `perform()` ever checks `hostRefusal`.
   * So it still surfaces first even while a host refusal is held — the one
   * true reason nothing could be decided comes after a plan-intrinsic
   * refusal, never ahead of it.
   */
  it('reports slice-unnamed, not a held host refusal, when a plan fact refuses first', async () => {
    const calls: string[][] = [];
    const ctx: Context = {
      repoRoot: '/repo',
      scriptDir: '/repo/skills/plot/scripts',
      host: hostRefusingOpenList(),
      planStore: planStoreFixture({
        files: { [FILE]: 'placeholder' },
        plans: [planRecord({
          file: FILE,
          phase: 'draft',
          review: 'pr',
          impl: 'own-branches',
          branches: ['feature/one'],
          slices: [{ name: '', branches: [{ branch: 'feature/one' }] }],
        })],
      }),
      refs: refsFixture(),
      scripts: scriptsStub(calls),
      trees: treesStub(),
    };

    let message = '';
    try {
      await perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {});
      expect.fail('expected perform() to throw Refused');
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      message = (err as Error).message;
    }

    expect(message).toContain('under no slice heading');
    expect(message).not.toContain('the host could not list its open PRs');
  });
});

describe('approve perform — a plan found only on an open PR (the Bitbucket plain-arm shape)', () => {
  const PLAN_FILE = `docs/plans/${SLUG}.md`;
  const SHORT_SHA = 'c0ffeec0ffee';
  const FULL_SHA = `${SHORT_SHA}${'0'.repeat(40 - SHORT_SHA.length)}`;
  const PLAN_TEXT = '# P\n\n## Status\n\n- **State:** Draft\n- **Review:** pr\n- **Impl:** own branches\n';

  /**
   * `readPlanAt` writes the shown text to a scratch path it names itself
   * (a random temp directory plus the file's basename) and reads it back
   * through `planStore.readPlan`. A fixture keyed by the real plan path
   * cannot predict that scratch path, so this wraps the base fixture's
   * store to resolve any path by basename against the one registered plan.
   */
  const planStoreResolvingByBasename = (plan: ReturnType<typeof planRecord>): PlanStore => {
    const base = planStoreFixture({ files: {} });
    const basename = plan.file.slice(plan.file.lastIndexOf('/') + 1);
    return {
      ...base,
      readPlan: async (file) => (file.endsWith(`/${basename}`) || file === basename ? answered(plan) : base.readPlan(file)),
    };
  };

  /** A plan not in the checkout and not on the default branch, found only on the head of an open PR whose host-reported `headSha` is a short (12-hex) sha — the shape a Bitbucket `pr-list` row names. */
  const ctxOpenPrOnly = (calls: string[][]): Context => ({
    repoRoot: '/repo',
    scriptDir: '/repo/skills/plot/scripts',
    host: hostFixture({
      prs: [{
        number: 975, repo: '', head: `idea/batch-${SLUG}`, state: 'OPEN', mergedAt: null, mergeCommit: '',
        draft: true, mergeable: 'mergeable', review: 'none', checks: 'passing', failingChecks: [],
        url: '', author: '', headSha: SHORT_SHA,
      }],
    }),
    planStore: planStoreResolvingByBasename(planRecord({
      file: PLAN_FILE, phase: 'draft', review: 'pr', impl: 'own-branches', branches: ['feature/one'],
    })),
    refs: refsFixture({
      shas: { [`${SHORT_SHA}^{commit}`]: FULL_SHA },
      changedFiles: { [FULL_SHA]: [PLAN_FILE] },
      files: { [`${FULL_SHA}:${PLAN_FILE}`]: PLAN_TEXT },
    }),
    scripts: scriptsStub(calls),
    trees: treesStub(),
  });

  it('resolves a short headSha to the full sha, finds the plan, and pins the merge to the full sha', async () => {
    const calls: string[][] = [];
    const ctx = ctxOpenPrOnly(calls);

    await expect(perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {})).rejects.toThrow(Refused);

    const readyCallIndex = calls.findIndex((args) => args[0] === 'pr-ready');
    expect(readyCallIndex).toBeGreaterThanOrEqual(0);
    expect(calls[readyCallIndex]).toContain(String(975));

    const mergeCallIndex = calls.findIndex((args) => args[0] === 'pr-merge');
    expect(mergeCallIndex).toBeGreaterThanOrEqual(0);
    expect(calls[mergeCallIndex]).toContain(String(975));
    const matchHeadIndex = calls[mergeCallIndex].indexOf('--match-head');
    expect(matchHeadIndex).toBeGreaterThanOrEqual(0);
    expect(calls[mergeCallIndex][matchHeadIndex + 1]).toBe(FULL_SHA);
  });
});

describe('approve perform — an open PR the host named with no head commit is named, not silently dropped', () => {
  /** A plan not in the checkout and not on the default branch; the only open PR is own-repo but carries no `headSha` — the shape that previously made `openPrsOf` drop it and report "no plan found". */
  const ctxUnreadOpenPr = (calls: string[][]): Context => ({
    repoRoot: '/repo',
    scriptDir: '/repo/skills/plot/scripts',
    host: hostFixture({
      prs: [{
        number: 975, repo: '', head: `idea/batch-${SLUG}`, state: 'OPEN', mergedAt: null, mergeCommit: '',
        draft: false, mergeable: 'unknown', review: 'none', checks: 'unknown', failingChecks: [],
        url: '', author: '',
      }],
    }),
    planStore: planStoreFixture({ files: {} }),
    refs: refsFixture(),
    scripts: scriptsStub(calls),
    trees: treesStub(),
  });

  it('names the unread PR in the plan-not-found refusal', async () => {
    const calls: string[][] = [];
    const ctx = ctxUnreadOpenPr(calls);

    let message = '';
    try {
      await perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {});
      expect.fail('expected perform() to throw Refused');
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      message = (err as Error).message;
    }

    expect(message).toContain('no plan found');
    expect(message).toContain('#975');
    expect(message).toContain('the host named no head commit');
  });
});

describe('approve perform — a plan the default branch holds, found by its adding merge', () => {
  const MERGE = '1d814d0a1'.padEnd(40, '1');
  const SECOND = '0835e43b7'.padEnd(40, '2');
  const PLAN_PR = 3478;

  /** A merged row as the host answers it by commit or in a listing. */
  const mergedRow = (number: number, head: string, headSha: string, mergeCommit: string): Pr => ({
    number, repo: '', head, base: 'main', state: 'MERGED', mergedAt: '2026-11-17T10:00:00Z', mergeCommit,
    draft: false, mergeable: 'unknown', review: '', checks: 'unknown', failingChecks: [], url: '', author: '', headSha,
  });

  /** The newest 100 merged PRs, none of them the plan PR. */
  const newer = Array.from({ length: 100 }, (_, i) => mergedRow(3600 - i, `feature/other-${i}`, `${i}`.padStart(40, 'f'), `${i}`.padStart(40, 'e')));

  interface Asked { commit: string[]; merged: number }

  /**
   * A host whose PR of `idea/<slug>` is absent, which answers `prsOfCommit`
   * from `commitPrs` (or `unaskable` where it is null, with `reason` where one
   * is given), and counts the asks.
   */
  const hostOf = (asked: Asked, commitPrs: Record<string, readonly Pr[]> | null, listed: readonly Pr[] = newer, reason?: string): Host => {
    const base = hostFixture({ prs: [...listed], ...(commitPrs === null ? {} : { commitPrs }) });
    return {
      ...base,
      prsOfCommit: async (sha) => {
        asked.commit.push(sha);
        if (commitPrs !== null) return base.prsOfCommit(sha);
        return reason === undefined ? { ok: false, why: 'unaskable' } : { ok: false, why: 'unaskable', reason };
      },
      prList: async (state, limit) => {
        if (state === 'merged') asked.merged += 1;
        return base.prList(state, limit);
      },
    };
  };

  /** A plan in the checkout at its real path, which the default branch also holds, added by `MERGE` (or a squash where `squash`). */
  const ctxOnMain = (host: Host, impl: string, opts: { squash?: boolean; onMain?: boolean; review?: string } = {}): Context => ({
    repoRoot: '/repo',
    scriptDir: '/repo/skills/plot/scripts',
    host,
    planStore: planStoreFixture({
      files: { [REAL_FILE]: 'placeholder' },
      plans: [planRecord({ file: REAL_FILE, phase: 'draft', review: opts.review ?? 'pr', impl, branches: ['feature/one'] })],
    }),
    refs: refsFixture({
      trees: opts.onMain === false ? {} : { [`origin/main`]: [{ mode: '100644', sha: 'b'.repeat(40), path: REAL_FILE }] },
      firstParentAdditions: { [`origin/main:${REAL_FILE}`]: MERGE },
      shas: {
        ...(opts.squash === true ? {} : { [`${MERGE}^2`]: SECOND }),
        [`origin/main:${REAL_FILE}`]: 'b'.repeat(40),
      },
    }),
    scripts: scriptsStub([]),
    trees: treesStub(),
  });

  const run = async (ctx: Context): Promise<{ out: string; error: string }> => {
    let out = '';
    try {
      await perform(ctx, { dryRun: true, spike: false, who: 'jwloka', slug: SLUG }, (s) => { out += s; }, () => {});
      return { out, error: '' };
    } catch (err) {
      return { out, error: err instanceof Error ? err.message : String(err) };
    }
  };

  it('approves through prsOfCommit a plan PR absent from the newest 100 merged PRs, and never lists them', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, { [SECOND]: [mergedRow(PLAN_PR, `idea/${SLUG}-v2`, SECOND, MERGE)] });
    const { out, error } = await run(ctxOnMain(host, 'own-branches'));

    expect(error).toBe('');
    expect(out).toContain(`pr=#${PLAN_PR}(MERGED)`);
    expect(asked.commit).toEqual([SECOND]);
    expect(asked.merged).toBe(0);
  });

  it('approves a same-branch plan on the default branch whose plan PR merged from docs/<slug>, with no prefixed ref', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, { [SECOND]: [mergedRow(PLAN_PR, `docs/${SLUG}`, SECOND, MERGE)] });
    const { out, error } = await run(ctxOnMain(host, 'same-branch'));

    expect(error).toBe('');
    expect(out).toContain(`pr=#${PLAN_PR}(MERGED)`);
    expect(asked.commit).toEqual([SECOND]);
  });

  it('books a same-branch plan whose plan PR merged on origin/main, and commits nothing in the checkout', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, { [SECOND]: [mergedRow(PLAN_PR, `docs/${SLUG}`, SECOND, MERGE)] });
    const ctx = ctxOnMain(host, 'same-branch');
    const committedIn: string[] = [];
    const booking = new Error('the booking worktree was asked for');
    ctx.trees = {
      ...ctx.trees,
      mainRoot: async () => answered('/repo'),
      excludePath: async () => answered(undefined),
      fetchRef: async () => answered(false),
      addBranch: async () => { throw booking; },
      stage: async () => answered(undefined),
      hasStagedChanges: async () => answered(true),
      commitStaged: async (root: string) => { committedIn.push(root); return answered(undefined); },
    } as unknown as Trees;
    let out = '';
    let error: unknown;
    try {
      await perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, (s) => { out += s; }, () => {});
    } catch (err) {
      error = err;
    }

    expect(error).toBe(booking);
    expect(committedIn).toEqual([]);
    expect(out).toContain(`PR #${PLAN_PR} is already merged`);
  });

  it('still refuses pr-absent for the bare slug of a same-branch plan the default branch does not hold', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, {});
    const { error } = await run(ctxOnMain(host, 'same-branch', { onMain: false }));

    expect(error).toContain(`no PR found for branch '${SLUG}'.`);
    expect(asked.commit).toEqual([]);
  });

  it('refuses pr-absent as before for a plan a squash added', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, {});
    const { error } = await run(ctxOnMain(host, 'own-branches', { squash: true }));

    expect(error).toContain(`no PR found for branch 'idea/${SLUG}'.`);
    expect(asked.commit).toEqual([]);
  });

  it('refuses pr-merge-unnamed by commit where the host names no PR for the merge', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, { [SECOND]: [] });
    const { error } = await run(ctxOnMain(host, 'own-branches'));

    expect(error.split('\n')).toEqual([
      `the merge commit ${MERGE} added ${REAL_FILE}, and the host could not name its PR.`,
      `  Check the merge commit on the host, or approve in session: plot-approve-command.mjs --who <handle> ${SLUG}. Nothing was merged and the phase is unchanged.`,
    ]);
    expect(asked.merged).toBe(0);
  });

  it('refuses pr-merge-unnamed by list where the host has no answer by commit and the newest 100 merged PRs miss it', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, null);
    const { error } = await run(ctxOnMain(host, 'own-branches'));

    expect(error.split('\n')).toEqual([
      `the merge commit ${MERGE} added ${REAL_FILE}, and the host could only search its newest 100 merged PRs.`,
      `  Set a host credential so plot-approve can ask the host by commit, or approve in session: plot-approve-command.mjs --who <handle> ${SLUG}. Nothing was merged and the phase is unchanged.`,
    ]);
    expect(asked.merged).toBe(1);
  });

  it('refuses pr-merge-unnamed for a Bitbucket HTTP 202 with the indexing reason, says a later run answers, and asks for no credential', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const reason = `Bitbucket answered HTTP 202 for commit ${SECOND}: it is indexing the repository's commit links`;
    const host = hostOf(asked, null, newer, reason);
    const { error } = await run(ctxOnMain(host, 'own-branches'));

    expect(error.split('\n')).toEqual([
      `the merge commit ${MERGE} added ${REAL_FILE}, the host gave no answer by commit, and its newest 100 merged PRs do not hold the PR.`,
      `  ${reason}`,
      `  A later run answers once the host can be asked by commit. Re-run the approval later, or approve in session: plot-approve-command.mjs --who <handle> ${SLUG}. Nothing was merged and the phase is unchanged.`,
    ]);
    expect(error).not.toContain('credential');
  });

  it('refuses pr-merge-unnamed with credential advice where the host reason says no credential is set', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const reason = 'the PRs-of-a-commit read is in-process only and needs a host credential';
    const host = hostOf(asked, null, newer, reason);
    const { error } = await run(ctxOnMain(host, 'own-branches'));

    expect(error.split('\n')).toEqual([
      `the merge commit ${MERGE} added ${REAL_FILE}, the host gave no answer by commit, and its newest 100 merged PRs do not hold the PR.`,
      `  ${reason}`,
      `  Set a host credential so plot-approve can ask the host by commit, or approve in session: plot-approve-command.mjs --who <handle> ${SLUG}. Nothing was merged and the phase is unchanged.`,
    ]);
  });

  it('refuses pr-merge-unnamed naming the disagreement where the confirm read names another merge commit', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const other = 'abcdef0'.padEnd(40, '3');
    const host = hostOf(asked, null, [mergedRow(PLAN_PR, `docs/${SLUG}`, SECOND, other), ...newer]);
    const { error } = await run(ctxOnMain(host, 'own-branches'));

    expect(error.split('\n')).toEqual([
      `the merge commit ${MERGE} added ${REAL_FILE}. The host's merged PRs list PR #${PLAN_PR} with that merge's head, but the host reports PR #${PLAN_PR} MERGED at merge commit ${other}, not MERGED at ${MERGE}.`,
      `  Check PR #${PLAN_PR} and the merge commit on the host, or approve in session: plot-approve-command.mjs --who <handle> ${SLUG}. Nothing was merged and the phase is unchanged.`,
    ]);
    expect(error).not.toContain('newest 100');
  });

  it('refuses slice-on-plan-branch, naming the branch, the PR and the next action', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, { [SECOND]: [mergedRow(PLAN_PR, 'feature/one', SECOND, MERGE)] });
    const { error } = await run(ctxOnMain(host, 'own-branches'));

    expect(error.split('\n')).toEqual([
      `slice feature/one is the plan PR's head branch (#${PLAN_PR}); its merge reads as this slice landing.`,
      `  Rename the slice's branch in the plan, then re-run. Nothing was merged and the phase is unchanged.`,
    ]);
  });

  it('refuses slice-on-plan-branch for an in-session plan whose adding merge came from a slice branch', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, { [SECOND]: [mergedRow(PLAN_PR, 'feature/one', SECOND, MERGE)] });
    vi.stubEnv('PLOT_UNATTENDED', '');
    const { error } = await run(ctxOnMain(host, 'own-branches', { review: 'in-session' })).finally(() => vi.unstubAllEnvs());

    expect(error.split('\n')[0]).toBe(`slice feature/one is the plan PR's head branch (#${PLAN_PR}); its merge reads as this slice landing.`);
    expect(asked.commit).toEqual([SECOND]);
    expect(asked.merged).toBe(0);
  });

  it('asks prsOfCommit once and prList never for an in-session plan on the default branch, and approves on an unread answer', async () => {
    const asked: Asked = { commit: [], merged: 0 };
    const host = hostOf(asked, null);
    vi.stubEnv('PLOT_UNATTENDED', '');
    const { error } = await run(ctxOnMain(host, 'own-branches', { review: 'in-session' })).finally(() => vi.unstubAllEnvs());

    expect(error).toBe('');
    expect(asked.commit).toEqual([SECOND]);
    expect(asked.merged).toBe(0);
  });
});

describe('approve perform — a person line for the approval that landed', () => {
  const ABS_PLAN = '/repo/docs/plans/active/a-plan.md';
  const PLAN_TEXT = '# P\n\n## Status\n\n- **State:** Approved\n- **Approved:** 2026-10-01 by jw\n';
  const homes: string[] = [];
  // The suite may run under an unattended agent; a person approves here.
  beforeEach(() => {
    vi.stubEnv('PLOT_UNATTENDED', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const dir of homes.splice(0)) removeTree(dir);
  });
  const logHome = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-person-'));
    homes.push(dir);
    return dir;
  };
  const readBack = async (home: string): Promise<readonly RunLogLine[]> => {
    const read = await runLogFile({ home }).read();
    if (!read.ok) throw new Error('run log unread');
    return read.value;
  };

  /** The `Impl: same branch` path: the approval records in `/repo` and lands with `push=local`. */
  const landedCtx = (runLog: RunLog): Context => ({
    repoRoot: '/repo',
    scriptDir: '/repo/skills/plot/scripts',
    host: hostFixture({
      prs: [{
        number: 42, repo: '', head: `feature/${SLUG}`, state: 'OPEN', mergedAt: null, mergeCommit: '',
        draft: false, mergeable: 'mergeable', review: 'none', checks: 'passing', failingChecks: [],
        url: '', author: '', headSha: HEAD,
      }],
      commitStatuses: [],
    }),
    planStore: planStoreFixture({
      files: { [FILE]: PLAN_TEXT, [ABS_PLAN]: PLAN_TEXT },
      plans: [FILE, ABS_PLAN].map((file) => planRecord({
        file, phase: 'approved', review: 'pr', impl: 'same-branch', branches: [`feature/${SLUG}`], sprint: '',
        approvedRaw: '2026-10-01 by jw',
      })),
    }),
    refs: refsFixture({ shas: { [`${HEAD}^{commit}`]: HEAD }, changedFiles: { [HEAD]: [FILE] } }),
    scripts: scriptsStub([]),
    trees: sameBranchTreesStub([]),
    runLog,
  });

  it('a landed approve appends one person line naming the plan', async () => {
    const home = logHome();
    const code = await perform(landedCtx(runLogFile({ home })), { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {});
    expect(code).toBe(0);
    const lines = await readBack(home);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ plan: SLUG, branch: '', pr: '42', head: HEAD, step: 'person', outcome: `approve: ${SLUG}` });
    expect(personOutcome(lines[0]!.outcome)).toEqual({ kind: 'person', act: 'approve', detail: SLUG });
  });

  it('a refused approve appends none', async () => {
    const home = logHome();
    const ctx = { ...ctxFor([], []), runLog: runLogFile({ home }) };
    await expect(perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {})).rejects.toThrow(Refused);
    expect(await readBack(home)).toEqual([]);
  });

  it('an unattended caller appends none', async () => {
    const home = logHome();
    vi.stubEnv('PLOT_UNATTENDED', '1');
    await perform(landedCtx(runLogFile({ home })), { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {});
    expect(await readBack(home)).toEqual([]);
  });
});

describe('shapeReadingFrom', () => {
  const PLAN = `docs/plans/2026-12-08-${SLUG}.md`;
  const PANEL = `.plot/panels/2026-12-08-${SLUG}`;
  const JUROR = `${PANEL}/shape-r1-shape-and-slices.md`;
  const MAIN = 'origin/main';
  const planText = ['# A plan', '', '## Status', '', '- **State:** Draft', '- **Review:** pr', '- **Shape:** V', ''].join('\n');
  const blob = (p: string, sha: string) => ({ mode: '100644', sha, path: p });
  /** The plan at the PR head and at origin/main; the juror file only at the head. */
  const refs = () =>
    refsFixture({
      trees: { [HEAD]: [blob(PLAN, '1'.repeat(40)), blob(JUROR, '2'.repeat(40))], [MAIN]: [blob(PLAN, '1'.repeat(40))] },
      files: { [`${HEAD}:${PLAN}`]: planText, [`${HEAD}:${JUROR}`]: 'Shape: O\n', [`${MAIN}:${PLAN}`]: planText },
    });

  it('reads the juror letter of a Review: pr Draft from the plan PR head', async () => {
    const load = await shapeReadingFrom({ refs: refs() }, HEAD, PLAN);
    expect(load).toEqual({
      read: 'read',
      reading: { author: 'V', juror: { juror: 'letter', letter: 'O', round: 1, file: 'shape-r1-shape-and-slices.md' }, slices: [], domain: { expert: '', examples: false } },
    });
  });

  it('reads no juror letter from origin/main, where the juror file is absent', async () => {
    const load = await shapeReadingFrom({ refs: refs() }, MAIN, PLAN);
    expect(load).toEqual({ read: 'read', reading: { author: 'V', juror: { juror: 'absent' }, slices: [], domain: { expert: '', examples: false } } });
  });

  it('answers a failed panel listing as unaskable, never as no juror file', async () => {
    const failing = { ...refs(), listBlobs: async () => ({ ok: false as const, why: 'failed' as const, reason: 'ls-tree failed' }) };
    const load = await shapeReadingFrom({ refs: failing }, HEAD, PLAN);
    expect(load).toEqual({ read: 'unaskable', what: `${HEAD}:${PANEL}`, reason: 'ls-tree failed' });
  });

  it('answers an unreadable plan as unaskable', async () => {
    const load = await shapeReadingFrom({ refs: refs() }, 'b'.repeat(40), PLAN);
    expect(load).toMatchObject({ read: 'unaskable', what: `${'b'.repeat(40)}:${PLAN}` });
  });
});

describe('approve perform — the shape reading', () => {
  const PANEL = `.plot/panels/2026-10-17-${SLUG}`;
  const JUROR = `${PANEL}/shape-r1-shape-and-slices.md`;
  const planText = ['# A plan', '', '## Status', '', '- **State:** Draft', '- **Review:** pr', '- **Shape:** V', ''].join('\n');
  const blob = (p: string, sha: string) => ({ mode: '100644', sha, path: p });

  /** `ctxFor`, with `Shape gates` set to `gates` and the juror file `Shape: O` held only at the PR head. */
  const shapeCtx = (gates: string, calls: string[][]): Context => {
    const ctx = ctxFor([], calls);
    const scripts = scriptsStub(calls);
    const config = scripts.config.bind(scripts);
    scripts.config = async (key, fallback) => (key === 'Shape gates' ? answered(gates) : config(key, fallback));
    return {
      ...ctx,
      scripts,
      refs: refsFixture({
        shas: { [`${HEAD}^{commit}`]: HEAD, [HEAD]: HEAD },
        changedFiles: { [HEAD]: [REAL_FILE] },
        trees: { [HEAD]: [blob(REAL_FILE, '1'.repeat(40)), blob(JUROR, '2'.repeat(40))] },
        files: { [`${HEAD}:${REAL_FILE}`]: planText, [`${HEAD}:${JUROR}`]: 'Shape: O\n' },
      }),
    };
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses a disputed plan under disagree unattended, naming both letters and not the Design phase', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '1');
    const calls: string[][] = [];
    const err = await perform(shapeCtx('disagree', calls), { dryRun: false, spike: false, who: '', slug: SLUG }, () => {}, () => {})
      .then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message)).toContain(`author V, juror O on ${HEAD.slice(0, 7)}`);
    expect(String((err as Error).message)).not.toContain('Design phase');
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });

  /** `shapeCtx`, with the plan and the juror file both reading `Shape: O`. */
  const agreedO = (gates: string, calls: string[][], text = planText.replace('- **Shape:** V', '- **Shape:** O')): Context => {
    const ctx = shapeCtx(gates, calls);
    ctx.refs = refsFixture({
      shas: { [`${HEAD}^{commit}`]: HEAD, [HEAD]: HEAD },
      changedFiles: { [HEAD]: [REAL_FILE] },
      trees: { [HEAD]: [blob(REAL_FILE, '1'.repeat(40)), blob(JUROR, '2'.repeat(40))] },
      files: { [`${HEAD}:${REAL_FILE}`]: text, [`${HEAD}:${JUROR}`]: 'Shape: O\n' },
    });
    return ctx;
  };

  it('refuses an agreed O plan under all unattended, naming both letters, and merges nothing', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '1');
    const calls: string[][] = [];
    const err = await perform(agreedO('all', calls), { dryRun: false, spike: false, who: '', slug: SLUG }, () => {}, () => {})
      .then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message)).toContain(`author O, juror O on ${HEAD.slice(0, 7)}`);
    expect(String((err as Error).message)).not.toContain('Design phase');
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });

  it('refuses an agreed O plan under all with no domain expert, with the closing sentence, and merges nothing', async () => {
    const calls: string[][] = [];
    const err = await perform(agreedO('all', calls), { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {})
      .then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    const message = String((err as Error).message);
    expect(message).toContain('Domain expert:');
    expect(message).toContain('\n  The plan was not approved, nothing was merged and its phase is unchanged.');
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });

  it('refuses an O plan naming its expert and no examples as shape-o-examples-absent, and merges nothing', async () => {
    const calls: string[][] = [];
    const text = planText.replace('- **Shape:** V', '- **Shape:** O\n- **Domain expert:** eins78');
    const err = await perform(agreedO('all', calls, text), { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {})
      .then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message)).toContain('### Domain examples');
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });

  it('takes the PR arm for an agreed O plan under disagree, and reaches the merge', async () => {
    const calls: string[][] = [];
    await expect(
      perform(agreedO('disagree', calls), { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {}),
    ).rejects.toThrow(Refused);
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(true);
  });

  it('takes the PR arm for the same plan with the gates off, and reaches the merge', async () => {
    const calls: string[][] = [];
    await expect(
      perform(shapeCtx('off', calls), { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {}),
    ).rejects.toThrow(Refused);
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(true);
  });

  it('refuses an H plan unattended with the shape-h detail and the closing sentence, and merges nothing', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '1');
    const calls: string[][] = [];
    const ctx = shapeCtx('on', calls);
    ctx.refs = refsFixture({
      shas: { [`${HEAD}^{commit}`]: HEAD, [HEAD]: HEAD },
      changedFiles: { [HEAD]: [REAL_FILE] },
      trees: { [HEAD]: [blob(REAL_FILE, '1'.repeat(40)), blob(JUROR, '2'.repeat(40))] },
      files: { [`${HEAD}:${REAL_FILE}`]: planText, [`${HEAD}:${JUROR}`]: 'Shape: H\n' },
    });
    const err = await perform(ctx, { dryRun: false, spike: false, who: '', slug: SLUG }, () => {}, () => {})
      .then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    const message = String((err as Error).message);
    expect(message).toContain(`plan '${SLUG}' reads juror H`);
    expect(message).toContain('separate plans');
    expect(message).toContain('\n  The plan was not approved, nothing was merged and its phase is unchanged.');
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });

  /** A start record store holding one record, for ticket `12`. */
  const records: TicketPlanRecordStore = {
    read: async (ticket) => answered(ticket === '12' ? { v: 1, ticket: '#12', pr: 7, head: HEAD, at: '2026-12-09T10:00:00Z' } : 'none'),
    write: async () => answered(undefined),
  };

  /** `shapeCtx` with no juror file, the plan naming `Issue: 12`, and the start record store `store`. */
  const ticketCtx = (gates: string, calls: string[][], store: TicketPlanRecordStore | null): Context => {
    const ctx = shapeCtx(gates, calls);
    return {
      ...ctx,
      ticketPlans: store,
      planStore: planStoreFixture({
        files: { [FILE]: 'placeholder' },
        plans: [planRecord({ file: FILE, phase: 'draft', review: 'pr', impl: 'own-branches', branches: ['feature/one'], issues: ['12'] })],
      }),
      refs: refsFixture({
        shas: { [`${HEAD}^{commit}`]: HEAD, [HEAD]: HEAD },
        changedFiles: { [HEAD]: [REAL_FILE] },
        trees: { [HEAD]: [blob(REAL_FILE, '1'.repeat(40))] },
        files: { [`${HEAD}:${REAL_FILE}`]: planText },
      }),
    };
  };

  it('refuses a fleetd-written plan with no juror letter under disagree unattended, and not for the Design phase', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '1');
    const calls: string[][] = [];
    const err = await perform(ticketCtx('disagree', calls, records), { dryRun: false, spike: false, who: '', slug: SLUG }, () => {}, () => {})
      .then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    const message = String((err as Error).message);
    expect(message).toContain(`was written by fleetd for #12 and has no juror letter on ${HEAD.slice(0, 7)}`);
    expect(message).not.toContain('Design phase');
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });

  it('refuses review-human for a fleetd-written plan with no juror letter attended with no --who, and merges nothing', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '');
    const calls: string[][] = [];
    const err = await perform(ticketCtx('disagree', calls, records), { dryRun: false, spike: false, who: '', slug: SLUG }, () => {}, () => {})
      .then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    const message = String((err as Error).message);
    expect(message).toContain('Name the reviewer with --who.');
    expect(message).toContain(`was written by fleetd for #12 and has no juror letter on ${HEAD.slice(0, 7)}`);
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });

  it('reaches the merge for the same plan where no start record names its ticket', async () => {
    const calls: string[][] = [];
    const none: TicketPlanRecordStore = { ...records, read: async () => answered('none') };
    await expect(
      perform(ticketCtx('disagree', calls, none), { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {}),
    ).rejects.toThrow(Refused);
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(true);
  });

  it('reaches the merge for the same plan under on, which reads no start record', async () => {
    const calls: string[][] = [];
    await expect(
      perform(ticketCtx('on', calls, records), { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {}),
    ).rejects.toThrow(Refused);
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(true);
  });

  it('refuses a bad slice letter unattended with its detail and the closing sentence, and merges nothing', async () => {
    vi.stubEnv('PLOT_UNATTENDED', '1');
    const calls: string[][] = [];
    const ctx = shapeCtx('on', calls);
    const lettered = `${planText}\n## Slices\n\n### One (Branch: feature/one)\n\n- \`feature/one\`\n- \`feature/two\` <!-- shape: A -->\n`;
    ctx.planStore = planStoreFixture({
      files: { [FILE]: 'placeholder' },
      plans: [planRecord({ file: FILE, phase: 'draft', review: 'pr', impl: 'own-branches', branches: ['feature/one', 'feature/two'] })],
    });
    ctx.refs = refsFixture({
      shas: { [`${HEAD}^{commit}`]: HEAD, [HEAD]: HEAD },
      changedFiles: { [HEAD]: [REAL_FILE] },
      trees: { [HEAD]: [blob(REAL_FILE, '1'.repeat(40)), blob(JUROR, '2'.repeat(40))] },
      files: { [`${HEAD}:${REAL_FILE}`]: lettered, [`${HEAD}:${JUROR}`]: 'Shape: V\n' },
    });
    const err = await perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {})
      .then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    const message = String((err as Error).message);
    expect(message).toContain(`plan '${SLUG}': the slice letter A sits on feature/two`);
    expect(message).toContain('move the lettered slice first');
    expect(message).toContain('\n  The plan was not approved, nothing was merged and its phase is unchanged.');
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });

  it('refuses a failed panel listing under disagree, naming the path, and merges nothing', async () => {
    const calls: string[][] = [];
    const ctx = shapeCtx('disagree', calls);
    ctx.refs.listBlobs = async () => ({ ok: false, why: 'failed', reason: 'ls-tree failed' });
    const err = await perform(ctx, { dryRun: false, spike: false, who: 'jwloka', slug: SLUG }, () => {}, () => {})
      .then(() => undefined, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message)).toContain(`${HEAD}:${PANEL}`);
    expect(String((err as Error).message)).toContain('a failed read is not an absent juror');
    expect(calls.some((args) => args[0] === 'pr-merge')).toBe(false);
  });
});
