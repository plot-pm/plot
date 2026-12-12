import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { answered, failed } from '@plot-pm/domain';
import { runLogFile, ticketPlanRecordFile } from '@plot-pm/domain/adapters';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { TicketRecord } from '@plot-pm/domain/entities/ticket-record';
import type { TicketPlanRecord } from '@plot-pm/domain/entities/ticket-plan-record';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { removeTree } from '../rm-tree.mjs';
import type { BoardRunSpec } from '../../src/shared/board-run.ts';
import { ticketPlanRetryAt } from '@plot-pm/domain/workflows/ticket-plan-retry';
import { runAutoTicketPlanPass, type TicketPlanWorld } from '../../src/shared/auto-ticket-plan.ts';

const HEAD = 'a'.repeat(40);
const HEAD2 = 'b'.repeat(40);
const NOW = Date.parse('2026-12-09T12:00:00Z');
const VERDICT =
  'F1 HIGH auto-ticket.ts:120 the open call runs twice Route: ticket — same sprint\n' +
  'F2 LOW a typo Route: drop — cosmetic\n' +
  'Findings: HIGH 1, MEDIUM 0, LOW 1\n';

const opened = (pr: number, id: string, routes: Record<string, 'same-sprint' | 'next-sprint'> | undefined, heads = [HEAD]): TicketRecord => ({
  v: 1,
  pr,
  ticket: 'opened',
  id,
  heads,
  ...(routes === undefined ? {} : { routes }),
});

const same = (pr: number, id: string): TicketRecord => opened(pr, id, { [HEAD]: 'same-sprint' });

const planText = (issue: string): string => `# A plan\n\n## Status\n\n- **State:** Draft\n- **Issue:** ${issue}\n`;

const row = (number: number, head: string, state: PrIndexRow['state'] = 'OPEN'): PrIndexRow => ({
  number,
  head,
  state,
  draft: false,
  checks: 'green',
  review: '',
  url: `https://host/pr/${number}`,
  headSha: HEAD,
});

interface Rig {
  tickets?: TicketRecord[];
  /** Plan files per ref, `origin/<branch>`; a ref absent here fails its listing. */
  plans?: Record<string, Record<string, string>>;
  ideas?: string[] | 'fail';
  rows?: PrIndexRow[] | null;
  verdict?: string | null;
  autoAdmit?: boolean;
  alive?: boolean;
  /** The pids that live; overrides `alive` where given. */
  alivePids?: number[];
  startAnswer?: 'command' | 'sdk' | 'refused';
  treeFails?: boolean;
}

let repo = '';
let home = '';
let runLog: RunLog;

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ticket-plan-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ticket-plan-home-'));
  runLog = runLogFile({ home });
});

afterEach(() => {
  removeTree(repo);
  removeTree(home);
});

const optsFor = (notified: string[] = []) => ({
  repoRoot: repo,
  scriptsDir: '/nonexistent',
  runLog,
  planOf: async (branch: string) => (branch === '' ? '' : `plan-of-${branch}`),
  notifier: async () => ({
    notify: async (message: string) => {
      notified.push(message);
      return { ok: true as const };
    },
  }),
});

const rig = (o: Rig = {}) => {
  const starts: BoardRunSpec[] = [];
  const atSpawn: unknown[] = [];
  const prompts: string[] = [];
  const plans = o.plans ?? { 'origin/main': {} };
  const shaOf = (ref: string, file: string): string => `${ref}:${file}`;
  const world: TicketPlanWorld = {
    ticketPrs: async () => (o.tickets ?? []).map((t) => t.pr),
    tickets: () => ({
      read: async (pr: number) => answered((o.tickets ?? []).find((t) => t.pr === pr) ?? ('none' as const)),
    }),
    records: () => ticketPlanRecordFile(repo),
    readVerdictFile: () => (o.verdict === undefined ? VERDICT : o.verdict),
    refs: () => ({
      defaultBranch: async () => answered('main'),
      branchTips: async () =>
        o.ideas === 'fail' ? failed() : answered((o.ideas ?? []).map((branch) => ({ branch, sha: 'x' }))),
      listBlobs: async (ref: string) => {
        const files = plans[ref];
        if (files === undefined) return failed();
        return answered(Object.keys(files).map((file) => ({ mode: '100644', sha: shaOf(ref, file), path: file })));
      },
      readBlobs: async (shas: readonly string[]) => {
        const map = new Map<string, string>();
        for (const [ref, files] of Object.entries(plans)) {
          for (const [file, text] of Object.entries(files)) {
            if (shas.includes(shaOf(ref, file))) map.set(shaOf(ref, file), text);
          }
        }
        return answered(map);
      },
    }),
    prRows: async () => (o.rows === undefined ? [row(7, 'feature/x', 'MERGED'), row(9, 'feature/y', 'MERGED')] : o.rows),
    trees: () => ({
      add: async () => (o.treeFails === true ? failed() : answered(undefined)),
      removeOnly: async () => answered(undefined),
    }),
    probe: () => ({ alive: (pid: number) => (o.alivePids === undefined ? (o.alive ?? false) : o.alivePids.includes(pid)), startedAt: () => null }),
    start: async (_opts, spec) => {
      atSpawn.push(await ticketPlanRecordFile(repo).read(path.basename(spec.logFile).replace(/^plot-idea-issue-ticket-|\.log$/g, '')));
      starts.push(spec);
      spec.onStarted?.(4242);
      return o.startAnswer ?? 'command';
    },
    autoAdmit: () => o.autoAdmit ?? true,
    planDir: () => 'docs/plans/',
    writePrompt: (_file, text) => prompts.push(text),
  };
  return { world, starts, atSpawn, prompts };
};

const recordOf = async (ticket: string) => {
  const read = await ticketPlanRecordFile(repo).read(ticket);
  return read.ok ? read.value : 'failed';
};

const writeRecord = async (record: TicketPlanRecord) => {
  await ticketPlanRecordFile(repo).write(record);
};

const nobodyLines = async () => {
  const read = await runLog.read();
  return read.ok ? read.value.filter((l) => l.step === 'nobody') : [];
};

const minutesAgo = (m: number): string => new Date(NOW - m * 60_000).toISOString();

describe('runAutoTicketPlanPass', () => {
  it('writes the start record before the spawn, then adds the pid', async () => {
    const r = rig({ tickets: [same(7, '12')] });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world)).toEqual(['12']);
    expect(r.atSpawn).toEqual([answered({ v: 1, ticket: '12', pr: 7, head: HEAD, at: new Date(NOW).toISOString() })]);
    expect(r.starts[0]).toMatchObject({ role: 'idea', fragmentKey: 'Idea command', env: { PLOT_UNATTENDED: '1' }, statePath: null });
    expect(r.starts[0]?.tree).not.toBe(repo);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await recordOf('12')).toMatchObject({ pid: 4242 });
  });

  it('gives the run Type: bug, Issue: #12 and the HIGH finding, and no Design: line', async () => {
    const r = rig({ tickets: [same(7, '12')] });
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world);
    const lines = (r.prompts[0] ?? '').split('\n');
    expect(lines).toContain('Type: bug');
    expect(lines).toContain('Issue: #12');
    expect(r.prompts[0]).toContain('F1 HIGH auto-ticket.ts:120 the open call runs twice');
    expect(r.prompts[0]).toContain(HEAD);
    expect(lines.some((line) => line.startsWith('Design:'))).toBe(false);
  });

  it('starts nothing on a second pass, nor after a restart with the record on disk', async () => {
    const r = rig({ tickets: [same(7, '12')], alive: true });
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world);
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW + 1000, r.world);
    const restarted = rig({ tickets: [same(7, '12')], alive: true });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW + 2000, restarted.world)).toEqual([]);
    expect(r.starts).toHaveLength(1);
    expect(restarted.starts).toHaveLength(0);
  });

  it('settles nothing and starts nothing where a ref read fails', async () => {
    await writeRecord({ v: 1, ticket: '12', pr: 7, head: HEAD, at: minutesAgo(30), pid: 99 });
    const failing = rig({ tickets: [same(7, '12'), same(9, '13')], ideas: 'fail' });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW, failing.world)).toEqual([]);
    const unlisted = rig({ tickets: [same(7, '12'), same(9, '13')], ideas: ['missing-ref'] });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW, unlisted.world)).toEqual([]);
    const noIndex = rig({ tickets: [same(7, '12'), same(9, '13')], rows: null });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW, noIndex.world)).toEqual([]);
    expect([...failing.starts, ...unlisted.starts, ...noIndex.starts]).toHaveLength(0);
    expect(await recordOf('12')).not.toHaveProperty('ended');
    expect(await recordOf('13')).toBe('none');
    expect(await nobodyLines()).toHaveLength(0);
  });

  it('settles plan-written for a plan on an origin/idea/ ref', async () => {
    await writeRecord({ v: 1, ticket: '12', pr: 7, head: HEAD, at: minutesAgo(30), pid: 99 });
    const r = rig({
      tickets: [same(7, '12')],
      ideas: ['idea/fix-the-open-call'],
      plans: { 'origin/main': {}, 'origin/idea/fix-the-open-call': { 'docs/plans/2026-12-09-fix.md': planText('#12') } },
    });
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world);
    expect(await recordOf('12')).toMatchObject({ ended: 'plan-written' });
    expect(await nobodyLines()).toHaveLength(0);
  });

  it('settles plan-written for a plan on an open PR head', async () => {
    await writeRecord({ v: 1, ticket: '12', pr: 7, head: HEAD, at: minutesAgo(30), pid: 99 });
    const r = rig({
      tickets: [same(7, '12')],
      rows: [row(7, 'feature/x', 'MERGED'), row(31, 'docs/fix-plan')],
      plans: { 'origin/main': {}, 'origin/docs/fix-plan': { 'docs/plans/2026-12-09-fix.md': planText('#12') } },
    });
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world);
    expect(await recordOf('12')).toMatchObject({ ended: 'plan-written' });
  });

  it('starts nothing for a ticket with a head routed next-sprint, or a head with no route', async () => {
    const r = rig({
      tickets: [
        opened(7, '12', { [HEAD]: 'same-sprint', [HEAD2]: 'next-sprint' }, [HEAD, HEAD2]),
        opened(8, '14', { [HEAD]: 'same-sprint' }, [HEAD, HEAD2]),
        opened(9, '13', undefined),
      ],
    });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world)).toEqual([]);
    expect(r.starts).toHaveLength(0);
  });

  it('with Auto-admit off starts nothing and signals nothing, and an ended run still writes its nobody line', async () => {
    await writeRecord({ v: 1, ticket: '12', pr: 7, head: HEAD, at: minutesAgo(30), pid: 99 });
    await writeRecord({ v: 1, ticket: '14', pr: 8, head: HEAD, at: minutesAgo(1), pid: 98 });
    const notified: string[] = [];
    const r = rig({ tickets: [same(7, '12'), same(8, '14'), same(9, '13')], autoAdmit: false, alivePids: [98] });
    expect(await runAutoTicketPlanPass(optsFor(notified), new Set(), NOW, r.world)).toEqual([]);
    expect(r.starts).toHaveLength(0);
    expect(await recordOf('12')).toMatchObject({ ended: 'no-plan' });
    expect(await recordOf('14')).not.toHaveProperty('ended');
    const lines = await nobodyLines();
    expect(lines.map((l) => [l.pr, l.branch, l.head, l.outcome, l.plan])).toEqual([
      ['7', 'feature/x', HEAD, 'sent: ticket-plan-missing', 'plan-of-feature/x'],
    ]);
    expect(notified).toHaveLength(1);
  });

  it('writes the line for a lost record 11 minutes old, and reads 9 minutes as in flight', async () => {
    await writeRecord({ v: 1, ticket: '12', pr: 7, head: HEAD, at: minutesAgo(9) });
    const r = rig({ tickets: [same(7, '12'), same(9, '13')] });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world)).toEqual([]);
    expect(await recordOf('12')).not.toHaveProperty('start');
    expect(await nobodyLines()).toHaveLength(0);
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW + 2 * 60_000, r.world);
    expect(await recordOf('12')).toMatchObject({ start: 'lost' });
    expect((await nobodyLines()).map((l) => l.outcome)).toEqual(['sent: ticket-plan-missing']);
  });

  it('starts one ticket per pass, the lower PR number first, and none while that run lives', async () => {
    const r = rig({ tickets: [same(9, '13'), same(7, '12')], alive: true });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world)).toEqual(['12']);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW + 60_000, r.world)).toEqual([]);
    expect(r.starts).toHaveLength(1);
    expect(await recordOf('13')).toBe('none');
  });

  it('writes the nobody line once, across a second pass and a restart with the same run log', async () => {
    await writeRecord({ v: 1, ticket: '12', pr: 7, head: HEAD, at: minutesAgo(30), pid: 99 });
    const r = rig({ tickets: [same(7, '12')], autoAdmit: false });
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world);
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW + 1000, r.world);
    // A record whose write was lost after the line: the restart settles it and appends nothing.
    await writeRecord({ v: 1, ticket: '12', pr: 7, head: HEAD, at: minutesAgo(30), pid: 99 });
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW + 2000, rig({ tickets: [same(7, '12')], autoAdmit: false }).world);
    expect(await nobodyLines()).toHaveLength(1);
    expect(await recordOf('12')).toMatchObject({ ended: 'no-plan' });
  });

  it('settles start: failed for a refused start and logs it once; no nobody line', async () => {
    const logged = new Set<string>();
    const r = rig({ tickets: [same(7, '12')], startAnswer: 'refused' });
    expect(await runAutoTicketPlanPass(optsFor(), logged, NOW, r.world)).toEqual([]);
    await runAutoTicketPlanPass(optsFor(), logged, NOW + 1000, r.world);
    expect(r.starts).toHaveLength(1);
    expect(await recordOf('12')).toMatchObject({ start: 'failed' });
    expect([...logged].filter((k) => k.startsWith('start-failed'))).toEqual(['start-failed:12']);
    expect(await nobodyLines()).toHaveLength(0);
  });

  it('settles start: failed where the worktree cannot be made', async () => {
    const r = rig({ tickets: [same(7, '12')], treeFails: true });
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world);
    expect(r.starts).toHaveLength(0);
    expect(await recordOf('12')).toMatchObject({ start: 'failed' });
  });

  it('holds a ticket whose start record does not read, and logs it once', async () => {
    const file = path.join(repo, '.plot', 'state', 'ticket-plans', '12.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"v":1,"ticket":');
    const logged = new Set<string>();
    const r = rig({ tickets: [same(7, '12')] });
    await runAutoTicketPlanPass(optsFor(), logged, NOW, r.world);
    await runAutoTicketPlanPass(optsFor(), logged, NOW, r.world);
    expect(r.starts).toHaveLength(0);
    expect(fs.readFileSync(file, 'utf8')).toBe('{"v":1,"ticket":');
    expect([...logged]).toEqual(['record-held:12']);
  });

  it('starts nothing for a ticket whose finding cannot be read', async () => {
    const logged = new Set<string>();
    const r = rig({ tickets: [same(7, '12')], verdict: null });
    expect(await runAutoTicketPlanPass(optsFor(), logged, NOW, r.world)).toEqual([]);
    expect(await recordOf('12')).toBe('none');
    expect([...logged]).toEqual([`verdict-unread:12:${HEAD}`]);
  });

  it('passes a Jira key as Issue: PROJ-123 and matches a plan naming PROJ-123', async () => {
    const r = rig({ tickets: [same(7, 'PROJ-123')] });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW, r.world)).toEqual(['PROJ-123']);
    expect((r.prompts[0] ?? '').split('\n')).toContain('Issue: PROJ-123');
    await writeRecord({ v: 1, ticket: 'PROJ-123', pr: 7, head: HEAD, at: minutesAgo(30), pid: 99 });
    const planned = rig({
      tickets: [same(7, 'PROJ-123')],
      plans: { 'origin/main': { 'docs/plans/2026-12-09-fix.md': planText('PROJ-123') } },
    });
    await runAutoTicketPlanPass(optsFor(), new Set(), NOW, planned.world);
    expect(await recordOf('PROJ-123')).toMatchObject({ ended: 'plan-written' });
  });

  it('starts exactly one run on the pass after a person retry, and none on the pass after that', async () => {
    await writeRecord({ v: 1, ticket: '12', pr: 7, head: HEAD, at: minutesAgo(30), pid: 99, ended: 'no-plan' });
    const idle = rig({ tickets: [same(7, '12')] });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW, idle.world)).toEqual([]);
    const retried = await ticketPlanRetryAt(
      { caller: 'person', who: 'jwloka', records: ticketPlanRecordFile(repo), liveness: () => 'dead', planExists: async () => false, now: () => NOW },
      '12',
    );
    expect(retried).toMatchObject({ ok: true, by: 'jwloka' });
    expect(await recordOf('12')).toMatchObject({ ended: 'no-plan', retry: { by: 'jwloka' } });
    const r = rig({ tickets: [same(7, '12')] });
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW + 1000, r.world)).toEqual(['12']);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await recordOf('12')).not.toHaveProperty('retry');
    expect(await runAutoTicketPlanPass(optsFor(), new Set(), NOW + 2000, r.world)).toEqual([]);
    expect(r.starts).toHaveLength(1);
  });
});
