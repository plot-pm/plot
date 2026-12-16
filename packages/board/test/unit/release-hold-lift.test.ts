// The lift a refused release approval runs: it lifts the person release hold on
// the refused head and keeps a hold on another head.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answered } from '@plot-pm/domain';
import { releaseHoldPersonAt } from '@plot-pm/domain/adapters/release-hold-person/release-hold-person-file';
import type { ReleaseHoldPorts } from '@plot-pm/domain/workflows/release-hold';
import { releaseHoldLiftFor } from '../../src/server/release-hold-lift.ts';

const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const NOW = Date.parse('2026-12-01T10:00:30.000Z');

describe('releaseHoldLiftFor', () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'release-hold-lift-')); });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  const holdFile = () => path.join(root, 'release-hold-person.json');
  // The lift reads the person hold only while it holds, which needs PR 7's OPEN release row.
  const holdPorts = (rowHead = SHA): ReleaseHoldPorts => ({
    caller: 'person', who: 'jwloka', store: releaseHoldPersonAt(holdFile()),
    rows: async () => answered([{
      number: 7, head: 'changeset-release/main', base: 'main', state: 'OPEN', draft: false,
      checks: 'green', review: '', url: 'u', headSha: rowHead, checksSha: rowHead, ciChecks: 'green',
    }]),
    defaultBranchName: async () => answered('main'), checksWaitMs: 3_600_000, now: () => NOW,
  });
  const held = (head = SHA) => writeFileSync(holdFile(), JSON.stringify({ v: 1, pr: 7, act: 'hold', head, at: '2026-12-01T10:00:00.000Z', by: 'jwloka', boundMs: 120_000 }));
  const act = () => JSON.parse(readFileSync(holdFile(), 'utf8')).act as string;
  const opts = () => ({ host: '127.0.0.1', port: 4399, repoRoot: root, scriptsDir: '/nonexistent' }) as never;

  it('lifts the hold on the refused head', async () => {
    held();
    await releaseHoldLiftFor(holdPorts())(opts(), SHA, 'person');
    expect(act()).toBe('lift');
  });

  it('keeps a hold on another head', async () => {
    held(OTHER_SHA);
    await releaseHoldLiftFor(holdPorts('c'.repeat(40)))(opts(), SHA, 'person');
    expect(act()).toBe('hold');
  });
});
