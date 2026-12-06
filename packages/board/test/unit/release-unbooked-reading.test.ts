import { afterEach, describe, expect, it } from 'vitest';
import type { Finding } from '@plot-pm/domain';
import type { FleetdHeartbeat } from '@plot-pm/domain/entities/fleetd-heartbeat';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { failed } from '@plot-pm/domain';
import { releaseFinishRecordFile, releaseFinishRecordPath } from '@plot-pm/domain/adapters';
import type { StateHome } from '@plot-pm/domain/entities/state-home';
import { RELEASE_FINISH_RECORD_VERSION } from '@plot-pm/domain/entities/release-finish-record';
import type { ReleaseFinishRecordStore } from '@plot-pm/domain/ports/release-finish-record';
import type { BuildBoardOptions } from '../../src/server/board.js';
import {
  RELEASE_UNBOOKED_READ_MS,
  forgetReleaseUnbooked,
  releasePrOfTag,
  releaseUnbookedFor,
} from '../../src/server/release-unbooked-reading.js';
import { execFileSync } from 'node:child_process';
import { bookReleasedAction, unbookedReleaseRow } from '@plot-pm/domain/rules/delivery-row-form';
import { releaseUnbookedEvidence, type ReleaseUnbooked } from '@plot-pm/domain/rules/release-unbooked';
import { ReleaseUnbookedShownSchema } from '../../src/contract/schema.js';

const NOW = Date.parse('2026-11-24T12:00:00Z');
const live = { beatAt: NOW - 1_000 } as unknown as FleetdHeartbeat;
const stale = { beatAt: NOW - 3_600_000 } as unknown as FleetdHeartbeat;
const owed = { version: 'v2.36.0', plans: ['alpha'], sprintOpen: null, sprintHeld: null };
const held: Finding = {
  monitor: 'ReleaseMonitor', branch: 'release', worktree: '', finding: 'release unbooked',
  since: '2026-11-24T10:00:00Z', evidence: 'v2.36.0: 1 plan(s) unbooked (alpha)', measuredAt: '2026-11-24T10:00:00Z',
};
const opts = (findings?: readonly Finding[] | null): BuildBoardOptions =>
  ({ repoRoot: '/repo', scriptsDir: '/s', ...(findings === undefined ? {} : { channelFindings: () => findings }) }) as unknown as BuildBoardOptions;

afterEach(() => forgetReleaseUnbooked());

describe('releaseUnbookedFor', () => {
  it('takes fleetd\'s finding while its heartbeat is live and the hub holds the findings', async () => {
    let asked = 0;
    const shown = await releaseUnbookedFor(opts([held]), live, NOW, async () => { asked += 1; return 'none'; });
    expect(shown).toEqual({ answer: owed, source: 'fleetd', lastFinish: null });
    expect(asked).toBe(0);
  });

  it('asks the rule itself where fleetd\'s heartbeat is stale, absent, or the hub link is down', async () => {
    const own = async () => owed;
    expect(await releaseUnbookedFor(opts([held]), stale, NOW, own)).toEqual({ answer: owed, source: 'board', lastFinish: null });
    forgetReleaseUnbooked();
    expect(await releaseUnbookedFor(opts([held]), null, NOW, own)).toEqual({ answer: owed, source: 'board', lastFinish: null });
    forgetReleaseUnbooked();
    expect(await releaseUnbookedFor(opts(null), live, NOW, own)).toEqual({ answer: owed, source: 'board', lastFinish: null });
  });

  it('reuses its own reading for the read interval, and asks again after it or after a forget', async () => {
    let asked = 0;
    const own = async () => { asked += 1; return owed; };
    await releaseUnbookedFor(opts(), null, NOW, own);
    await releaseUnbookedFor(opts(), null, NOW + RELEASE_UNBOOKED_READ_MS - 1, own);
    expect(asked).toBe(1);
    await releaseUnbookedFor(opts(), null, NOW + RELEASE_UNBOOKED_READ_MS, own);
    expect(asked).toBe(2);
    forgetReleaseUnbooked('/repo');
    await releaseUnbookedFor(opts(), null, NOW + RELEASE_UNBOOKED_READ_MS, own);
    expect(asked).toBe(3);
  });

  it('answers unaskable where its own reading throws, never none', async () => {
    const shown = await releaseUnbookedFor(opts(), null, NOW, async () => { throw new Error('git failed'); });
    expect(shown).toEqual({ answer: 'unaskable', source: 'board', lastFinish: null });
  });

  describe('a release whose open sprint unfinished Must plans hold', () => {
    const heldOpen: ReleaseUnbooked = {
      version: 'v2.36.0', plans: [], sprintOpen: 'w47', sprintHeld: { slug: 'w47', musts: ['m1', 'm2'] },
    };
    const REASON = 'sprint w47 held open by unfinished Must: m1, m2; close it with /plot-sprint close';

    it('keeps sprintHeld through the wire schema', () => {
      const parsed = ReleaseUnbookedShownSchema.parse({ answer: heldOpen, source: 'board', lastFinish: null });
      expect(parsed.answer).toEqual(heldOpen);
    });

    it('reads null for an answer that carries no sprintHeld', () => {
      const parsed = ReleaseUnbookedShownSchema.parse({ answer: { version: 'v2.36.0', plans: [], sprintOpen: 'w47' }, source: 'fleetd' });
      expect(parsed.answer).toEqual({ version: 'v2.36.0', plans: [], sprintOpen: 'w47', sprintHeld: null });
    });

    it('gives the same disabled button from fleetd\'s finding and from the board\'s own reading', async () => {
      const finding: Finding = { ...held, evidence: releaseUnbookedEvidence(heldOpen) };
      const fromFleetd = await releaseUnbookedFor(opts([finding]), live, NOW, async () => 'none');
      forgetReleaseUnbooked();
      const fromBoard = await releaseUnbookedFor(opts(), null, NOW, async () => heldOpen);
      const rows = [fromFleetd, fromBoard].map((shown) => {
        const wire = ReleaseUnbookedShownSchema.parse(JSON.parse(JSON.stringify(shown)));
        if (typeof wire.answer === 'string') throw new Error(wire.answer);
        return unbookedReleaseRow(wire.answer);
      });
      expect([fromFleetd.source, fromBoard.source]).toEqual(['fleetd', 'board']);
      for (const row of rows) {
        expect(row.names).toBe('sprint w47 held open');
        expect(row.action).toEqual({ ...bookReleasedAction(heldOpen), enabled: false, reason: REASON });
      }
    });
  });

  describe('the last finish', () => {
    const homes: string[] = [];
    afterEach(() => {
      for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
    });
    const recorded = async (): Promise<{ home: StateHome; records: ReleaseFinishRecordStore }> => {
      const home = mkdtempSync(path.join(tmpdir(), 'plot-unbooked-finish-')) as StateHome;
      homes.push(home);
      const records = releaseFinishRecordFile(home);
      await records.write({
        v: RELEASE_FINISH_RECORD_VERSION, version: 'v2.36.0', at: '2026-11-24T11:00:00.000Z', caller: 'person',
        outcome: 'refused', reason: 'tag-absent', booked: [], notes: [], sprintClosed: null,
      });
      return { home, records };
    };

    it('carries the owed release\'s last finish read from its file', async () => {
      const { records } = await recorded();
      const shown = await releaseUnbookedFor(opts(), null, NOW, async () => owed, records);
      expect(shown).toEqual({
        answer: owed,
        source: 'board',
        lastFinish: { at: '2026-11-24T11:00:00.000Z', outcome: 'refused', reason: 'tag-absent' },
      });
    });

    it('gives null where the record read fails', async () => {
      const broken: ReleaseFinishRecordStore = { read: async () => failed(), write: async () => failed<void>() };
      expect((await releaseUnbookedFor(opts(), null, NOW, async () => owed, broken)).lastFinish).toBeNull();
    });

    it('changes no answer when the file is deleted, only the missing last finish', async () => {
      const { home, records } = await recorded();
      const own = async () => owed;
      const withFile = await releaseUnbookedFor(opts(), null, NOW, own, records);
      rmSync(releaseFinishRecordPath(home, 'v2.36.0'));
      forgetReleaseUnbooked();
      const without = await releaseUnbookedFor(opts(), null, NOW, own, records);
      expect(without.answer).toEqual(withFile.answer);
      expect(without.source).toBe(withFile.source);
      expect(withFile.lastFinish).not.toBeNull();
      expect(without.lastFinish).toBeNull();
    });

    describe('the release PR\'s record', () => {
      const prRecord = {
        v: RELEASE_FINISH_RECORD_VERSION, version: 'pr-3825', at: '2026-11-24T10:30:00.000Z', caller: 'person' as const,
        outcome: 'refused' as const, reason: 'version-unread', booked: [], notes: [], sprintClosed: null,
      };
      const withPrRecord = async (): Promise<{ home: StateHome; records: ReleaseFinishRecordStore }> => {
        const home = mkdtempSync(path.join(tmpdir(), 'plot-unbooked-finish-')) as StateHome;
        homes.push(home);
        const records = releaseFinishRecordFile(home);
        await records.write(prRecord);
        return { home, records };
      };
      const named = (pr: number | null) => {
        const asked: string[] = [];
        return { asked, of: async (version: string) => { asked.push(version); return pr; } };
      };

      it('shows the PR record of the version\'s release PR where no version record reads', async () => {
        const { records } = await withPrRecord();
        const pr = named(3825);
        const shown = await releaseUnbookedFor(opts(), null, NOW, async () => owed, records, pr.of);
        expect(shown.lastFinish).toEqual({ at: '2026-11-24T10:30:00.000Z', outcome: 'refused', reason: 'version-unread' });
        expect(pr.asked).toEqual(['v2.36.0']);
      });

      it('shows the version record where both exist, and asks for no release PR', async () => {
        const { records } = await withPrRecord();
        await records.write({
          v: RELEASE_FINISH_RECORD_VERSION, version: 'v2.36.0', at: '2026-11-24T11:00:00.000Z', caller: 'person',
          outcome: 'refused', reason: 'tag-absent', booked: [], notes: [], sprintClosed: null,
        });
        const pr = named(3825);
        const shown = await releaseUnbookedFor(opts(), null, NOW, async () => owed, records, pr.of);
        expect(shown.lastFinish).toEqual({ at: '2026-11-24T11:00:00.000Z', outcome: 'refused', reason: 'tag-absent' });
        expect(pr.asked).toEqual([]);
      });

      it('shows no last finish where the release PR does not read, its reader throws, or another PR is named', async () => {
        const { records } = await withPrRecord();
        expect((await releaseUnbookedFor(opts(), null, NOW, async () => owed, records, named(null).of)).lastFinish).toBeNull();
        forgetReleaseUnbooked();
        const throwing = async (): Promise<number | null> => { throw new Error('git failed'); };
        expect((await releaseUnbookedFor(opts(), null, NOW, async () => owed, records, throwing)).lastFinish).toBeNull();
        forgetReleaseUnbooked();
        expect((await releaseUnbookedFor(opts(), null, NOW, async () => owed, records, named(3826).of)).lastFinish).toBeNull();
      });

      it('shows no PR record where the version record\'s read fails', async () => {
        const { records } = await withPrRecord();
        const versionFails: ReleaseFinishRecordStore = {
          read: async (key) => (key === 'v2.36.0' ? failed() : records.read(key)),
          write: records.write,
        };
        const pr = named(3825);
        expect((await releaseUnbookedFor(opts(), null, NOW, async () => owed, versionFails, pr.of)).lastFinish).toBeNull();
        expect(pr.asked).toEqual([]);
      });
    });

    it('reads no record where no release is owed', async () => {
      const { records } = await recorded();
      expect((await releaseUnbookedFor(opts(), null, NOW, async () => 'none', records)).lastFinish).toBeNull();
    });
  });
});

describe('releasePrOfTag', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });

  it('names the release PR from the subject of the commit a version tag resolves to', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'plot-release-pr-of-tag-'));
    roots.push(root);
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'commit', '-q', '--allow-empty', '-m', 'release: 2.36.0');
    git(root, 'commit', '-q', '--allow-empty', '-m', 'Merge pull request #3825 from plot-pm/changeset-release/main');
    git(root, 'tag', 'v2.36.0');
    git(root, 'commit', '-q', '--allow-empty', '-m', 'Merge pull request #3826 from plot-pm/bug/x');
    git(root, 'tag', 'v2.37.0');
    const prOf = releasePrOfTag({ repoRoot: root, scriptsDir: '/s' } as unknown as BuildBoardOptions);

    expect(await prOf('v2.36.0')).toBe(3825);
    expect(await prOf('v2.37.0')).toBeNull();
    expect(await prOf('v9.9.9')).toBeNull();
    expect(await prOf('../x')).toBeNull();
  });
});
