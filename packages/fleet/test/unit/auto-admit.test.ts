import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { answered, failed } from '@plot-pm/domain';
import { runLogFile } from '@plot-pm/domain/adapters';
import type { TicketRecord } from '@plot-pm/domain/entities/ticket-record';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import type { AdmissionCandidate } from '@plot-pm/domain/rules/admission-candidates';
import { removeTree } from '../rm-tree.mjs';
import { admitTimeoutMs, runAutoAdmitPass, type AdmitRun, type AdmitWorld } from '../../src/shared/auto-admit.js';

const HEAD = 'a'.repeat(40);
const NOW = Date.parse('2026-12-09T12:00:00Z');

const plan = (state: string, issue: string, slices = ''): string =>
  ['# A plan', '', '## Status', '', `- **State:** ${state}`, `- **Issue:** ${issue}`, '', '## Done when', '', '- done', '', '## Slices', '', slices].join('\n');

const sprint = (should: string[] = [], deferred: string[] = []): string =>
  [
    '# Sprint W50',
    '',
    '- **State:** Active',
    '',
    '### Must Have',
    '',
    '- [ ] [item-plan] The item',
    '',
    '### Should Have',
    '',
    ...should,
    '',
    '### Could Have',
    '',
    '### Deferred',
    '',
    ...deferred,
    '',
    '## Notes',
    '',
    '### Opened tickets',
    '',
    '- 2026-12-08: Opened ticket #12 from slice feature/item-slice',
    '',
  ].join('\n');

const record = (routes: Record<string, 'same-sprint' | 'next-sprint'> = { [HEAD]: 'same-sprint' }): TicketRecord => ({
  v: 1,
  pr: 12,
  ticket: 'opened',
  id: '#12',
  heads: [HEAD],
  routes,
});

interface Rig {
  tickets?: TicketRecord[];
  sprint?: string;
  autoAdmit?: boolean;
  answer?: AdmitRun;
}

let repo = '';
let home = '';
let runLog: RunLog;

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-auto-admit-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-auto-admit-home-'));
  runLog = runLogFile({ home });
});

afterEach(() => {
  removeTree(repo);
  removeTree(home);
});

const optsFor = () => ({ repoRoot: repo, scriptsDir: '/nonexistent', runLog, planOf: async () => '' });

const rig = (o: Rig = {}) => {
  const calls: AdmissionCandidate[] = [];
  const reads: string[] = [];
  const files: Record<string, string> = {
    'docs/plans/2026-12-01-item-plan.md': plan('Approved', '#5', '### Only\n\n- `feature/item-slice` — the slice.\n'),
    'docs/plans/2026-12-09-fix-finding.md': plan('Approved', '#12'),
    'docs/sprints/2026-W50-s.md': o.sprint ?? sprint(),
  };
  const tickets = o.tickets ?? [record()];
  const world: AdmitWorld = {
    autoAdmit: () => o.autoAdmit ?? true,
    ticketPrs: async () => {
      reads.push('ticketPrs');
      return tickets.map((t) => t.pr);
    },
    tickets: () => ({
      read: async (pr: number) => {
        reads.push(`ticket:${pr}`);
        return answered(tickets.find((t) => t.pr === pr) ?? ('none' as const));
      },
    }),
    refs: () => ({
      defaultBranch: async () => {
        reads.push('defaultBranch');
        return answered('main');
      },
      listBlobs: async (ref: string, dir: string) =>
        ref === 'origin/main'
          ? answered(Object.keys(files).filter((f) => f.startsWith(`${dir}/`)).map((f) => ({ mode: '100644', sha: f, path: f })))
          : failed(),
      readBlobs: async (shas: readonly string[]) => answered(new Map(shas.map((s) => [s, files[s]!]))),
    }),
    config: (_opts, _key, fallback) => fallback,
    admit: async (_opts, c) => {
      calls.push(c);
      return o.answer ?? { stdout: `admitted ${c.slug}\n`, stderr: '', code: 0 };
    },
  };
  return { world, calls, reads };
};

const lines = async () => {
  const read = await runLog.read();
  return read.ok ? read.value : [];
};

const REFUSED: AdmitRun = { stdout: '', stderr: 'done-when-missing\tplan fix-finding has no Done when section\n', code: 1 };

describe('runAutoAdmitPass', () => {
  it('an Approved plan whose Issue names PR 12s ticket, every head routed same-sprint, gets one admit call and one route line', async () => {
    const r = rig();
    expect(await runAutoAdmitPass(optsFor(), new Set(), NOW, r.world)).toEqual(['fix-finding']);
    expect(r.calls).toEqual([{ slug: 'fix-finding', plan: '2026-12-09-fix-finding', pr: 12, head: HEAD, sprint: 's' }]);
    expect(await lines()).toEqual([
      {
        plan: '2026-12-09-fix-finding',
        branch: '',
        pr: '12',
        head: HEAD,
        step: 'route',
        outcome: 'same-sprint HIGH: admitted fix-finding to s',
        at: new Date(NOW).toISOString(),
      },
    ]);
  });

  it('with Auto-admit off, calls nothing and reads no ticket record', async () => {
    const r = rig({ autoAdmit: false });
    expect(await runAutoAdmitPass(optsFor(), new Set(), NOW, r.world)).toEqual([]);
    expect(r.calls).toEqual([]);
    expect(r.reads).toEqual([]);
    expect(await lines()).toEqual([]);
  });

  it('a second pass, after the plan joined the sprint, calls nothing', async () => {
    const logged = new Set<string>();
    const first = rig();
    await runAutoAdmitPass(optsFor(), logged, NOW, first.world);
    const second = rig({ sprint: sprint(['- [ ] [fix-finding] Fix the finding']) });
    expect(await runAutoAdmitPass(optsFor(), logged, NOW + 60_000, second.world)).toEqual([]);
    expect(second.calls).toEqual([]);
    expect(await lines()).toHaveLength(1);
  });

  it('a plan on a struck sprint line gets no admit call', async () => {
    const r = rig({ sprint: sprint(['- [ ] ~~[fix-finding] Fix the finding~~ (removed by a person)']) });
    expect(await runAutoAdmitPass(optsFor(), new Set(), NOW, r.world)).toEqual([]);
    expect(r.calls).toEqual([]);
    expect(await lines()).toEqual([]);
  });

  it('a refused admit logs once, and not again on the next pass or after a restart with the same run log', async () => {
    const logged = new Set<string>();
    const r = rig({ answer: REFUSED });
    await runAutoAdmitPass(optsFor(), logged, NOW, r.world);
    await runAutoAdmitPass(optsFor(), logged, NOW + 60_000, r.world);
    await runAutoAdmitPass(optsFor(), new Set(), NOW + 120_000, r.world);
    expect(r.calls).toHaveLength(3);
    expect(await lines()).toEqual([
      {
        plan: '2026-12-09-fix-finding',
        branch: '',
        pr: '12',
        head: HEAD,
        step: 'admit',
        outcome: 'refused done-when-missing: plan fix-finding has no Done when section',
        at: new Date(NOW).toISOString(),
      },
    ]);
  });

  it('a refusal with another reason logs its own line', async () => {
    const logged = new Set<string>();
    await runAutoAdmitPass(optsFor(), logged, NOW, rig({ answer: REFUSED }).world);
    await runAutoAdmitPass(optsFor(), logged, NOW, rig({ answer: { stdout: '', stderr: 'push-locked\tthe push lock was held\n', code: 1 } }).world);
    expect((await lines()).map((l) => l.outcome)).toEqual([
      'refused done-when-missing: plan fix-finding has no Done when section',
      'refused push-locked: the push lock was held',
    ]);
  });

  it('reads the exit code, not the emptiness of stdout', async () => {
    const r = rig({ answer: { stdout: 'something\n', stderr: 'oops', code: 2 } });
    expect(await runAutoAdmitPass(optsFor(), new Set(), NOW, r.world)).toEqual([]);
    expect((await lines()).map((l) => [l.step, l.outcome])).toEqual([['admit', 'refused failed: oops']]);
  });

  it('a state home with no ticket record for PR 12 gets no admit call and no log line', async () => {
    const r = rig({ tickets: [] });
    expect(await runAutoAdmitPass(optsFor(), new Set(), NOW, r.world)).toEqual([]);
    expect(r.calls).toEqual([]);
    expect(r.reads).not.toContain('defaultBranch');
    expect(await lines()).toEqual([]);
  });

  it('a record routing a head next-sprint gets no admit call', async () => {
    const r = rig({ tickets: [record({ [HEAD]: 'next-sprint' })] });
    expect(await runAutoAdmitPass(optsFor(), new Set(), NOW, r.world)).toEqual([]);
    expect(r.calls).toEqual([]);
  });
});

describe('admitTimeoutMs', () => {
  it('outlasts the push lock take plus the work around it', () => {
    expect(admitTimeoutMs({})).toBe((120 + 600 + 60 + 300) * 1000);
    expect(admitTimeoutMs({ PLOT_PUSH_LOCK_WAIT: '900', PLOT_PUSH_LOCK_STALE_S: '30' })).toBe((900 + 30 + 60 + 300) * 1000);
    expect(admitTimeoutMs({ PLOT_PUSH_LOCK_WAIT: 'x' })).toBe((120 + 600 + 60 + 300) * 1000);
  });
});
