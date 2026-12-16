import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ALL_GATES, changesetGate, gateFailures, planAnnotatedGate } from '@plot-pm/domain/rules/gates';
import { MAX_ATTEMPTS } from '@plot-pm/domain/rules/supervision';

import {
  readTick,
  gatesFor,
  fileOrNull,
  changesetsIn,
  worldFrom,
  type SupervisorWorld,
} from '../../src/shared/supervisor.ts';
import {
  tick,
  tickLine,
  TICK_INTERVAL_MS,
  TICK_COST_MS,
  type EscalationWorld,
  type SliceIdleReader,
  type TickReport,
  type UnblockWorld,
  applyUnblockDecisions,
  unblockApplier,
  unblockLines,
  type UnblockPorts,
} from '../../src/server/entry/registryd.ts';
import type { UnblockWrite } from '@plot-pm/domain/workflows/decision';
import type { QueueWorld } from '../../src/shared/queue-reading.ts';
import type { AgentEntry } from '../../src/shared/registry.ts';
import { markerReading, type MarkerReading } from '../../src/shared/worker-question.ts';
import { escalationMemory, readEscalations, recordedRungsFor } from '../../src/shared/escalations.ts';
import { notifyEscalations, queueWorldForRepo } from '../../src/server/entry/registryd-main.ts';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';
import { answered, PR_INDEX_VERSION } from '@plot-pm/domain';
import { parseQuestionEscalation } from '@plot-pm/domain/rules/question-escalation';
import { treesGit } from '@plot-pm/domain/adapters';
import { deskFs } from '@plot-pm/domain/adapters/desk/desk-fs';
import type { Notifier } from '@plot-pm/domain/ports/notifier';

const OPEN = '<!' + '--';
const CLOSE = '--' + '>';

const GOOD_CHANGESET = [
  '---',
  "'plot': patch",
  '---',
  '',
  'The registry supervises its agents on a tick it re-reads each time.',
  '',
  OPEN,
  'bumps:',
  '  skills:',
  '    plot: patch',
  CLOSE,
  '',
].join('\n');

/** One registry manifest, in the shape `plot-dispatch.sh` writes it. */
const manifest = (over: Partial<AgentEntry> = {}): AgentEntry =>
  ({
    session: 'a1b2c3',
    resumeId: 'a1b2c3',
    identity: 'manifest',
    branch: 'feature/one',
    worktree: '/estate/.worktrees/feature-one',
    command: 'plot-worker-loop.sh',
    startedAt: '2026-09-04T10:00:00Z',
    pid: '4242',
    previousPid: '',
    relaunches: 0,
    attempts: 0,
    state: 'none',
    ...over,
  }) as AgentEntry;

/**
 * A world in which everything finished. Each test names the one answer it
 * changes, so what drives a verdict is visible in the test.
 */
const world = (over: Partial<SupervisorWorld> = {}): SupervisorWorld => ({
  workerAlive: async () => false,
  merge: async () => 'merged',
  dirtyPath: async () => '',
  blockedMarker: async () => '',
  changesets: async () => [{ path: '.changeset/tidy.md', text: GOOD_CHANGESET }],
  workspacePackages: async () => ['plot', '@plot-pm/board', '@plot-pm/domain'],
  usesChangesets: async () => 'uses' as const,
  planLine: async () => ({ prs: [692], deferred: false, deferredReason: '' }),
  madeProgress: async () => true,
  headroom: async () => 'clear',
  deskFile: () =>
    JSON.stringify({ branch: 'feature/one', status: 'ok', artifacts: [], pr: 692, summary: 'x' }),
  transcriptFound: () => true,
  ...over,
});

describe('the tick reads the registry and decides', () => {
  it('decides nothing over an empty registry', async () => {
    const report = await tick({ registry: async () => [], world: world() });
    expect(report.agents).toBe(0);
    expect(report.decision.writes).toEqual([]);
  });

  it('reaps an agent that declared ok over a desk that passes every gate', async () => {
    const report = await tick({ registry: async () => [manifest()], world: world() });
    expect(report.decision.detail.reaping).toEqual(['feature/one']);
  });

  it('leaves an agent whose worker is alive', async () => {
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
    });
    expect(report.decision.detail.left).toEqual(['feature/one']);
    expect(report.decision.writes).toEqual([]);
  });

  it('corrects an agent that left no declaration', async () => {
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ deskFile: () => null }),
    });
    expect(report.decision.detail.correcting).toEqual(['feature/one']);
  });

  it('marks a spent agent for a person', async () => {
    const report = await tick({
      registry: async () => [manifest({ attempts: MAX_ATTEMPTS })],
      world: world({ deskFile: () => null }),
    });
    expect(report.decision.detail.needingAPerson).toEqual(['feature/one']);
  });
});

describe('the tick carries the worktrees it read', () => {
  const desk = {
    path: '/estate/.worktrees/feature-two',
    branch: 'feature/two',
    isMain: false,
    prunable: false,
    planNamed: true,
    plan: '2026-10-05-a-plan',
    dirtyCount: 0,
  };

  it('names each worktree with whether a manifest names it, for the fresh-agent step', async () => {
    const report = await tick({
      registry: async () => [manifest()],
      world: world({
        trees: async () => [desk, { ...desk, path: '/estate/.worktrees/feature-one', branch: 'feature/one' }],
      }),
    });
    expect(report.trees?.map((t) => [t.branch, t.registered, t.plan])).toEqual([
      ['feature/two', false, '2026-10-05-a-plan'],
      ['feature/one', true, '2026-10-05-a-plan'],
    ]);
  });

  it('carries no trees where the world reads none', async () => {
    const report = await tick({ registry: async () => [], world: world() });
    expect(report.trees).toBeUndefined();
  });
});

describe('the tick reads attempts, not relaunches', () => {
  /**
   * THE DEFECT THE PLAN NAMES, asserted where the manifest is read rather than
   * where the rule decides: a manifest carrying nine operator restarts and zero
   * supervisor attempts must still have its full automatic budget.
   */
  it('a manifest with nine manual restarts still gets corrected', async () => {
    const report = await tick({
      registry: async () => [manifest({ relaunches: 9, attempts: 0 })],
      world: world({ deskFile: () => null }),
    });
    expect(report.decision.detail.correcting).toEqual(['feature/one']);
    expect(report.decision.writes[0]).toEqual({
      kind: 'agent-attempt',
      worktree: '/estate/.worktrees/feature-one',
      attempts: 1,
    });
  });

  it('a manifest with no manual restarts and a spent budget stops', async () => {
    const report = await tick({
      registry: async () => [manifest({ relaunches: 0, attempts: MAX_ATTEMPTS })],
      world: world({ deskFile: () => null }),
    });
    expect(report.decision.detail.needingAPerson).toEqual(['feature/one']);
  });
});

describe('the tick holds nothing between calls', () => {
  /**
   * `kill -9` COSTS ONE TICK, PROVEN AT THE DAEMON'S LEVEL. Every tick re-reads
   * the registry and consults no previous one, so running the same tick N times
   * over an unchanged estate produces N identical decisions — there is no
   * counter, no seen-set and no queue to lose.
   */
  const estate = [
    manifest({ branch: 'feature/a', worktree: '/estate/a', session: 'a', resumeId: 'a' }),
    manifest({ branch: 'feature/b', worktree: '/estate/b', session: 'b', resumeId: 'b' }),
  ];

  it('reaches the same decision on every tick', async () => {
    const options = { registry: async () => estate, world: world({ deskFile: () => null }) };
    const first = await tick(options);
    for (let run = 0; run < 3; run += 1) {
      const again = await tick(options);
      expect(again.decision).toEqual(first.decision);
    }
  });

  it('re-reads the registry each tick rather than caching it', async () => {
    // The registry CHANGES between ticks — an agent finishes and its manifest
    // is cleared. A daemon holding the first reading would keep supervising it.
    let entries = [...estate];
    const options = {
      registry: async () => entries,
      world: world({ deskFile: () => null }),
    };
    expect((await tick(options)).decision.detail.correcting).toEqual([
      'feature/a',
      'feature/b',
    ]);
    entries = [estate[0]];
    expect((await tick(options)).decision.detail.correcting).toEqual(['feature/a']);
  });

  it('performs nothing — the decision names writes and makes none', async () => {
    const report = await tick({
      registry: async () => estate,
      world: world({ deskFile: () => null }),
    });
    expect(report.decision.writes.length).toBeGreaterThan(0);
    expect(report.decision.outcome).toBe('decided');
  });
});

describe('the machine is asked once per tick, not once per agent', () => {
  it('takes one headroom sample however many agents would relaunch', async () => {
    let asked = 0;
    await tick({
      registry: async () => [
        manifest({ branch: 'feature/a', worktree: '/estate/a' }),
        manifest({ branch: 'feature/b', worktree: '/estate/b' }),
        manifest({ branch: 'feature/c', worktree: '/estate/c' }),
      ],
      world: world({
        deskFile: () => null,
        headroom: async () => {
          asked += 1;
          return 'clear';
        },
      }),
    });
    expect(asked).toBe(1);
  });

  it('does not ask the machine when no verdict would relaunch', async () => {
    // A TICK THAT STARTS NOTHING MEASURES NOTHING. Five forks per tick bought
    // an answer that a `reap`, a `leave` and a `needs-a-person` never read.
    let asked = 0;
    const countingWorld = (over: Partial<SupervisorWorld>) =>
      world({
        headroom: async () => {
          asked += 1;
          return 'clear';
        },
        ...over,
      });
    await tick({
      registry: async () => [manifest({ branch: 'feature/a', worktree: '/estate/a' })],
      world: countingWorld({}),
    });
    await tick({
      registry: async () => [manifest({ branch: 'feature/a', worktree: '/estate/a' })],
      world: countingWorld({ workerAlive: async () => true }),
    });
    await tick({
      registry: async () => [manifest({ branch: 'feature/a', worktree: '/estate/a', attempts: 2 })],
      world: countingWorld({ deskFile: () => null }),
    });
    await tick({ registry: async () => [], world: countingWorld({}) });
    expect(asked).toBe(0);
  });

  it('asks the machine once for a relaunch verdict, whatever else the tick holds', async () => {
    let asked = 0;
    const report = await tick({
      registry: async () => [
        manifest({ branch: 'feature/a', worktree: '/estate/a' }),
        manifest({ branch: 'feature/b', worktree: '/estate/b' }),
      ],
      world: world({
        deskFile: (worktree) =>
          worktree === '/estate/a'
            ? null
            : JSON.stringify({ branch: 'feature/b', status: 'ok', artifacts: [], pr: 692, summary: 'x' }),
        headroom: async () => {
          asked += 1;
          return 'starved';
        },
      }),
    });
    expect(asked).toBe(1);
    expect(report.decision.detail.deferred).toEqual(['feature/a']);
    expect(report.decision.detail.reaping).toEqual(['feature/b']);
  });

  it('gives every agent in one tick the same headroom', async () => {
    const report = await tick({
      registry: async () => [
        manifest({ branch: 'feature/a', worktree: '/estate/a' }),
        manifest({ branch: 'feature/b', worktree: '/estate/b' }),
      ],
      world: world({ deskFile: () => null, headroom: async () => 'starved' }),
    });
    expect(report.decision.detail.deferred).toEqual(['feature/a', 'feature/b']);
  });
});

describe('readTick joins the readings the rule needs', () => {
  it('carries the manifest’s resume handle and attempt count through', async () => {
    const readings = await readTick(
      [manifest({ resumeId: 'session-9', attempts: 1 })],
      world(),
    );
    expect(readings.agents[0].resume).toEqual({ resumeId: 'session-9', transcriptFound: true });
    expect(readings.agents[0].attempts).toBe(1);
  });

  it('reports no transcript for a manifest that records no handle', async () => {
    // A MANIFEST WITH NO HANDLE IS NEVER ASKED ABOUT A TRANSCRIPT. Looking one
    // up for an empty id would join on `.jsonl` and could match anything.
    let asked = false;
    const readings = await readTick([manifest({ resumeId: '' })], world({
      transcriptFound: () => {
        asked = true;
        return true;
      },
    }));
    expect(asked).toBe(false);
    expect(readings.agents[0].resume.transcriptFound).toBe(false);
  });

  it('reads the desk’s declaration', async () => {
    const readings = await readTick([manifest()], world());
    expect(readings.agents[0].declaration.read).toBe('declared');
  });

  it('reads an absent declaration as absent, not as unreadable', async () => {
    const readings = await readTick([manifest()], world({ deskFile: () => null }));
    expect(readings.agents[0].declaration.read).toBe('absent');
  });

  it('reads bytes that do not parse as unreadable', async () => {
    const readings = await readTick([manifest()], world({ deskFile: () => 'not json' }));
    expect(readings.agents[0].declaration.read).toBe('unreadable');
  });
});

describe('the annotation gate is dropped where its reading is unavailable', () => {
  /**
   * `PlanRecordBranch` carries `deferred`, `deferredReason` and `claimed` and
   * NO PR numbers, and `plot-plan-meta.sh` emits the PRs a plan annotates as one
   * array for the whole plan. So a line reading `— did the thing → #692` cannot
   * be told from one reading `— did the thing`.
   *
   * Running the gate on that reading fails every correctly annotated branch.
   */
  it('runs all five when the line’s PRs were read', () => {
    expect(gatesFor({ prs: [692], deferred: false, deferredReason: '' }, 'uses')).toEqual(ALL_GATES);
  });

  it('drops the annotation gate when no plan names the branch', () => {
    expect(gatesFor(null, 'uses')).not.toContain(planAnnotatedGate);
    expect(gatesFor(null, 'uses')).toHaveLength(ALL_GATES.length - 1);
  });

  it('drops it when the line carries no PR numbers', () => {
    expect(gatesFor({ prs: [], deferred: false, deferredReason: '' }, 'uses')).not.toContain(
      planAnnotatedGate,
    );
  });

  it('does not correct an otherwise finished agent for a line it could not read', async () => {
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ planLine: async () => null }),
    });
    expect(report.decision.detail.reaping).toEqual(['feature/one']);
  });
});

describe('the changeset gate runs only where the default branch holds the Changesets config', () => {
  const line = { prs: [692], deferred: false, deferredReason: '' };

  it('runs all five on a uses reading, and drops the changeset gate on none and on unknown', () => {
    expect(gatesFor(line, 'uses')).toEqual(ALL_GATES);
    expect(gatesFor(line, 'none')).toEqual(ALL_GATES.filter((gate) => gate !== changesetGate));
    expect(gatesFor(line, 'unknown')).toEqual(ALL_GATES.filter((gate) => gate !== changesetGate));
    expect(gatesFor(null, 'none')).toEqual(ALL_GATES.filter((gate) => gate !== changesetGate && gate !== planAnnotatedGate));
  });

  it('reads the Changesets answer once per tick and filters the gate from every agent on none', async () => {
    let asked = 0;
    const readings = await readTick(
      [manifest(), manifest({ branch: 'feature/two', worktree: '/estate/.worktrees/feature-two' })],
      world({
        changesets: async () => [],
        usesChangesets: async () => {
          asked += 1;
          return 'none';
        },
      }),
    );
    expect(asked).toBe(1);
    for (const agent of readings.agents) {
      expect(agent.gates).not.toContain(changesetGate);
      expect(gateFailures(agent.desk, agent.gates)).toEqual([]);
    }
  });

  it('reaps a desk with no changeset in a repository without Changesets, and corrects it in one with them', async () => {
    const none = await tick({
      registry: async () => [manifest()],
      world: world({ changesets: async () => [], usesChangesets: async () => 'none' as const }),
    });
    expect(none.decision.detail.reaping).toEqual(['feature/one']);
    const uses = await tick({
      registry: async () => [manifest()],
      world: world({ changesets: async () => [], usesChangesets: async () => 'uses' as const }),
    });
    expect(uses.decision.detail.correcting).toEqual(['feature/one']);
  });
});

describe('reading one desk from disk', () => {
  it('tells an absent file from an empty one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-supervisor-'));
    try {
      expect(fileOrNull(join(dir, 'nothing.json'))).toBeNull();
      writeFileSync(join(dir, 'empty.json'), '');
      expect(fileOrNull(join(dir, 'empty.json'))).toBe('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads a directory as absent rather than throwing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-supervisor-'));
    try {
      expect(fileOrNull(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads a desk’s changesets and skips Changesets’ own furniture', async () => {
    const desk = mkdtempSync(join(tmpdir(), 'plot-desk-'));
    try {
      mkdirSync(join(desk, '.changeset'));
      writeFileSync(join(desk, '.changeset', 'tidy-moons.md'), GOOD_CHANGESET);
      writeFileSync(join(desk, '.changeset', 'README.md'), '# not a changeset');
      writeFileSync(join(desk, '.changeset', 'config.json'), '{}');
      const files = await changesetsIn(desk);
      expect(files.map((f) => f.path)).toEqual(['.changeset/tidy-moons.md']);
      expect(files[0].text).toBe(GOOD_CHANGESET);
    } finally {
      rmSync(desk, { recursive: true, force: true });
    }
  });

  it('reads a desk with no .changeset directory as having none', async () => {
    const desk = mkdtempSync(join(tmpdir(), 'plot-desk-'));
    try {
      expect(await changesetsIn(desk)).toEqual([]);
    } finally {
      rmSync(desk, { recursive: true, force: true });
    }
  });
});

describe('the world joins what the ports answer', () => {
  const options = {
    repoRoot: '/estate',
    isAlive: async (pid: number) => pid === 4242,
    prMerged: async () => 'merged' as const,
    dirtyPaths: async () => ['src/half.ts', 'src/other.ts'],
    markers: async () => ['PLOT-BLOCKED.md'],
    planLine: async () => null,
    workspacePackages: async () => ['plot'],
    usesChangesets: async () => 'uses' as const,
    madeProgress: async () => true,
    spawnCostMs: async () => 4,
    recordedPid: () => 4242,
  };

  it('reads a desk with no recorded pid as having no live worker', async () => {
    // A READING RATHER THAN A GUESS: the wrapper stamps the pid file the moment
    // it learns its own child, so its absence means nothing was started here.
    const built = worldFrom({ ...options, recordedPid: () => null });
    expect(await built.workerAlive('/estate/a')).toBe(false);
  });

  it('asks the process port about a recorded pid', async () => {
    const built = worldFrom(options);
    expect(await built.workerAlive('/estate/a')).toBe(true);
    expect(await worldFrom({ ...options, recordedPid: () => 9 }).workerAlive('/estate/a')).toBe(
      false,
    );
  });

  it('takes the first dirty path, which is what the failure quotes', async () => {
    expect(await worldFrom(options).dirtyPath('/estate/a')).toBe('src/half.ts');
  });

  it('reads a clean desk as an empty path rather than undefined', async () => {
    const built = worldFrom({ ...options, dirtyPaths: async () => [] });
    expect(await built.dirtyPath('/estate/a')).toBe('');
  });

  it('names the blocked marker rather than flagging it', async () => {
    expect(await worldFrom(options).blockedMarker('/estate/a')).toBe('PLOT-BLOCKED.md');
    const none = worldFrom({ ...options, markers: async () => [] });
    expect(await none.blockedMarker('/estate/a')).toBe('');
  });

  it('derives headroom from the spawn cost rather than taking a verdict', async () => {
    expect(await worldFrom(options).headroom()).toBe('clear');
    expect(await worldFrom({ ...options, spawnCostMs: async () => 80 }).headroom()).toBe(
      'starved',
    );
    expect(await worldFrom({ ...options, spawnCostMs: async () => null }).headroom()).toBe(
      'unmeasured',
    );
  });

  it('passes the branch and merge answers straight through', async () => {
    const built = worldFrom(options);
    expect(await built.merge('feature/one')).toBe('merged');
    expect(await built.workspacePackages()).toEqual(['plot']);
    expect(await built.planLine('feature/one')).toBeNull();
    expect(await built.madeProgress('/estate/a', 'feature/one')).toBe(true);
  });

  it('reads a desk file through the same absent/empty distinction', async () => {
    const desk = mkdtempSync(join(tmpdir(), 'plot-desk-'));
    try {
      const built = worldFrom(options);
      expect(built.deskFile(desk, 'nothing.json')).toBeNull();
      writeFileSync(join(desk, 'there.json'), '{}');
      expect(built.deskFile(desk, 'there.json')).toBe('{}');
      expect(await built.changesets(desk)).toEqual([]);
    } finally {
      rmSync(desk, { recursive: true, force: true });
    }
  });

  it('reports no transcript for a session nothing wrote one for', () => {
    const built = worldFrom({ ...options, home: '/estate/nowhere' });
    expect(built.transcriptFound('/estate/a', 'no-such-session')).toBe(false);
  });
});

describe('the tick reports itself in one line', () => {
  it('names the counts a person scans for', async () => {
    const report = await tick({
      registry: async () => [
        manifest({ branch: 'feature/a', worktree: '/estate/a' }),
        manifest({ branch: 'feature/b', worktree: '/estate/b' }),
      ],
      world: world({ deskFile: () => null }),
      now: (() => {
        let t = 1_000;
        return () => (t += 250);
      })(),
    });
    expect(tickLine(report)).toBe(
      'plot-fleetd tick agents=2 left=0 reap=0 correct=2 person=0 defer=0 cost=250ms',
    );
  });

  it('reports a quiet tick as zeros rather than as silence', async () => {
    const report = await tick({ registry: async () => [], world: world(), now: () => 0 });
    expect(tickLine(report)).toBe(
      'plot-fleetd tick agents=0 left=0 reap=0 correct=0 person=0 defer=0 cost=0ms',
    );
  });
});

describe('the interval was measured before it was chosen', () => {
  it('is longer than the fleet scan’s cadence, which it must not approach', () => {
    // The scan is 18.3 s against the board's 5 s poll. The tick's own cost is
    // under a second, so the interval is set by what it competes with rather
    // than by what it costs.
    expect(TICK_INTERVAL_MS).toBeGreaterThan(18_300);
  });

  it('is more than an order of magnitude above the measured tick cost', () => {
    expect(TICK_INTERVAL_MS / TICK_COST_MS).toBeGreaterThan(10);
  });

  it('is far below the Worker bound it exists to catch the end of', () => {
    expect(TICK_INTERVAL_MS).toBeLessThan(8 * 60 * 60 * 1000);
  });
});

describe('a tick that cannot complete', () => {
  /**
   * THE FAILURE THIS SLICE EXISTS FOR. Every reading is a call to a machine
   * that can refuse — a registry directory removed mid-pass, a git that will
   * not fork, a host adapter that rejects rather than answering `!ok`. Before
   * this, any one of them escaped `tick` and ended the daemon's loop, so an OS
   * supervisor's restart was the only recovery from a reading that would have
   * succeeded a minute later.
   */
  it('reports the reason rather than throwing', async () => {
    const report = await tick({
      registry: async () => {
        throw new Error('EACCES: permission denied, scandir .plot/agents');
      },
      world: world(),
    });
    expect(report.incomplete).toBe('EACCES: permission denied, scandir .plot/agents');
  });

  it('reports a reading that failed after the registry was read', async () => {
    const report = await tick({
      registry: async () => [manifest()],
      world: world({
        merge: async () => {
          throw new Error('spawn gh ENOMEM');
        },
      }),
    });
    expect(report.incomplete).toBe('spawn gh ENOMEM');
  });

  it('decides nothing rather than deciding partly', async () => {
    // A TRUNCATED DECISION WOULD BE A LIE. Verdicts reached before the failure
    // rest on readings the tick never finished taking, and a performer applying
    // them would act on half an estate.
    const report = await tick({
      registry: async () => [manifest({ branch: 'feature/a', worktree: '/estate/a' })],
      world: world({
        deskFile: () => null,
        madeProgress: async () => {
          throw new Error('git rev-list failed');
        },
      }),
    });
    expect(report.decision.writes).toEqual([]);
    expect(report.decision.detail.agents).toEqual([]);
    expect(report.decision.detail.correcting).toEqual([]);
  });

  it('reports no agents rather than a count no verdict was reached about', async () => {
    // Two agents were read and neither was judged. Reporting `agents=2` would
    // read exactly like a tick that decided to leave both alone.
    const report = await tick({
      registry: async () => [
        manifest({ branch: 'feature/a', worktree: '/estate/a' }),
        manifest({ branch: 'feature/b', worktree: '/estate/b' }),
      ],
      world: world({
        deskFile: () => null,
        headroom: async () => {
          throw new Error('sysctl unavailable');
        },
      }),
    });
    expect(report.agents).toBe(0);
  });

  it('names a rejection that carried no Error', async () => {
    const report = await tick({
      registry: async () => Promise.reject('the adapter rejected with a string'),
      world: world(),
    });
    expect(report.incomplete).toBe('the adapter rejected with a string');
  });

  it('never reports an empty reason, so a log line always says something', async () => {
    const report = await tick({
      registry: async () => {
        throw new Error('');
      },
      world: world(),
    });
    expect(report.incomplete).not.toBe('');
  });

  it('keeps the reason to one line, because the log is one line', async () => {
    const error = new Error('git failed\n  at readTick\n  at tick');
    const report = await tick({ registry: async () => Promise.reject(error), world: world() });
    expect(report.incomplete).toBe('git failed');
  });

  it('still times the tick it could not take', async () => {
    let clock = 1_000;
    const report = await tick({
      registry: async () => {
        clock += 812;
        throw new Error('spawn git ENOMEM');
      },
      world: world(),
      now: () => clock,
    });
    expect(report.costMs).toBe(812);
  });

  it('says so in its own line rather than in a line of zeros', async () => {
    // A tick that decided nothing and a tick that could not decide have
    // identical counts and mean opposite things: one is a quiet estate, the
    // other is a supervisor that is not supervising.
    const report = await tick({
      registry: async () => Promise.reject(new Error('spawn git ENOMEM')),
      world: world(),
      now: () => 0,
    });
    expect(tickLine(report)).toBe(
      'plot-fleetd tick incomplete reason="spawn git ENOMEM" cost=0ms next=re-reads',
    );
  });
});

describe('the next tick re-reads and continues', () => {
  /**
   * THE RECOVERY, AND THERE IS NO OTHER ONE. The daemon persists nothing
   * between ticks, so a tick that failed leaves nothing to resume: the next one
   * re-reads the registry and the desks from disk, exactly as it does after a
   * `kill -9`. That is what makes the OS supervisor sufficient and a journal
   * unnecessary.
   */
  it('decides normally on the tick after one that could not complete', async () => {
    let fail = true;
    const options = {
      registry: async () => {
        if (fail) throw new Error('spawn git ENOMEM');
        return [manifest()];
      },
      world: world({ deskFile: () => null }),
    };

    const failed = await tick(options);
    expect(failed.incomplete).toBe('spawn git ENOMEM');

    fail = false;
    const recovered = await tick(options);
    expect(recovered.incomplete).toBe('');
    expect(recovered.decision.detail.correcting).toEqual(['feature/one']);
  });

  it('reaches the decision it would have reached had the failure never happened', async () => {
    // THE STATELESSNESS CLAIM, ASSERTED ACROSS A FAILURE. A daemon that carried
    // anything forward from a failed tick — a retry counter, a skip-set, a
    // partial decision — would make these two decisions differ.
    const registry = async () => [
      manifest({ branch: 'feature/a', worktree: '/estate/a', session: 'a', resumeId: 'a' }),
      manifest({ branch: 'feature/b', worktree: '/estate/b', session: 'b', resumeId: 'b' }),
    ];
    const clean = { registry, world: world({ deskFile: () => null }) };
    const undisturbed = await tick(clean);

    let fail = true;
    const disturbed = {
      registry,
      world: world({
        deskFile: () => null,
        merge: async () => {
          if (fail) throw new Error('spawn gh ENOMEM');
          return 'merged' as const;
        },
      }),
    };
    expect((await tick(disturbed)).incomplete).not.toBe('');
    fail = false;
    expect((await tick(disturbed)).decision).toEqual(undisturbed.decision);
  });

  it('picks up an estate that changed while the tick was failing', async () => {
    // The failure is not a pause: the registry is re-read, so an agent
    // registered during the failed tick is supervised by the next one.
    let entries = [manifest({ branch: 'feature/a', worktree: '/estate/a' })];
    let fail = true;
    const options = {
      registry: async () => {
        if (fail) throw new Error('scandir failed');
        return entries;
      },
      world: world({ deskFile: () => null }),
    };
    await tick(options);
    entries = [
      ...entries,
      manifest({ branch: 'feature/b', worktree: '/estate/b', session: 'b', resumeId: 'b' }),
    ];
    fail = false;
    expect((await tick(options)).decision.detail.correcting).toEqual([
      'feature/a',
      'feature/b',
    ]);
  });

  it('writes no state — a failed tick and a fresh process are the same input', async () => {
    // A DAEMON THAT KEPT A JOURNAL WOULD NEED IT HERE, and this is what says it
    // does not: `tick` is handed the same readings by a caller that just failed
    // and by one that has never run, and answers identically.
    const registry = async () => [manifest()];
    const worldValue = world({ deskFile: () => null });

    const afterFailure = { registry, world: worldValue };
    await tick({
      registry: async () => Promise.reject(new Error('spawn git ENOMEM')),
      world: worldValue,
    });
    const continued = await tick(afterFailure);

    const freshProcess = await tick({ registry, world: world({ deskFile: () => null }) });
    expect(continued.decision).toEqual(freshProcess.decision);
  });
});


describe('a tick starts agents when queued > running', () => {
  /**
   * A queue world holding one plan with one unclaimed, briefed branch.
   *
   * NO REPOSITORY AND NO PROCESS TABLE. Every member is a reading the fleet
   * scan and the brief gate already take, so the whole hand-over half is
   * reachable from plain records.
   */
  const queueWorld = (over: Partial<QueueWorld> = {}): QueueWorld => ({
    plans: async () => [
      {
        file: 'docs/plans/2026-09-05-a-plan.md',
        // LOWERCASE, as `plot-plan-meta.sh` normalises it and `sliceVerdicts`
        // reads it. `Approved` is what the file says; this is what the parser
        // emits, and the rule tests the parser's spelling.
        phase: 'approved',
        slices: [{ name: 'A named slice', branches: [{ branch: 'feature/waiting', deferred: false, waitsOn: [] }] }],
      } as never,
    ],
    claimedBranches: async () => new Set<string>(),
    mergedBranches: async () => ({ merged: new Set<string>(), whole: true, kind: null, failed: false }),
    // ASKED ONLY WHERE THE LISTING WAS NOT WHOLE, which is why this fixture
    // carried neither until a refusal was tested here: every listing above was
    // whole, and `landedWithoutListing` was never reached.
    prIndexRows: async () => [],
    viewLanded: async () => 'unknown',
    briefPresent: async () => true,
    sliceHasMerged: async () => false,
    subjectProven: async () => null,
    queuedHasLanded: async () => 'not-landed',
    workerAlive: async () => true,
    blocked: async () => false,
    refused: async () => false,
    remoteHead: async () => 'absent',
    commitSubjects: async () => ({ ok: true, value: [] }),
    now: () => 0,
    defaultBranch: async () => 'main',
    ...over,
  });

  const cap = (size: number) => async () => ({
    size,
    headroom: 'clear' as const,
    spawnCostMs: 1,
    desks: ['', '', ''],
  });

  it('names a start for a slice nothing could take', async () => {
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld(),
      fleet: cap(3),
    });

    expect(report.handOver?.detail.held).toEqual([
      { branch: 'feature/waiting', hold: 'no-free-agent', waitsOn: [], waitHeld: '', assignedTo: '' },
    ]);
    expect(report.handOver?.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(3);
  });

  it('starts nothing and reports `null` when nobody asked it to scale', async () => {
    // NULL IS *NOBODY ASKED*, NOT *THE FLEET WAS THE RIGHT SIZE*. A daemon
    // running without `--start-agents` must not claim it measured a fleet it
    // was never allowed to grow.
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld(),
    });

    expect(report.handOver?.detail.scaling).toBeNull();
    expect(report.handOver?.writes.some((w) => w.kind === 'worker-start')).toBe(false);
  });

  it('omits `started=` from the line when nobody asked, rather than printing a zero', async () => {
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({ plans: async () => [] }),
      now: () => 0,
    });
    expect(tickLine(report)).not.toContain('started=');
  });

  it('prints `started=` when it was asked, including a zero it measured', async () => {
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld(),
      fleet: cap(0),
      now: () => 0,
    });
    expect(tickLine(report)).toContain('started=0');
  });

  it('does not ask for the cap when the queue holds no startable slice', async () => {
    // A TICK THAT STARTS NOTHING MEASURES NOTHING. The cap carries the
    // machine's five forks, and with no slice waiting for an agent the answer
    // is always zero starts. The line omits `started=` as for a tick nobody
    // asked to scale.
    let asked = 0;
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({ plans: async () => [] }),
      fleet: async () => {
        asked += 1;
        return cap(3)();
      },
      now: () => 0,
    });
    expect(asked).toBe(0);
    expect(report.handOver?.detail.scaling).toBeNull();
    expect(tickLine(report)).not.toContain('started=');
  });

  it('asks for the cap once when the queue holds a startable slice', async () => {
    let asked = 0;
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld(),
      fleet: async () => {
        asked += 1;
        return cap(3)();
      },
    });
    expect(asked).toBe(1);
    expect(report.handOver?.writes.filter((w) => w.kind === 'worker-start')).toHaveLength(3);
  });

  it('does not ask for the cap when every queued slice is held on something else', async () => {
    let asked = 0;
    await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({ briefPresent: async () => false }),
      fleet: async () => {
        asked += 1;
        return cap(3)();
      },
    });
    expect(asked).toBe(0);
  });

  it('offers nothing for a branch the host says merged, and starts nobody to take it', async () => {
    // THE DEFECT, THROUGH THE TICK THAT FOUND IT. Measured 2026-09-05: the
    // first supervisor tick that ever matched decided three hand-overs, and
    // two were branches merged an hour earlier. The ref reading could not see
    // it — merging deletes the ref, so a finished branch reads exactly like one
    // nobody has started.
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({ queuedHasLanded: async () => 'landed' }),
      fleet: cap(3),
    });

    expect(report.handOver?.detail.assignments).toEqual([]);
    expect(report.handOver?.detail.held).toEqual([
      { branch: 'feature/waiting', hold: 'already-merged', waitsOn: [], waitHeld: '', assignedTo: '' },
    ]);
    expect(report.handOver?.writes.some((w) => w.kind === 'worker-start')).toBe(false);
  });

  it('offers nothing when the host could not be asked, and names the reading that failed', async () => {
    // SILENCE HOLDS THE SLICE. The reaper reads an unreachable host as *not
    // merged* and keeps a checkout; here the same word would hand finished
    // work to a free agent, so the direction inverts.
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({ queuedHasLanded: async () => 'unknown' }),
      fleet: cap(3),
    });

    expect(report.handOver?.detail.assignments).toEqual([]);
    expect(report.handOver?.detail.held).toEqual([
      { branch: 'feature/waiting', hold: 'merge-unknown', waitsOn: [], waitHeld: '', assignedTo: '' },
    ]);
  });

  it('asks the host only about a slice it could otherwise hand over', async () => {
    // THE HOST IS THE ONE READING WITH A RATE LIMIT BEHIND IT, and this estate
    // carried 454 queued slices on the tick that found the defect. A slice
    // already held by a missing brief cannot be handed over whatever the host
    // says, so asking would spend the budget on an answer nothing reads.
    const asked: string[] = [];
    await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({
        briefPresent: async () => false,
        queuedHasLanded: async (branch) => {
          asked.push(branch);
          return 'not-landed';
        },
      }),
    });
    expect(asked).toEqual([]);
  });

  it('writes nothing between ticks — the same estate twice reaches the same decision', async () => {
    // THE STATELESSNESS IS THE TICK'S OWN CONTRACT, and scaling must not be the
    // thing that breaks it. The count comes from the queue and the fleet as
    // each pass measures them, so a daemon SIGKILLed between deciding and
    // starting repeats the reading rather than resuming a target.
    const options = {
      registry: async () => [],
      world: world(),
      queue: queueWorld(),
      fleet: cap(3),
      now: () => 0,
    };
    const first = await tick(options);
    const second = await tick(options);
    expect(second.handOver?.detail.scaling).toEqual(first.handOver?.detail.scaling);
    expect(second.handOver?.writes).toEqual(first.handOver?.writes);
  });
});

describe('a tick says which hold refused each slice', () => {
  /**
   * THE MEASUREMENT THIS EXISTS FOR — 2026-09-06. The supervisor reported
   * `handed=0 queued=480 idle=8` against four briefed slices and eight free
   * agents, and the line gave no way to tell *nothing was ready* from
   * *something is wrong*. The reason was computed by `whyNotReady`, carried
   * per branch by `matchQueue`, and discarded when the tick counted the
   * entries. Nothing needed computing; only printing.
   */
  const queueWorld = (over: Partial<QueueWorld> = {}): QueueWorld => ({
    plans: async () => [
      {
        file: 'docs/plans/2026-09-05-a-plan.md',
        phase: 'approved',
        slices: [{ name: 'A named slice', branches: [{ branch: 'feature/waiting', deferred: false, waitsOn: [] }] }],
      } as never,
    ],
    claimedBranches: async () => new Set<string>(),
    mergedBranches: async () => ({ merged: new Set<string>(), whole: true, kind: null, failed: false }),
    // ASKED ONLY WHERE THE LISTING WAS NOT WHOLE, which is why this fixture
    // carried neither until a refusal was tested here: every listing above was
    // whole, so `landedWithoutListing` was never reached.
    prIndexRows: async () => [],
    viewLanded: async () => 'unknown',
    briefPresent: async () => true,
    sliceHasMerged: async () => false,
    subjectProven: async () => null,
    queuedHasLanded: async () => 'not-landed',
    workerAlive: async () => true,
    blocked: async () => false,
    refused: async () => false,
    remoteHead: async () => 'absent',
    commitSubjects: async () => ({ ok: true, value: [] }),
    now: () => 0,
    defaultBranch: async () => 'main',
    ...over,
  });

  it('counts the hold that fired and reports the others as zero', async () => {
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({ briefPresent: async () => false }),
      now: () => 0,
    });

    const line = tickLine(report);
    expect(line).toContain('no-brief=1');
    // THE ZEROES ARE THE POINT. Without them a reader cannot tell a hold that
    // did not fire from one this build does not have.
    expect(line).toContain('not-claimable=0');
    expect(line).toContain('already-merged=0');
    expect(line).toContain('merge-unknown=0');
    expect(line).toContain('default-branch-red=0');
    expect(line).toContain('slice-unnamed=0');
    expect(line).toContain('refused=0');
    expect(line).toContain('prior-unknown=0');
    expect(line).toContain('no-free-agent=0');
  });

  it('counts a slice held behind a red default branch', async () => {
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({ defaultBranchRed: async () => true }),
      now: () => 0,
    });

    expect(tickLine(report)).toContain('default-branch-red=1');
  });

  it('reports a slice an agent refused, by branch and not only by count', async () => {
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({ refused: async () => true }),
      now: () => 0,
    });

    const line = tickLine(report);
    expect(line).toContain('refused=1');
    expect(report.handOver?.detail.held).toEqual([
      { branch: 'feature/waiting', hold: 'refused', waitsOn: [], waitHeld: '', assignedTo: '' },
    ]);
  });

  it('reports a slice its plan left unnamed, and names the branch rather than only counting', async () => {
    // THE SURFACE THE WORD REACHES AN OPERATOR THROUGH. No client file and no
    // board payload field names a queue hold — measured on `origin/main` — and
    // the plan adds none, so the supervisor's tick line is where the hold is
    // read. A count alone would not say WHICH branch is owed a heading, and the
    // branch is the whole of the repair.
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({
        plans: async () => [
          {
            file: 'docs/plans/2026-10-02-an-unnamed-slice.md',
            phase: 'approved',
            slices: [{ name: '', branches: [{ branch: 'feature/waiting', deferred: false, waitsOn: [] }] }],
          } as never,
        ],
      }),
      now: () => 0,
    });

    const line = tickLine(report);
    expect(line).toContain('slice-unnamed=1');
    // AND IT IS NOT MISREPORTED AS A MISSING BRIEF. The brief is present here,
    // and the repair for `no-brief` would not release the slice.
    expect(line).toContain('no-brief=0');
    expect(report.handOver?.detail.held).toEqual([
      { branch: 'feature/waiting', hold: 'slice-unnamed', waitsOn: [], waitHeld: '', assignedTo: '' },
    ]);
  });

  it('calls the count `held`, because the slices were refused and not queued', async () => {
    // `queued=480` READS AS *480 WAITING THEIR TURN* and means *480 nothing
    // would take*. That misreading cost an hour of 2026-09-06 and the whole
    // afternoon's hand-assignment behind it.
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({ briefPresent: async () => false }),
      now: () => 0,
    });

    expect(tickLine(report)).toContain('held=1');
    expect(tickLine(report)).not.toContain('queued=');
  });

  it('says the merged listing answered whole, on a tick that read a queue', async () => {
    // CONSTANT WHERE A QUEUE WAS READ, `whole` INCLUDED. A field that appeared
    // only on a refusal makes its absence ambiguous: an old build and a healthy
    // host print the same line.
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld(),
      now: () => 0,
    });

    expect(tickLine(report)).toContain('merged-set=whole');
  });

  it('names a throttled refusal behind a partial listing', async () => {
    // THE 429 THAT NOTHING NAMED (#1094). The listing ANSWERED and left a
    // refusal, so its rows are real and may be incomplete.
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({
        mergedBranches: async () => ({
          merged: new Set<string>(),
          whole: false,
          kind: 'throttled',
          failed: false,
        }),
      }),
      now: () => 0,
    });

    expect(tickLine(report)).toContain('merged-set=partial(throttled)');
  });

  it('names an hourly plain listing `whole(aged)`, apart from `whole(delta)`', async () => {
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({
        mergedBranches: async () => ({ merged: new Set<string>(), whole: true, kind: 'aged', failed: false }),
      }),
      now: () => 0,
    });

    expect(tickLine(report)).toContain('merged-set=whole(aged)');
  });

  it('names a failed listing `unaskable`, which is not a partial one', async () => {
    // TWO DIFFERENT OUTCOMES AND TWO WORDS. A hardcoded `whole` passes neither
    // of these, and one word for both would report rows that do not exist.
    const report = await tick({
      registry: async () => [],
      world: world(),
      queue: queueWorld({
        mergedBranches: async () => ({
          merged: new Set<string>(),
          whole: false,
          kind: 'failed',
          failed: true,
        }),
      }),
      now: () => 0,
    });

    expect(tickLine(report)).toContain('merged-set=unaskable(failed)');
  });

  it('prints no hold counts on a tick that never read a queue', async () => {
    // THE SAME RULE `handed=` ALREADY FOLLOWS. `no-brief=0` on a tick that read
    // no plans claims the estate has nothing missing a brief, which that tick
    // did not measure.
    const report = await tick({ registry: async () => [], world: world(), now: () => 0 });
    const line = tickLine(report);
    expect(line).not.toContain('held=');
    expect(line).not.toContain('no-brief=');
    // `merged-set=` FOLLOWS THE SAME RULE. A tick that read no queue asked the
    // host for no listing, and `merged-set=whole` would claim an answer nothing
    // requested.
    expect(line).not.toContain('merged-set=');
    expect(line).not.toContain('store=');
    expect(line).not.toContain('since=');
    expect(line).not.toContain('req=');
  });

  describe('the merged-set clause names the read path, the store, the window and the cost', () => {
    // THE REAL `mergedBranches` OVER A FAKE `plot-host.sh`, so the line prints
    // what the read did rather than what a stub said it did.
    const merged = (n: number, head: string) =>
      `{"number":${n},"head":"${head}","state":"MERGED","draft":false,"url":"","mergeCommit":""}`;
    const fakeHost = (backend: string, delta: string, plain: string) => {
      const dir = mkdtempSync(join(tmpdir(), 'registryd-tick-merged-'));
      writeFileSync(join(dir, 'delta.jsonl'), delta);
      writeFileSync(join(dir, 'plain.jsonl'), plain);
      writeFileSync(
        join(dir, 'plot-host.sh'),
        [
          '#!/usr/bin/env bash',
          'case "$1" in',
          `  backend) echo ${backend} ;;`,
          '  pr-list)',
          '    if echo "$*" | grep -q -- --since; then',
          `      cat '${join(dir, 'delta.jsonl')}'`,
          '    else',
          `      cat '${join(dir, 'plain.jsonl')}'`,
          '    fi',
          '    ;;',
          'esac',
        ].join('\n') + '\n',
      );
      chmodSync(join(dir, 'plot-host.sh'), 0o755);
      return dir;
    };
    const storeOf = (over: Record<string, unknown> | null): PrIndexStore => ({
      location: async () => answered(''),
      read: async (connector) =>
        answered(
          over === null
            ? null
            : ({
                v: PR_INDEX_VERSION,
                connector,
                watermark: '2026-12-09T10:01:00Z',
                complete: true,
                at: '2026-12-09T10:01:05Z',
                rows: [],
                ...over,
              } as never),
        ),
      write: async () => answered(undefined),
    });
    /** The tick line of one tick whose queue reads the merged set through `real`. */
    const lineOf = async (real: ReturnType<typeof queueWorldForRepo>) =>
      tickLine(
        await tick({
          registry: async () => [],
          world: world(),
          queue: queueWorld({ mergedBranches: real.mergedBranches }),
          now: () => 0,
        }),
      );
    const NOW = Date.parse('2026-12-10T12:00:00Z');

    it('prints whole(delta), store=complete, the watermark minus the overlap and req=1 for a delta tick', async () => {
      const dir = fakeHost('github', merged(2, 'feature/fresh'), merged(1, 'feature/old'));
      try {
        const real = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, storeOf({}), undefined, undefined, undefined, () => NOW);
        await real.mergedBranches();
        const line = await lineOf(real);
        expect(line).toContain('merged-set=whole(delta)');
        expect(line).toContain('store=complete');
        expect(line).toContain('since=2026-12-09T10:00:00Z');
        expect(line).toContain('req=1');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('prints plain(incomplete) and the plain call\'s count for a store with complete false', async () => {
      const dir = fakeHost('github', '', merged(1, 'feature/old'));
      try {
        const real = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, storeOf({ complete: false }), undefined, undefined, undefined, () => NOW);
        const line = await lineOf(real);
        expect(line).toContain('merged-set=whole(plain(incomplete))');
        expect(line).toContain('store=incomplete');
        expect(line).toContain('req=1');
        expect(line).not.toContain('since=');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('prints plain(no-store) and store=none for a missing store', async () => {
      const dir = fakeHost('github', '', merged(1, 'feature/old'));
      try {
        const real = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, storeOf(null), undefined, undefined, undefined, () => NOW);
        const line = await lineOf(real);
        expect(line).toContain('merged-set=whole(plain(no-store))');
        expect(line).toContain('store=none');
        expect(line).toContain('req=1');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('prints plain(delta-full) and req=2 for a delta answer with exactly limit rows', async () => {
      // BITBUCKET'S LIMIT IS 50, the cause #4099 suspects.
      const fifty = Array.from({ length: 50 }, (_, i) => merged(100 + i, `feature/pr-${i}`)).join('\n') + '\n';
      const dir = fakeHost('bitbucket', fifty, merged(1, 'feature/old'));
      try {
        const real = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, storeOf({}), undefined, undefined, undefined, () => NOW);
        await real.mergedBranches();
        const line = await lineOf(real);
        expect(line).toContain('merged-set=whole(plain(delta-full))');
        expect(line).toContain('store=complete');
        expect(line).toContain('since=2026-12-09T10:00:00Z');
        expect(line).toContain('req=2');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('prints whole(aged) with req=1 for an aged tick', async () => {
      const dir = fakeHost('github', merged(2, 'feature/fresh'), merged(1, 'feature/old'));
      try {
        const real = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, storeOf({}), undefined, undefined, undefined, () => NOW);
        const line = await lineOf(real);
        expect(line).toContain('merged-set=whole(aged)');
        expect(line).toContain('store=complete');
        expect(line).toContain('req=1');
        expect(line).not.toContain('since=');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('prints whole(store) with req=0 and no since for a tick over a store written 30 s ago', async () => {
      const dir = fakeHost('github', merged(2, 'feature/fresh'), merged(1, 'feature/old'));
      try {
        const store = storeOf({ at: new Date(NOW - 30_000).toISOString() });
        const real = queueWorldForRepo(dir, dir, { calls: 0 }, undefined, store, undefined, undefined, undefined, () => NOW, () => 60_000);
        await real.mergedBranches();
        const line = await lineOf(real);
        expect(line).toContain('merged-set=whole(store)');
        expect(line).toContain('store=complete');
        expect(line).toContain('req=0');
        expect(line).not.toContain('since=');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});

describe('a tick reports what the account spends — a-daemon-spends-within-its-means', () => {
  const quiet = async () => tick({ registry: async () => [], world: world(), now: () => 0 });
  const BASE = 'plot-fleetd tick agents=0 left=0 reap=0 correct=0 person=0 defer=0 cost=0ms';

  it('appends the account rate and each loop\'s own rate after every earlier field', async () => {
    const report = { ...(await quiet()), spend: { accountPerHour: 2825.4, perLoop: { tick: 120 } } };
    // THE EARLIER FIELDS KEEP THEIR NAMES AND ORDER, so a tick after this change
    // stays comparable with one before it in `.plot/logs/registryd.log`.
    expect(tickLine(report)).toBe(`${BASE} account=2825/hr tick=120/hr`);
  });

  it('prints an unread record as unread, never as zero', async () => {
    const report = { ...(await quiet()), spend: { accountPerHour: null, perLoop: { tick: 0 } } };
    const line = tickLine(report);
    expect(line).toContain('account=unread');
    expect(line).not.toContain('account=0');
  });

  it('omits the spend fields where nobody read the record', async () => {
    expect(tickLine(await quiet())).toBe(BASE);
    expect(tickLine({ ...(await quiet()), spend: null })).toBe(BASE);
  });

  it('names a saturated account and an unreachable host separately', async () => {
    const queue: QueueWorld = {
      plans: async () => [
        {
          file: 'docs/plans/2026-09-05-a-plan.md',
          phase: 'approved',
          slices: [{ name: 'A named slice', branches: [{ branch: 'feature/waiting', deferred: false, waitsOn: [] }] }],
        } as never,
      ],
      claimedBranches: async () => new Set<string>(),
      mergedBranches: async () => ({ merged: new Set<string>(), whole: true, kind: null, failed: false }),
      prIndexRows: async () => [],
      viewLanded: async () => 'unknown',
      briefPresent: async () => true,
      sliceHasMerged: async () => false,
      // THE HOST WOULD NOT ANSWER — the hold `merge-unknown` names.
      subjectProven: async () => null,
      queuedHasLanded: async () => 'unknown',
      workerAlive: async () => true,
      blocked: async () => false,
      refused: async () => false,
      remoteHead: async () => 'absent',
      commitSubjects: async () => ({ ok: true, value: [] }),
      now: () => 0,
      defaultBranch: async () => 'main',
    };
    const report = await tick({ registry: async () => [], world: world(), queue, now: () => 0 });
    // AND THE ACCOUNT IS SPENDING HARD — the rate `account=` names.
    const line = tickLine({ ...report, spend: { accountPerHour: 2825, perLoop: { tick: 120 } } });
    expect(line).toContain('merge-unknown=1');
    expect(line).toContain('account=2825/hr');
    expect(line).toContain('tick=120/hr');
  });

  it('keeps an incomplete tick on its own line whatever the spend says', async () => {
    const report = await tick({
      registry: async () => Promise.reject(new Error('spawn git ENOMEM')),
      world: world(),
      now: () => 0,
    });
    expect(tickLine({ ...report, spend: { accountPerHour: 2825, perLoop: { tick: 120 } } })).toBe(
      'plot-fleetd tick incomplete reason="spawn git ENOMEM" cost=0ms next=re-reads',
    );
  });

  it('leaves the interval at 60 s: the plan adds no backoff', () => {
    // `a-daemon-spends-within-its-means` measured the supervisor at about 5% of
    // the account's load and chose to REPORT rather than stretch. A later plan
    // that adds backoff changes this value and must re-measure who spends.
    expect(TICK_INTERVAL_MS).toBe(60_000);
  });
});

describe('the tick escalates a desk\'s aged question, for every verdict including leave', () => {
  const AGES = [900_000, 3_600_000, 14_400_000]; // 15m, 1h, 4h

  const escalation = (over: Partial<EscalationWorld> = {}): EscalationWorld => ({
    marker: async () => null,
    ages: async () => AGES,
    recordedRungs: async () => new Set(),
    recordedOutcome: async () => null,
    merged: async () => false,
    ...over,
  });

  const NOW = Date.parse('2026-10-05T14:00:00.000Z');
  const askedMinutesAgo = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();

  it('is a notify write at the first age for a live free loop with a marker — the 2026-10-05 case', async () => {
    // THE LOOP IS ALIVE, which `supervise` reads as `leave`. The marker is
    // read for every verdict, `leave` included.
    const marker: MarkerReading = { firstLine: 'which adapter?', askedAt: askedMinutesAgo(16) };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      escalation: escalation({ marker: async () => marker, now: () => NOW }),
    });
    expect(report.decision.detail.left).toEqual(['feature/one']);
    const notify = report.decision.writes.filter((w) => w.kind === 'notify');
    expect(notify).toEqual([
      expect.objectContaining({
        kind: 'notify',
        worktree: '/estate/.worktrees/feature-one',
        askedAt: marker.askedAt,
        rung: 'notified-1',
      }),
    ]);
  });

  it('jumps to the highest rung reached, with one write, for a marker first seen past several ages', async () => {
    const marker: MarkerReading = { firstLine: 'which adapter?', askedAt: askedMinutesAgo(300) };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      escalation: escalation({ marker: async () => marker, now: () => NOW }),
    });
    const notify = report.decision.writes.filter((w) => w.kind === 'notify');
    expect(notify).toEqual([expect.objectContaining({ rung: 'notified-3' })]);
  });

  it('reports the next rung, 1 ms past its age, as the tick deadline', async () => {
    const marker: MarkerReading = { firstLine: 'which adapter?', askedAt: askedMinutesAgo(16) };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      escalation: escalation({ marker: async () => marker, now: () => NOW }),
      now: () => NOW,
    });
    expect(report.deadline).toEqual({ at: NOW - 16 * 60_000 + 3_600_000 + 1, rule: 'question-escalation' });
  });

  it('reports no rung deadline for a question fleetd is already answering', async () => {
    const marker: MarkerReading = { firstLine: 'which adapter?', askedAt: askedMinutesAgo(16) };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      escalation: escalation({ marker: async () => marker, recordedOutcome: async () => 'started', now: () => NOW }),
      now: () => NOW,
    });
    expect(report.deadline).toBeNull();
  });

  it('reports each agent\'s `Worker bound` from its start as the tick deadline', async () => {
    const startedAt = Date.parse('2026-09-04T10:00:00Z');
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      workerBoundMs: async () => 8 * 3_600_000,
      now: () => startedAt + 3_600_000,
    });
    expect(report.deadline).toEqual({ at: startedAt + 8 * 3_600_000, rule: 'worker-bound' });
  });

  it('writes nothing where `Question escalation` is `none`, whatever the age', async () => {
    const marker: MarkerReading = { firstLine: 'x', askedAt: askedMinutesAgo(300) };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      escalation: escalation({
        marker: async () => marker,
        ages: async () => parseQuestionEscalation('none'),
        now: () => NOW,
      }),
    });
    expect(report.incomplete).toBe('');
    expect(report.decision.writes.filter((w) => w.kind === 'notify')).toEqual([]);
  });

  it('writes nothing for a desk with no marker', async () => {
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      escalation: escalation(),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'notify')).toEqual([]);
  });

  it('writes nothing once the rung is already recorded — the once-per-age rule', async () => {
    const marker: MarkerReading = { firstLine: 'x', askedAt: '2020-01-01T00:00:00.000Z' };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      escalation: escalation({
        marker: async () => marker,
        recordedRungs: async () => new Set(['notified-3']),
      }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'notify')).toEqual([]);
  });

  it('notifies for a marker on a desk no manifest names — the fresh-agent step\'s own markers reach `Notify command`', async () => {
    const ended = {
      path: '/estate/.worktrees/feature-two',
      branch: 'feature/two',
      isMain: false,
      prunable: false,
      planNamed: true,
      plan: '2026-10-05-a-plan',
      dirtyCount: 0,
    };
    const marker: MarkerReading = { firstLine: 'The worker on `feature/two` stopped on a run limit', askedAt: askedMinutesAgo(16) };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true, trees: async () => [ended] }),
      escalation: escalation({
        marker: async (worktree) => (worktree === ended.path ? marker : null),
        now: () => NOW,
      }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'notify')).toEqual([
      expect.objectContaining({ kind: 'notify', worktree: ended.path, askedAt: marker.askedAt, rung: 'notified-1' }),
    ]);
  });

  it('skips a manifest-less desk whose branch already merged, however stale its marker — finding 1 of #1843', async () => {
    const ended = {
      path: '/estate/.worktrees/feature-two',
      branch: 'feature/two',
      isMain: false,
      prunable: false,
      planNamed: true,
      plan: '2026-10-05-a-plan',
      dirtyCount: 0,
    };
    const marker: MarkerReading = { firstLine: 'The worker on `feature/two` stopped on a run limit', askedAt: askedMinutesAgo(300) };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true, trees: async () => [ended] }),
      escalation: escalation({
        marker: async (worktree) => (worktree === ended.path ? marker : null),
        merged: async (branch) => branch === ended.branch,
        now: () => NOW,
      }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'notify')).toEqual([]);
  });

  it('reads a registry desk once, even where the trees name it too', async () => {
    const marker: MarkerReading = { firstLine: 'x', askedAt: askedMinutesAgo(16) };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({
        workerAlive: async () => true,
        trees: async () => [
          { path: '/estate/.worktrees/feature-one', branch: 'feature/one', isMain: false, prunable: false, planNamed: true, plan: 'p', dirtyCount: 0 },
        ],
      }),
      escalation: escalation({ marker: async () => marker, now: () => NOW }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'notify')).toHaveLength(1);
  });

  it('writes nothing with no escalation world — nobody asked', async () => {
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'notify')).toEqual([]);
  });
});

describe('the escalation record across ticks', () => {
  const AGES = [900_000, 3_600_000, 14_400_000]; // 15m, 1h, 4h
  const NOW = Date.parse('2026-10-05T14:00:00.000Z');
  const temps: string[] = [];
  const temp = (prefix: string): string => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    temps.push(dir);
    return dir;
  };
  afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
  });

  /** A world whose recorded rungs are read from `root`'s escalations.tsv. */
  const fileWorld = (root: string, marker: MarkerReading, now: number): EscalationWorld => ({
    marker: async () => marker,
    ages: async () => AGES,
    recordedRungs: async (worktree, askedAt) => recordedRungsFor(readEscalations(root), worktree, askedAt),
    recordedOutcome: async () => null,
    merged: async () => false,
    now: () => now,
  });

  const notifyCount = (report: TickReport): number =>
    report.decision.writes.filter((w) => w.kind === 'notify').length;

  it.each([
    ['unaskable', { ok: false, why: 'unaskable' } as const, 'unaskable'],
    ['failed 7', { ok: false, why: 'failed', code: 7 } as const, 'failed 7'],
  ])('does not send a rung recorded %s again on the next tick', async (_label, answer, status) => {
    const root = temp('plot-escalation-next-tick-');
    const marker: MarkerReading = { firstLine: 'x', askedAt: new Date(NOW - 16 * 60_000).toISOString() };
    let sends = 0;
    const notifier: Notifier = {
      notify: async () => {
        sends += 1;
        return answer;
      },
    };
    const input = () => ({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      escalation: fileWorld(root, marker, NOW),
    });
    const first = await tick(input());
    expect(notifyCount(first)).toBe(1);
    await notifyEscalations(first, root, async () => notifier, escalationMemory(), () => {}, () => {});
    expect(readEscalations(root)).toEqual([expect.objectContaining({ rung: 'notified-1', status })]);
    const second = await tick(input());
    expect(notifyCount(second)).toBe(0);
    expect(sends).toBe(1);
  });

  it.each([
    ['a missing', null],
    ['an empty', ''],
    ['a truncated', '/estate/.worktrees/feature-one\t2026-10-05T13:44'],
  ])('completes the tick and notifies over %s escalations.tsv', async (_label, content) => {
    const root = temp('plot-escalation-broken-tsv-');
    if (content !== null) {
      mkdirSync(join(root, '.plot', 'state'), { recursive: true });
      writeFileSync(join(root, '.plot', 'state', 'escalations.tsv'), content);
    }
    const marker: MarkerReading = { firstLine: 'x', askedAt: new Date(NOW - 16 * 60_000).toISOString() };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      escalation: fileWorld(root, marker, NOW),
    });
    expect(report.incomplete).toBe('');
    expect(notifyCount(report)).toBe(1);
  });

  it('keeps the marker\'s age across two ticks, though the supervisor writes the marker again', async () => {
    const desk = temp('plot-escalation-desk-');
    const port = deskFs(treesGit({ repoRoot: desk, scriptDir: '/nonexistent' }));
    const started = Date.now();
    expect(await port.writeBlockedMarker(desk, 'PLOT-BLOCKED: which adapter?')).toEqual({ ok: true, value: undefined });
    const asked = new Date(started - 20 * 60_000);
    utimesSync(join(desk, 'PLOT-BLOCKED.md'), asked, asked);
    const deskWorld = (now: number): EscalationWorld => ({
      marker: (worktree) => markerReading(worktree),
      ages: async () => AGES,
      recordedRungs: async () => new Set(),
      recordedOutcome: async () => null,
      merged: async () => false,
      now: () => now,
    });
    const input = (now: number) => ({
      registry: async () => [manifest({ worktree: desk })],
      world: world({ workerAlive: async () => true }),
      escalation: deskWorld(now),
    });

    const first = await tick(input(started));
    const firstWrite = first.decision.writes.find((w) => w.kind === 'notify');
    expect(firstWrite).toMatchObject({ rung: 'notified-1' });

    expect(await port.writeBlockedMarker(desk, 'PLOT-BLOCKED: asked again?')).toEqual({ ok: true, value: undefined });

    const second = await tick(input(started + 45 * 60_000));
    const secondWrite = second.decision.writes.find((w) => w.kind === 'notify');
    expect(secondWrite).toMatchObject({ rung: 'notified-2', askedAt: (firstWrite as { askedAt: string }).askedAt });
  });
});

describe('the idle pass only adds idle-notify writes', () => {
  const idleReader = (over: Partial<SliceIdleReader> = {}): SliceIdleReader => ({
    readings: async () => [{ pr: { branch: 'feature/stuck', createdAt: '2026-10-01T00:00:00.000Z' }, lines: [], blocked: false }],
    fleetdStartedAt: async () => Date.parse('2026-10-01T00:00:00.000Z'),
    boundMs: async () => 2 * 3_600_000,
    recordedEpisodes: async () => new Set(),
    now: () => Date.parse('2026-10-01T03:00:00.000Z'),
    ...over,
  });

  it('leaves every other write identical with and without the idle slice', async () => {
    const input = { registry: async () => [manifest()], world: world() };
    const without = await tick(input);
    const withIdle = await tick({ ...input, idle: idleReader() });
    const idleWrites = withIdle.decision.writes.filter((w) => w.kind === 'idle-notify');
    expect(idleWrites).toHaveLength(1);
    expect(withIdle.decision.writes.filter((w) => w.kind !== 'idle-notify')).toEqual(without.decision.writes);
    expect(withIdle.decision.detail).toEqual(without.decision.detail);
  });

  it('writes nothing for a recorded episode', async () => {
    const clockStart = '2026-10-01T00:00:00.000Z';
    const report = await tick({
      registry: async () => [],
      world: world(),
      idle: idleReader({ recordedEpisodes: async () => new Set([`feature/stuck\t${clockStart}`]) }),
    });
    expect(report.decision.writes).toEqual([]);
  });
});

describe('the tick decides whether fleetd should answer a desk\'s own question', () => {
  const WAITING: { dead: false; why: 'waiting' } = { dead: false, why: 'waiting' };

  const unblock = (over: Partial<UnblockWorld> = {}): UnblockWorld => ({
    marker: async () => null,
    deskDead: async () => WAITING,
    liveFixer: async () => false,
    recordedOutcomes: async () => [],
    startedCount: async () => 0,
    answerCap: async () => 2,
    ...over,
  });

  it('yields one `unblock` write for an untagged marker on a waiting desk with no record, and spawns nothing', async () => {
    const marker: MarkerReading = { firstLine: 'which adapter?', askedAt: '2026-10-05T13:36:00.000Z' };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: unblock({ marker: async () => marker }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([
      { kind: 'unblock', worktree: '/estate/.worktrees/feature-one', branch: 'feature/one', askedAt: marker.askedAt },
    ]);
  });

  it('writes nothing once the record carries a `started` row for that key — the second tick', async () => {
    const marker: MarkerReading = { firstLine: 'which adapter?', askedAt: '2026-10-05T13:36:00.000Z' };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: unblock({ marker: async () => marker, recordedOutcomes: async () => ['started'] }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });

  it('writes nothing for a desk with no marker', async () => {
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: unblock(),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });

  it('writes nothing for a fleetd- or loop-tagged marker', async () => {
    const marker: MarkerReading = { firstLine: 'x', askedAt: '2026-10-05T13:36:00.000Z', author: 'fleetd' };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: unblock({ marker: async () => marker }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });

  it('writes nothing while an unblocker already runs on the desk', async () => {
    const marker: MarkerReading = { firstLine: 'x', askedAt: '2026-10-05T13:36:00.000Z' };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: unblock({ marker: async () => marker, liveFixer: async () => true }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });

  it('writes nothing for a desk that is not `waiting`, whatever the marker says', async () => {
    const marker: MarkerReading = { firstLine: 'x', askedAt: '2026-10-05T13:36:00.000Z' };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: unblock({ marker: async () => marker, deskDead: async () => ({ dead: false, why: 'live' }) }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });

  it('leaves every other write identical with and without the unblock pass', async () => {
    const input = { registry: async () => [manifest()], world: world() };
    const without = await tick(input);
    const withUnblock = await tick({ ...input, unblock: unblock() });
    expect(withUnblock.decision.writes.filter((w) => w.kind !== 'unblock')).toEqual(without.decision.writes);
    expect(withUnblock.decision.detail).toEqual(without.decision.detail);
  });

  it('writes nothing with no unblock world — nobody asked', async () => {
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });

  it('writes a tagged `answer-cap` unblock once the desk already holds `Correction budget` started rows, and starts no run', async () => {
    const marker: MarkerReading = { firstLine: 'which adapter?', askedAt: '2026-10-05T13:36:00.000Z' };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: unblock({ marker: async () => marker, startedCount: async () => 2, answerCap: async () => 2 }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([
      {
        kind: 'unblock',
        worktree: '/estate/.worktrees/feature-one',
        branch: 'feature/one',
        askedAt: '2026-10-05T13:36:00.000Z',
        refused: 'answer-cap',
      },
    ]);
  });

  it('picks the OLDEST eligible marker across three desks, and writes only that one', async () => {
    const markers: Record<string, MarkerReading> = {
      '/estate/.worktrees/feature-one': { firstLine: 'a', askedAt: '2026-10-05T13:36:00.000Z' },
      '/estate/.worktrees/feature-two': { firstLine: 'b', askedAt: '2026-10-05T12:00:00.000Z' },
      '/estate/.worktrees/feature-three': { firstLine: 'c', askedAt: '2026-10-05T14:00:00.000Z' },
    };
    const report = await tick({
      registry: async () => [
        manifest({ branch: 'feature/one', worktree: '/estate/.worktrees/feature-one' }),
        manifest({ branch: 'feature/two', worktree: '/estate/.worktrees/feature-two' }),
        manifest({ branch: 'feature/three', worktree: '/estate/.worktrees/feature-three' }),
      ],
      world: world({ workerAlive: async () => true }),
      unblock: unblock({ marker: async (worktree) => markers[worktree] ?? null }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([
      {
        kind: 'unblock',
        worktree: '/estate/.worktrees/feature-two',
        branch: 'feature/two',
        askedAt: '2026-10-05T12:00:00.000Z',
      },
    ]);
  });

  it('writes nothing fleet-wide while any desk already has a live unblocker run, however old its own marker is', async () => {
    const markers: Record<string, MarkerReading> = {
      '/estate/.worktrees/feature-one': { firstLine: 'a', askedAt: '2026-10-05T13:36:00.000Z' },
      '/estate/.worktrees/feature-two': { firstLine: 'b', askedAt: '2026-10-05T12:00:00.000Z' },
    };
    const report = await tick({
      registry: async () => [
        manifest({ branch: 'feature/one', worktree: '/estate/.worktrees/feature-one' }),
        manifest({ branch: 'feature/two', worktree: '/estate/.worktrees/feature-two' }),
      ],
      world: world({ workerAlive: async () => true }),
      unblock: unblock({
        marker: async (worktree) => markers[worktree] ?? null,
        liveFixer: async (worktree) => worktree === '/estate/.worktrees/feature-one',
      }),
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });
});

describe('applyUnblockDecisions — running the unblocker and handing its answer to continue', () => {
  const write = (over: Partial<UnblockWrite> = {}): UnblockWrite => ({
    kind: 'unblock',
    worktree: '/estate/.worktrees/feature-one',
    branch: 'feature/one',
    askedAt: '2026-10-05T13:36:00.000Z',
    ...over,
  });

  const ports = (over: Partial<UnblockPorts> = {}): UnblockPorts => ({
    record: { append: async () => ({ ok: true }) },
    run: async () => ({ ok: true, output: 'ANSWER\nuse adapter B' }),
    start: async (input) => {
      await input.beforeStart();
      return { kind: 'started', pid: '999', previousPid: '888', prompt: 'p', log: 'l' };
    },
    question: async () => 'which adapter?',
    now: () => new Date('2026-10-05T14:00:00.000Z'),
    ...over,
  });

  it('runs the unblocker, records the answer, and reports `started` on a successful continue', async () => {
    let appended: unknown;
    const applied = await applyUnblockDecisions(
      [write()],
      ports({ record: { append: async (row) => ((appended = row), { ok: true }) } }),
    );
    expect(applied).toEqual([{ branch: 'feature/one', outcome: 'started', detail: 'unblocker answered, pid 999' }]);
    expect(appended).toEqual(
      expect.objectContaining({
        worktree: '/estate/.worktrees/feature-one',
        askedAt: '2026-10-05T13:36:00.000Z',
        answer: 'use adapter B',
        author: 'unblocker',
        outcome: 'started',
      }),
    );
  });

  it('records `escalated answer-cap` and calls neither `run` nor `start`, on a write tagged `refused: \'answer-cap\'`', async () => {
    const rows: unknown[] = [];
    let ran = false;
    let started = false;
    const applied = await applyUnblockDecisions(
      [write({ refused: 'answer-cap' })],
      ports({
        record: { append: async (row) => (rows.push(row), { ok: true }) },
        run: async () => {
          ran = true;
          return { ok: true, output: 'ANSWER\nuse adapter B' };
        },
        start: async () => {
          started = true;
          return { kind: 'started', pid: '999', previousPid: '888', prompt: 'p', log: 'l' };
        },
      }),
    );
    expect(applied).toEqual([
      {
        branch: 'feature/one',
        outcome: 'escalated',
        detail: 'answer-cap',
        escalation: { askedAt: write().askedAt, question: expect.any(String) },
      },
    ]);
    expect(rows).toEqual([
      expect.objectContaining({
        worktree: '/estate/.worktrees/feature-one',
        askedAt: '2026-10-05T13:36:00.000Z',
        author: 'unblocker',
        outcome: 'escalated answer-cap',
      }),
    ]);
    expect(ran).toBe(false);
    expect(started).toBe(false);
  });

  it('surfaces a `question-moved` refusal from `start` as `refused`, written after the row `continueOnDesk` already wrote', async () => {
    // THE REFUSAL ITSELF IS CONTINUEONDESK'S, ALREADY BUILT — this asserts the
    // applier passes it through rather than swallowing or miscategorising it.
    const rows: unknown[] = [];
    const applied = await applyUnblockDecisions(
      [write()],
      ports({
        record: { append: async (row) => (rows.push(row), { ok: true }) },
        start: async () => ({ kind: 'refused', status: 409, reason: 'question-moved', detail: 'the marker changed' }),
      }),
    );
    expect(applied).toEqual([
      { branch: 'feature/one', outcome: 'refused', detail: 'continue refused (question-moved): the marker changed' },
    ]);
    expect(rows).toEqual([expect.objectContaining({ outcome: 'refused question-moved' })]);
  });

  it('records `failed <detail>` and reports `failed` when the unblocker run itself fails', async () => {
    let appended: unknown;
    const applied = await applyUnblockDecisions(
      [write()],
      ports({
        run: async () => ({ ok: false, detail: 'role run timed out' }),
        record: { append: async (row) => ((appended = row), { ok: true }) },
      }),
    );
    expect(applied).toEqual([{ branch: 'feature/one', outcome: 'failed', detail: 'role run timed out' }]);
    expect(appended).toEqual(expect.objectContaining({ outcome: 'failed role run timed out' }));
  });

  it('reports `failed` for one desk without stopping the rest, and still records that desk\'s row', async () => {
    const rows: unknown[] = [];
    const applied = await applyUnblockDecisions(
      [write({ branch: 'feature/one' }), write({ branch: 'feature/two', worktree: '/estate/.worktrees/feature-two' })],
      ports({
        record: { append: async (row) => (rows.push(row), { ok: true }) },
        question: async (worktree) => {
          if (worktree === '/estate/.worktrees/feature-one') throw new Error('disk gone');
          return 'which adapter?';
        },
      }),
    );
    expect(applied).toEqual([
      { branch: 'feature/one', outcome: 'failed', detail: 'disk gone' },
      { branch: 'feature/two', outcome: 'started', detail: 'unblocker answered, pid 999' },
    ]);
    expect(rows).toEqual([
      expect.objectContaining({ worktree: '/estate/.worktrees/feature-one', outcome: 'failed disk gone' }),
      expect.objectContaining({ worktree: '/estate/.worktrees/feature-two', outcome: 'started' }),
    ]);
  });

  it('refuses `unparseable-run` and records it when the run output carries neither prefix', async () => {
    let appended: unknown;
    const applied = await applyUnblockDecisions(
      [write()],
      ports({
        run: async () => ({ ok: true, output: 'I think the answer is adapter B.' }),
        record: { append: async (row) => ((appended = row), { ok: true }) },
      }),
    );
    expect(applied).toEqual([{ branch: 'feature/one', outcome: 'refused', detail: 'unparseable-run' }]);
    expect(appended).toEqual(expect.objectContaining({ outcome: 'refused unparseable-run' }));
  });

  // THE FIXTURE IS A REAL `PLOT-BLOCKED:` QUESTION FROM `.plot/state/refusals.tsv`,
  // row 16, verbatim — a scope question an unblocker run genuinely cannot
  // decide, which is why its answer escalates rather than answers.
  it('records `escalated <reason>` and calls `continue` never, on an ESCALATE answer', async () => {
    const question3048 = readFileSync(
      join(__dirname, '../fixtures/unblocked-question-3048.txt'),
      'utf8',
    ).trim();
    const rows: unknown[] = [];
    let started = false;
    const applied = await applyUnblockDecisions(
      [write()],
      ports({
        question: async () => question3048,
        run: async () => ({ ok: true, output: 'ESCALATE: scope adds a slice, which this run cannot decide' }),
        record: { append: async (row) => (rows.push(row), { ok: true }) },
        start: async () => {
          started = true;
          return { kind: 'started', pid: '1', previousPid: '', prompt: '', log: '' };
        },
      }),
    );
    expect(applied).toEqual([
      {
        branch: 'feature/one',
        outcome: 'escalated',
        detail: 'scope adds a slice, which this run cannot decide',
        escalation: { askedAt: write().askedAt, question: question3048 },
      },
    ]);
    expect(rows).toEqual([
      expect.objectContaining({
        question: question3048,
        outcome: 'escalated scope adds a slice, which this run cannot decide',
      }),
    ]);
    expect(started).toBe(false);
  });

  it('starts no run for the same key once a `failed` row is recorded — the retry bound', async () => {
    const marker: MarkerReading = { firstLine: 'x', askedAt: '2026-10-05T13:36:00.000Z' };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: {
        marker: async () => marker,
        deskDead: async () => WAITING,
        liveFixer: async () => false,
        recordedOutcomes: async () => ['failed role run timed out'],
        startedCount: async () => 0,
        answerCap: async () => 2,
      },
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });

  it('starts no run for a desk whose answer record did not read — `record-unread`', async () => {
    const marker: MarkerReading = { firstLine: 'x', askedAt: '2026-10-05T13:36:00.000Z' };
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: {
        marker: async () => marker,
        deskDead: async () => WAITING,
        liveFixer: async () => false,
        recordedOutcomes: async () => null,
        startedCount: async () => null,
        answerCap: async () => 2,
      },
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });
});

describe('unblockApplier — the unblocker runs off the tick loop', () => {
  const write = (): UnblockWrite => ({
    kind: 'unblock',
    worktree: '/estate/.worktrees/feature-one',
    branch: 'feature/one',
    askedAt: '2026-10-05T13:36:00.000Z',
  });

  it('returns before a run ends, starts no second batch while one is live, and reports when it ends', async () => {
    let finish: (value: { ok: true; output: string }) => void = () => {};
    let runs = 0;
    const reported: unknown[] = [];
    const applier = unblockApplier(
      {
        record: { append: async () => ({ ok: true }) },
        run: () => {
          runs += 1;
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
        start: async (input) => {
          await input.beforeStart();
          return { kind: 'started', pid: '999', previousPid: '', prompt: 'p', log: 'l' };
        },
        question: async () => 'which adapter?',
        now: () => new Date('2026-10-05T14:00:00.000Z'),
      },
      (applied) => reported.push(...applied),
      (error) => reported.push(error),
    );

    expect(applier.apply([write()])).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(runs).toBe(1);
    expect(applier.live()).toBe(true);
    expect(applier.apply([write()])).toBe(false);
    expect(runs).toBe(1);
    expect(reported).toEqual([]);

    finish({ ok: true, output: 'ANSWER\nuse adapter B' });
    await applier.settled();
    expect(applier.live()).toBe(false);
    expect(reported).toEqual([{ branch: 'feature/one', outcome: 'started', detail: 'unblocker answered, pid 999' }]);
  });

  it('a live batch is the tick world`s `liveFixer`, so the tick emits no run write while it lasts', async () => {
    const applier = unblockApplier(
      {
        record: { append: async () => ({ ok: true }) },
        run: () => new Promise(() => {}),
        start: async () => ({ kind: 'started', pid: '1', previousPid: '', prompt: '', log: '' }),
        question: async () => 'q',
        now: () => new Date(),
      },
      () => {},
      () => {},
    );
    applier.apply([write()]);
    const report = await tick({
      registry: async () => [manifest()],
      world: world({ workerAlive: async () => true }),
      unblock: {
        marker: async () => ({ firstLine: 'x', askedAt: '2026-10-05T13:36:00.000Z' }),
        deskDead: async () => WAITING,
        liveFixer: async () => applier.live(),
        recordedOutcomes: async () => [],
        startedCount: async () => 0,
        answerCap: async () => 2,
      },
    });
    expect(report.decision.writes.filter((w) => w.kind === 'unblock')).toEqual([]);
  });

  it('starts nothing for an empty batch', () => {
    const applier = unblockApplier(
      {
        record: { append: async () => ({ ok: true }) },
        run: async () => ({ ok: true, output: '' }),
        start: async () => ({ kind: 'started', pid: '1', previousPid: '', prompt: '', log: '' }),
        question: async () => 'q',
        now: () => new Date(),
      },
      () => {},
      () => {},
    );
    expect(applier.apply([])).toBe(false);
    expect(applier.live()).toBe(false);
  });
});

describe('unblockLines', () => {
  it('names the branch and outcome, flagging every non-`started` outcome as an error line', () => {
    const lines = unblockLines([
      { branch: 'feature/one', outcome: 'started', detail: 'unblocker answered, pid 999' },
      { branch: 'feature/two', outcome: 'refused', detail: 'continue refused (question-moved): the marker changed' },
    ]);
    expect(lines).toEqual([
      { line: 'plot-fleetd unblock feature/one: started — unblocker answered, pid 999', error: false },
      {
        line: 'plot-fleetd unblock feature/two: refused — continue refused (question-moved): the marker changed',
        error: true,
      },
    ]);
  });
});
