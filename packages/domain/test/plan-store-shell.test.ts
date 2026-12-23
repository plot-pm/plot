import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { branchOf, planOf, planStoreShell } from '../src/adapters/plan-store/plan-store-shell.ts';
import { shellContext } from '../src/adapters/scripts.ts';
import { isAnswered } from '../src/port-result.ts';

const REPO_ROOT = new URL('../../..', import.meta.url).pathname;

describe('planStoreShell — deferred_prs maps to deferredPrs', () => {
  it('carries the PR a deferred slice names, and keeps it in prs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-deferred-prs-'));
    try {
      const file = join(dir, '2026-10-09-deferred.md');
      writeFileSync(
        file,
        [
          '# Deferred',
          '',
          '## Status',
          '',
          '- **State:** Delivered',
          '',
          '## Slices',
          '',
          '### Shipped',
          '',
          '- `feature/alpha` — the work → #1423',
          '',
          '### Given up',
          '',
          '- `feature/beta` — not built <!-- deferred: closed on purpose --> → #1425',
          '',
        ].join('\n'),
      );
      const plan = await planStoreShell(shellContext(REPO_ROOT)).readPlan(file);
      if (!isAnswered(plan)) throw new Error('the adapter could not read the plan');
      expect(plan.value.prs).toEqual([1423, 1425]);
      expect(plan.value.deferredPrs).toEqual([1425]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('planStoreShell — Tracer: yes maps to tracer', () => {
  const plan = (status: string[], branchLine: string) =>
    ['# Plan', '', '## Status', '', '- **State:** Approved', ...status, '', '## Slices', '', '### Work', '', branchLine, ''].join('\n');

  it('reads the Tracer line and not the spike marker', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-tracer-'));
    try {
      const line = join(dir, '2026-11-04-line.md');
      const marker = join(dir, '2026-11-04-marker.md');
      writeFileSync(line, plan(['- **Tracer:** yes'], '- `feature/a` — work'));
      writeFileSync(marker, plan([], '- `feature/b` <!-- spike --> — work'));
      const store = planStoreShell(shellContext(REPO_ROOT));
      const withLine = await store.readPlan(line);
      const withMarker = await store.readPlan(marker);
      if (!isAnswered(withLine) || !isAnswered(withMarker)) throw new Error('the adapter could not read the plan');
      expect(withLine.value.tracer).toBe(true);
      expect(withMarker.value.tracer).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/**
 * `branchOf` renames one branch line from `plot-plan-meta.sh`'s wire shape into
 * the port's. `waits_on` is the field under test: the parser emits it only on a
 * branch line carrying a `<!-- waits: ... -->` annotation
 * (`plot-plan-meta.sh:677-688`), so a declared-none branch's line carries no key
 * at all rather than an empty string.
 */
describe('branchOf — waits_on maps to waitsOn', () => {
  it('carries the list as-is, in order, when the line declares several prerequisites', () => {
    expect(branchOf({ branch: 'feature/two', waits_on: ['bug/a', 'bug/b'] }).waitsOn).toEqual([
      'bug/a',
      'bug/b',
    ]);
  });

  it('wraps a legacy bare string from an older parser into a one-item list', () => {
    expect(branchOf({ branch: 'feature/two', waits_on: 'feature/one' }).waitsOn).toEqual([
      'feature/one',
    ]);
  });

  it('defaults to the empty list for a branch line that declares none', () => {
    expect(branchOf({ branch: 'feature/two' }).waitsOn).toEqual([]);
  });
});

/**
 * `planOf` renames `unread_branch_items` — a non-claim list item naming a
 * branch no claim reads — into `unreadBranchItems`, the same way it renames
 * every other wire field.
 */
describe('planOf — unread_branch_items maps to unreadBranchItems', () => {
  it('carries each item, defaulting an absent wave to the empty string', () => {
    expect(
      planOf({
        unread_branch_items: [
          { wave: 'Slice A', branch: 'bug/foo', line: '- bug/foo' },
          { branch: 'feature/bar', line: '- feature/bar' },
        ],
      }).unreadBranchItems,
    ).toEqual([
      { wave: 'Slice A', branch: 'bug/foo', line: '- bug/foo' },
      { wave: '', branch: 'feature/bar', line: '- feature/bar' },
    ]);
  });

  it('defaults to the empty list when the parser line carries no key', () => {
    expect(planOf({}).unreadBranchItems).toEqual([]);
  });
});

describe('planStoreShell — Base: maps to base', () => {
  const plan = (status: string[]) =>
    ['# Plan', '', '## Status', '', '- **State:** Approved', ...status, '', '## Slices', '', '### Work', '', '- `feature/a` — work', ''].join('\n');

  it('reads the Base line, and reads a plan without it as before', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-base-'));
    try {
      const withBase = join(dir, '2026-12-14-with.md');
      const without = join(dir, '2026-12-14-without.md');
      writeFileSync(withBase, plan(['- **Sprint:** s', '- **Base:** integration/x']));
      writeFileSync(without, plan(['- **Sprint:** s']));
      const store = planStoreShell(shellContext(REPO_ROOT));
      const a = await store.readPlan(withBase);
      const b = await store.readPlan(without);
      if (!isAnswered(a) || !isAnswered(b)) throw new Error('the adapter could not read the plans');
      expect(a.value.base).toBe('integration/x');
      expect(b.value.base).toBe('');
      const { base: _a, file: _fa, ...restA } = a.value;
      const { base: _b, file: _fb, ...restB } = b.value;
      expect(restA).toEqual(restB);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
