import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { answered, failed } from '@plot-pm/domain';
import { runLogFile, shapeRoundRecordFile, ticketPlanRecordFile } from '@plot-pm/domain/adapters';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { TicketPlanRecord } from '@plot-pm/domain/entities/ticket-plan-record';
import type { Host } from '@plot-pm/domain/ports/host';
import type { TreeBlob } from '@plot-pm/domain/ports/refs';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { nobodyHolds } from '@plot-pm/domain/rules/nobody-holds';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import { removeTree } from '../rm-tree.mjs';
import type { BoardRunSpec } from '../../src/shared/board-run.ts';
import { runAutoCycleApprovalPass, type CycleApprovalWorld } from '../../src/shared/auto-cycle-approval.ts';
import { fleetSettingsPath, readSwitch } from '../../src/shared/fleet-settings-store.ts';

const SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');
const HEAD = 'a'.repeat(40);
const FINDING = 'f'.repeat(40);
const NOW = Date.parse('2026-12-10T12:00:00Z');
const PLAN = '2026-12-10-fix-the-open-call';
const PLAN_FILE = `docs/plans/${PLAN}.md`;
const PANEL = `.plot/panels/${PLAN}`;
const MINUTE = 60_000;

const planText = `# Fix the open call\n\n## Status\n\n- **State:** Draft\n- **Issue:** #12\n- **Review:** pr\n- **Shape:** V\n`;
const verdict = (position: string): string => `# Verdict\n\nPosition: ${position}\n\nReason.\n`;
const SHAPE_JUROR = 'Position: proceed\nShape: V\n\nThe juror letter.\n';

const row = (over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number: 501,
  head: 'idea/fix-the-open-call',
  state: 'OPEN',
  draft: true,
  checks: 'green',
  review: '',
  url: 'https://host/pr/501',
  headSha: HEAD,
  ...over,
});

/** The head's files before the decision panel: the plan and a settled shape round. */
const before = (): Record<string, string> => ({
  [PLAN_FILE]: planText,
  [`${PANEL}/shape-r1-shape-and-slices.md`]: SHAPE_JUROR,
});

/** The head's files after a decision panel whose jurors name the given positions. */
const decided = (positions: string[], moderation: string | null = 'proceed'): Record<string, string> => ({
  ...before(),
  ...Object.fromEntries(positions.map((p, i) => [`${PANEL}/lens-${i}.md`, verdict(p)])),
  ...(moderation === null ? {} : { [`${PANEL}/panel.md`]: verdict(moderation) }),
});

let repo = '';
let home = '';
let runLog: RunLog;
let shaSeq = 0;

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-cycle-approval-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-cycle-approval-home-'));
  runLog = runLogFile({ home });
});

afterEach(() => {
  removeTree(repo);
  removeTree(home);
});

interface Rig {
  head?: Record<string, string>;
  rows?: PrIndexRow[];
  autoAdmit?: (opts: { repoRoot: string; scriptsDir: string }) => boolean;
  alive?: boolean;
  shapeGates?: string;
  dryRunCode?: number;
}

interface Ran {
  world: CycleApprovalWorld;
  starts: BoardRunSpec[];
  recordAtStart: (TicketPlanRecord | 'none' | 'unreadable')[];
  calls: string[];
  notified: string[];
  opts: Record<string, unknown> & { repoRoot: string; scriptsDir: string };
}

const rig = (r: Rig = {}): Ran => {
  const trees: Record<string, Record<string, string>> = {
    'origin/main': {},
    ...Object.fromEntries((r.rows ?? [row()]).map((x) => [x.headSha, r.head ?? before()])),
  };
  const blobs = new Map<string, string>();
  const shaOf = new Map<string, string>();
  const sha = (text: string): string => {
    const known = shaOf.get(text);
    if (known !== undefined) return known;
    const made = String(++shaSeq).padStart(40, '0');
    shaOf.set(text, made);
    blobs.set(made, text);
    return made;
  };
  const ticketPlans = ticketPlanRecordFile(repo);
  const ran: Ran = {
    world: undefined as unknown as CycleApprovalWorld,
    starts: [],
    recordAtStart: [],
    calls: [],
    notified: [],
    opts: undefined as unknown as Ran['opts'],
  };
  ran.opts = {
    repoRoot: repo,
    scriptsDir: SCRIPTS,
    runLog,
    notifier: async () => ({
      notify: async (message: string) => {
        ran.notified.push(message);
        return { ok: true as const };
      },
    }),
    hostAdapter: {
      prReady: async (pr: number) => {
        ran.calls.push(`prReady ${pr}`);
        return answered(undefined);
      },
    } as unknown as Host,
    scripts: {
      awaited: async (script: string, args: readonly string[]) => {
        ran.calls.push(`${script} ${args.join(' ')}`);
        const code = args[0] === '--dry-run' ? (r.dryRunCode ?? 0) : 0;
        return { stdout: '', stderr: code === 0 ? '' : 'plot-approve: a person approves it', code };
      },
    } as unknown as Scripts,
  };
  ran.world = {
    autoAdmit: r.autoAdmit ?? (() => true),
    prRows: async () => r.rows ?? [row()],
    refs: () => ({
      defaultBranch: async () => answered('main'),
      listBlobs: async (ref: string, dir: string) => {
        const files = trees[ref];
        if (files === undefined) return failed<readonly TreeBlob[]>();
        return answered(
          Object.entries(files)
            .filter(([file]) => file.startsWith(`${dir}/`))
            .map(([file, text]) => ({ mode: '100644', sha: sha(text), path: file })),
        );
      },
      readBlobs: async (shas: readonly string[]) =>
        answered(new Map(shas.flatMap((s) => (blobs.has(s) ? [[s, blobs.get(s)!] as const] : [])))),
    }),
    ticketPlans: () => ticketPlans,
    shapeRounds: () => shapeRoundRecordFile(repo),
    probe: () => ({ alive: () => r.alive ?? true, startedAt: () => 1000 }),
    command: () => 'claude -p',
    shapeGates: () => r.shapeGates ?? '',
    planDir: () => 'docs/plans/',
    trees: () => ({ add: async () => answered(undefined), removeOnly: async () => answered(undefined) }),
    start: async (_opts, spec) => {
      ran.recordAtStart.push(((await ticketPlans.read('12')) as { value: TicketPlanRecord | 'none' | 'unreadable' }).value);
      ran.starts.push(spec);
      spec.onStarted?.(4242);
      return 'command';
    },
    writePrompt: () => {},
  };
  return ran;
};

const base: TicketPlanRecord = {
  v: 1,
  ticket: '12',
  pr: 400,
  head: FINDING,
  at: new Date(NOW - 60 * MINUTE).toISOString(),
  ended: 'plan-written',
};

const writeRecord = async (over: Partial<TicketPlanRecord> = {}): Promise<void> => {
  await ticketPlanRecordFile(repo).write({ ...base, ...over });
};

const record = async (): Promise<TicketPlanRecord | 'none' | 'unreadable'> => {
  const read = await ticketPlanRecordFile(repo).read('12');
  if (!read.ok) throw new Error('record read failed');
  return read.value;
};

/** A record whose decision panel started 30 minutes ago and whose run is now dead. */
const interrogated = { interrogatedAt: new Date(NOW - 30 * MINUTE).toISOString(), interrogatePid: 4242, interrogatePidStartedAt: 1000 };

const nobodyLines = async (): Promise<string[]> => {
  const read = await runLog.read();
  if (!read.ok) throw new Error('run log read failed');
  return read.value.filter((l) => l.step === 'nobody').map((l) => l.outcome);
};

describe('runAutoCycleApprovalPass', () => {
  it('starts one Interrogate command, with interrogatedAt on disk before the spawn', async () => {
    await writeRecord();
    const ran = rig();
    expect(await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world)).toEqual([PLAN]);
    expect(ran.starts).toHaveLength(1);
    expect(ran.starts[0]!.fragmentKey).toBe('Interrogate command');
    expect(ran.starts[0]!.env).toMatchObject({ PLOT_UNATTENDED: '1', PLOT_INTERROGATE_BRANCH: 'idea/fix-the-open-call' });
    expect(ran.recordAtStart[0]).toEqual({ ...base, interrogatedAt: new Date(NOW).toISOString() });
    expect(await record()).toEqual({
      ...base,
      interrogatedAt: new Date(NOW).toISOString(),
      interrogatePid: 4242,
      interrogatePidStartedAt: 1000,
    });
  });

  it('starts nothing on a second pass while the first run is live', async () => {
    await writeRecord();
    await runAutoCycleApprovalPass(rig().opts, new Set(), new Map(), NOW, rig().world);
    const second = rig({ alive: true, head: decided(['proceed']) });
    expect(await runAutoCycleApprovalPass(second.opts, new Set(), new Map(), NOW + MINUTE, second.world)).toEqual([]);
    expect(second.starts).toHaveLength(0);
    expect(second.calls).toEqual([]);
    expect(await nobodyLines()).toEqual([]);
  });

  it('starts no panel before the shape round on the same head has settled', async () => {
    await writeRecord();
    const ran = rig({ head: { [PLAN_FILE]: planText } });
    expect(await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
    expect(await record()).toEqual(base);
  });

  it('starts a panel where the shape round of the same head settled with no juror letter', async () => {
    await writeRecord();
    await shapeRoundRecordFile(repo).write({ v: 1, plan: PLAN, head: HEAD, at: new Date(NOW).toISOString(), ended: 'no-juror' });
    const ran = rig({ head: { [PLAN_FILE]: planText } });
    expect(await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world)).toEqual([PLAN]);
  });

  it('on a unanimous proceed calls prReady before plot-approve.mjs, both under the dry run', async () => {
    await writeRecord(interrogated);
    const ran = rig({ head: decided(['proceed', 'proceed', 'proceed']), alive: false });
    expect(await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world)).toEqual([]);
    expect(ran.calls).toEqual([`board/plot-approve.mjs --dry-run ${PLAN}`, 'prReady 501', `board/plot-approve.mjs ${PLAN}`]);
    expect(await nobodyLines()).toEqual([]);
  });

  it('on one amend calls neither prReady nor the approval and writes one nobody line, once', async () => {
    await writeRecord(interrogated);
    const ran = rig({ head: decided(['proceed', 'proceed', 'proceed', 'amend']), alive: false });
    await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world);
    await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW + MINUTE, ran.world);
    expect(ran.calls).toEqual([]);
    const lines = await nobodyLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('ticket-plan-unapproved');
    expect(ran.notified).toHaveLength(1);
  });

  it('answers a juror file that names no position with one nobody line, not a wait', async () => {
    await writeRecord(interrogated);
    const head = { ...decided(['proceed', 'proceed']), [`${PANEL}/doubt.md`]: '# Verdict\n\nI have doubts.\n' };
    const ran = rig({ head, alive: false });
    await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world);
    expect(ran.calls).toEqual([]);
    expect(await nobodyLines()).toHaveLength(1);
  });

  it('decides nothing while the panel run is live, though its files exist', async () => {
    await writeRecord(interrogated);
    const ran = rig({ head: decided(['proceed']), alive: true });
    await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world);
    expect(ran.calls).toEqual([]);
    expect(await nobodyLines()).toEqual([]);
  });

  it('waits 10 minutes after the run died with no moderation, then writes one nobody line', async () => {
    await writeRecord(interrogated);
    const ran = rig({ head: decided(['proceed'], null), alive: false });
    const deadSince = new Map<string, number>();
    await runAutoCycleApprovalPass(ran.opts, new Set(), deadSince, NOW, ran.world);
    await runAutoCycleApprovalPass(ran.opts, new Set(), deadSince, NOW + 9 * MINUTE, ran.world);
    expect(await nobodyLines()).toEqual([]);
    await runAutoCycleApprovalPass(ran.opts, new Set(), deadSince, NOW + 10 * MINUTE, ran.world);
    expect(await nobodyLines()).toHaveLength(1);
    expect(ran.calls).toEqual([]);
  });

  it('gives a plan PR already out of draft no panel and no nobody line', async () => {
    await writeRecord();
    const ran = rig({ rows: [row({ draft: false })] });
    expect(await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
    await writeRecord(interrogated);
    const decidedRan = rig({ rows: [row({ draft: false })], head: decided(['amend']), alive: false });
    await runAutoCycleApprovalPass(decidedRan.opts, new Set(), new Map(), NOW, decidedRan.world);
    expect(decidedRan.calls).toEqual([]);
    expect(await nobodyLines()).toEqual([]);
  });

  it('writes the nobody line on the plan PR head, so the board places the plan PR row', async () => {
    await writeRecord(interrogated);
    const ran = rig({ head: decided(['amend']), alive: false });
    await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world);
    const read = await runLog.read();
    if (!read.ok) throw new Error('run log read failed');
    expect(read.value.filter((l) => l.step === 'nobody').map((l) => [l.branch, l.head, l.pr])).toEqual([['idea/fix-the-open-call', HEAD, '501']]);
    expect(nobodyHolds({ headSha: HEAD, open: true, branch: 'idea/fix-the-open-call' }, read.value)?.cause).toBe('ticket-plan-unapproved');
  });

  it('decides a plan no more after its unapproved line, on the same head or a new one', async () => {
    await writeRecord(interrogated);
    const refused = rig({ head: decided(['proceed']), alive: false, dryRunCode: 1 });
    await runAutoCycleApprovalPass(refused.opts, new Set(), new Map(), NOW, refused.world);
    await runAutoCycleApprovalPass(refused.opts, new Set(), new Map(), NOW + MINUTE, refused.world);
    expect(refused.calls).toEqual([`board/plot-approve.mjs --dry-run ${PLAN}`]);
    const moved = rig({ head: decided(['proceed']), alive: false, rows: [row({ headSha: 'b'.repeat(40) })] });
    await runAutoCycleApprovalPass(moved.opts, new Set(), new Map(), NOW + 2 * MINUTE, moved.world);
    expect(moved.calls).toEqual([]);
    expect(await nobodyLines()).toHaveLength(1);
  });

  it('takes the unapproved branch and never calls prReady where the approval arm answers person', async () => {
    await writeRecord(interrogated);
    const head = {
      ...decided(['proceed', 'proceed']),
      [`${PANEL}/shape-r1-shape-and-slices.md`]: 'Position: proceed\nShape: A\n',
    };
    const ran = rig({ head, alive: false, shapeGates: 'disagree' });
    await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world);
    expect(ran.calls).toEqual([]);
    const lines = await nobodyLines();
    expect(lines).toHaveLength(1);
    expect(ran.notified[0]).toContain('approval arm is person');
  });

  it('takes the unapproved branch and never calls prReady where the dry run refuses', async () => {
    await writeRecord(interrogated);
    const ran = rig({ head: decided(['proceed']), alive: false, dryRunCode: 1 });
    await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world);
    expect(ran.calls).toEqual([`board/plot-approve.mjs --dry-run ${PLAN}`]);
    expect(await nobodyLines()).toHaveLength(1);
  });

  it('holds a plan whose start record does not read', async () => {
    fs.mkdirSync(path.join(repo, '.plot', 'state', 'ticket-plans'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.plot', 'state', 'ticket-plans', '12.json'), '{"v": 99}\n');
    const ran = rig();
    const read = await ticketPlanRecordFile(repo).read('12');
    expect(read).toEqual({ ok: true, value: 'unreadable' });
    expect(await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
  });
});

describe('runAutoCycleApprovalPass under the Auto-admit switch', () => {
  const writeConfig = (value: string): void => {
    fs.writeFileSync(path.join(repo, 'CLAUDE.md'), `# Repo\n\n## Plot Config\n\n- **Auto-admit:** ${value}\n`);
  };
  const writeControls = (value: boolean): void => {
    fs.mkdirSync(path.dirname(fleetSettingsPath(repo)), { recursive: true });
    fs.writeFileSync(fleetSettingsPath(repo), JSON.stringify({ autoAdmit: value }));
  };
  const switched = (o: { repoRoot: string; scriptsDir: string }): boolean => readSwitch(o, 'autoAdmit');

  it('starts and approves nothing where fleet-controls.json reads off over a config true', async () => {
    writeConfig('true');
    writeControls(false);
    await writeRecord();
    const ran = rig({ autoAdmit: switched });
    expect(await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
    expect(await record()).toEqual(base);
    await writeRecord(interrogated);
    const decidedRan = rig({ autoAdmit: switched, head: decided(['proceed']), alive: false });
    await runAutoCycleApprovalPass(decidedRan.opts, new Set(), new Map(), NOW, decidedRan.world);
    expect(decidedRan.calls).toEqual([]);
    expect(await nobodyLines()).toEqual([]);
  });

  it('starts a panel where fleet-controls.json reads on over a config false', async () => {
    writeConfig('false');
    writeControls(true);
    await writeRecord();
    const ran = rig({ autoAdmit: switched });
    expect(await runAutoCycleApprovalPass(ran.opts, new Set(), new Map(), NOW, ran.world)).toEqual([PLAN]);
  });
});
