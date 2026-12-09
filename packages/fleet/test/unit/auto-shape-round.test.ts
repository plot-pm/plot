import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { answered, failed } from '@plot-pm/domain';
import { shapeRoundRecordFile, ticketPlanRecordFile } from '@plot-pm/domain/adapters';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { ShapeRoundRecord } from '@plot-pm/domain/entities/shape-round-record';
import type { TreeBlob } from '@plot-pm/domain/ports/refs';
import { removeTree } from '../rm-tree.mjs';
import type { BoardRunSpec } from '../../src/shared/board-run.js';
import { runAutoShapeRoundPass, type ShapeRoundWorld } from '../../src/shared/auto-shape-round.js';

const HEAD = 'a'.repeat(40);
const HEAD2 = 'b'.repeat(40);
const NOW = Date.parse('2026-12-09T12:00:00Z');
const PLAN = '2026-12-09-fix-the-open-call';
const PLAN_FILE = `docs/plans/${PLAN}.md`;
const PANEL = `.plot/panels/${PLAN}`;

const planText = (issue: string): string =>
  `# Fix the open call\n\n## Status\n\n- **State:** Draft\n- **Issue:** ${issue}\n- **Shape:** V\n`;

const JUROR = 'Position: proceed\nShape: A\n\nThe juror letter.\n';

const row = (head: string): PrIndexRow => ({
  number: 501,
  head: 'idea/fix-the-open-call',
  state: 'OPEN',
  draft: true,
  checks: 'green',
  review: '',
  url: 'https://host/pr/501',
  headSha: head,
});

let repo = '';
let shaSeq = 0;

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-shape-round-'));
});

afterEach(() => {
  removeTree(repo);
});

interface Rig {
  /** Files per ref: `origin/main` and each head sha. */
  trees?: Record<string, Record<string, string>>;
  head?: string;
  autoAdmit?: boolean;
  command?: string;
  alive?: boolean;
  /** Ticket keys holding a ticket-plan start record. */
  started?: string[];
}

interface Ran {
  world: ShapeRoundWorld;
  starts: BoardRunSpec[];
  /** The record as the store held it when `start` was called. */
  recordAtStart: (ShapeRoundRecord | 'none' | 'unreadable')[];
  pid: number;
}

const rig = (r: Rig = {}): Ran => {
  const head = r.head ?? HEAD;
  const trees: Record<string, Record<string, string>> = r.trees ?? {
    'origin/main': {},
    [head]: { [PLAN_FILE]: planText('#12') },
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
  const records = shapeRoundRecordFile(repo);
  const ticketPlans = ticketPlanRecordFile(repo);
  const ran: Ran = { world: undefined as unknown as ShapeRoundWorld, starts: [], recordAtStart: [], pid: 4242 };
  ran.world = {
    autoAdmit: () => r.autoAdmit ?? true,
    prRows: async () => [row(head)],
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
    records: () => records,
    probe: () => ({ alive: () => r.alive ?? true, startedAt: () => 1000 }),
    command: () => r.command ?? 'claude -p',
    planDir: () => 'docs/plans/',
    trees: () => ({ add: async () => answered(undefined), removeOnly: async () => answered(undefined) }),
    start: async (_opts, spec) => {
      ran.recordAtStart.push(((await records.read(PLAN)) as { value: ShapeRoundRecord | 'none' | 'unreadable' }).value);
      ran.starts.push(spec);
      spec.onStarted?.(ran.pid);
      return 'command';
    },
    writePrompt: () => {},
  };
  return ran;
};

const startRecord = async (ticket: string): Promise<void> => {
  await ticketPlanRecordFile(repo).write({ v: 1, ticket, pr: 400, head: HEAD, at: new Date(NOW).toISOString() });
};

const opts = () => ({ repoRoot: repo, scriptsDir: '/nonexistent' });

const record = async (): Promise<ShapeRoundRecord | 'none' | 'unreadable'> => {
  const read = await shapeRoundRecordFile(repo).read(PLAN);
  if (!read.ok) throw new Error('record read failed');
  return read.value;
};

describe('runAutoShapeRoundPass', () => {
  it('starts one Interrogate command for a fleetd-written Draft plan with no juror file, the record written before the spawn', async () => {
    await startRecord('12');
    const ran = rig();
    expect(await runAutoShapeRoundPass(opts(), new Set(), NOW, ran.world)).toEqual([PLAN]);
    expect(ran.starts).toHaveLength(1);
    expect(ran.starts[0]!.fragmentKey).toBe('Interrogate command');
    expect(ran.recordAtStart[0]).toEqual({ v: 1, plan: PLAN, head: HEAD, at: new Date(NOW).toISOString() });
    expect(await record()).toEqual({ v: 1, plan: PLAN, head: HEAD, at: new Date(NOW).toISOString(), pid: 4242, pidStartedAt: 1000 });
  });

  it('starts nothing and writes no record with Auto-admit off', async () => {
    await startRecord('12');
    const ran = rig({ autoAdmit: false });
    expect(await runAutoShapeRoundPass(opts(), new Set(), NOW, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
    expect(await record()).toBe('none');
  });

  it('starts nothing on a second pass on the same head, and one more on a new head', async () => {
    await startRecord('12');
    const first = rig();
    await runAutoShapeRoundPass(opts(), new Set(), NOW, first.world);
    const second = rig();
    expect(await runAutoShapeRoundPass(opts(), new Set(), NOW + 1000, second.world)).toEqual([]);
    expect(second.starts).toHaveLength(0);
    // THE OLD ROUND HAS ENDED by the time the head moves.
    const moved = rig({ head: HEAD2, alive: false });
    expect(await runAutoShapeRoundPass(opts(), new Set(), NOW + 2000, moved.world)).toEqual([PLAN]);
    expect(moved.starts).toHaveLength(1);
    expect((await record()) as ShapeRoundRecord).toMatchObject({ head: HEAD2 });
  });

  it('starts nothing where the head newest round holds a juror file', async () => {
    await startRecord('12');
    const ran = rig({
      trees: {
        'origin/main': {},
        [HEAD]: { [PLAN_FILE]: planText('#12'), [`${PANEL}/shape-r1-shape-and-slices.md`]: JUROR },
      },
    });
    expect(await runAutoShapeRoundPass(opts(), new Set(), NOW, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
    expect(await record()).toBe('none');
  });

  it('starts one round where the newest round holds only shape-r1-panel.md', async () => {
    await startRecord('12');
    const ran = rig({
      trees: {
        'origin/main': {},
        [HEAD]: { [PLAN_FILE]: planText('#12'), [`${PANEL}/shape-r1-panel.md`]: 'refused: no Shape line\nShape: A\n' },
      },
    });
    expect(await runAutoShapeRoundPass(opts(), new Set(), NOW, ran.world)).toEqual([PLAN]);
    expect(ran.starts).toHaveLength(1);
  });

  it('starts nothing for a person-written plan with no start record', async () => {
    const ran = rig();
    expect(await runAutoShapeRoundPass(opts(), new Set(), NOW, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
    expect(await record()).toBe('none');
  });

  it('starts nothing for a plan the default branch already holds', async () => {
    await startRecord('12');
    const ran = rig({ trees: { 'origin/main': { [PLAN_FILE]: planText('#12') }, [HEAD]: { [PLAN_FILE]: planText('#12') } } });
    expect(await runAutoShapeRoundPass(opts(), new Set(), NOW, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
  });

  it('settles ended with the time once the pid no longer lives', async () => {
    await startRecord('12');
    await runAutoShapeRoundPass(opts(), new Set(), NOW, rig().world);
    const later = NOW + 60_000;
    const ran = rig({ alive: false });
    expect(await runAutoShapeRoundPass(opts(), new Set(), later, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
    expect(await record()).toMatchObject({ head: HEAD, pid: 4242, ended: new Date(later).toISOString() });
  });

  it('settles no-command for an absent Interrogate command, logs once and starts nothing', async () => {
    await startRecord('12');
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line: string) => {
      lines.push(line);
    });
    try {
      const logged = new Set<string>();
      for (const command of ['', 'none']) {
        const ran = rig({ command });
        expect(await runAutoShapeRoundPass(opts(), logged, NOW, ran.world)).toEqual([]);
        expect(ran.starts).toHaveLength(0);
      }
      expect(await record()).toEqual({ v: 1, plan: PLAN, head: HEAD, at: new Date(NOW).toISOString(), start: 'no-command' });
      // A NEW HEAD in the same daemon life writes its own record and logs nothing more.
      await runAutoShapeRoundPass(opts(), logged, NOW, rig({ command: '', head: HEAD2 }).world);
      expect(await record()).toMatchObject({ head: HEAD2, start: 'no-command' });
    } finally {
      spy.mockRestore();
    }
    expect(lines.filter((line) => line.includes('Interrogate command'))).toHaveLength(1);
  });

  it('holds a plan whose shape-round record does not read', async () => {
    await startRecord('12');
    const file = path.join(repo, '.plot', 'state', 'shape-rounds', `${PLAN}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ v: 9, plan: PLAN, head: HEAD, at: 'x' }));
    const ran = rig();
    expect(await runAutoShapeRoundPass(opts(), new Set(), NOW, ran.world)).toEqual([]);
    expect(ran.starts).toHaveLength(0);
  });
});
