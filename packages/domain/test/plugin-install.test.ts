import { describe, expect, it } from 'vitest';
import {
  applicablePlotInstall,
  pluginArtifact,
  plotInstallRecords,
  type FoundArtifact,
} from '../src/rules/plugin-install.js';

const REPO = '/work/repo';
const USER = '/plugins/cache/plot-marketplace/plot/2.45.0';
const PROJECT = '/plugins/cache/plot-marketplace/plot/2.38.0';
const LOCAL = '/plugins/cache/plot-marketplace/plot/2.40.0';
const MARKET = '/plugins/marketplaces/plot-marketplace/skills/plot/scripts/board/board-server.mjs';

const registry = (entries: unknown[]): unknown => ({
  version: 2,
  plugins: { 'other@elsewhere': [{ scope: 'user', installPath: '/other' }], 'plot@plot-marketplace': entries },
});

const marketplace: FoundArtifact = { path: MARKET, mtimeMs: 1, underMarketplaces: true };

describe('applicablePlotInstall', () => {
  it('takes the user install where nothing more specific applies', () => {
    const records = plotInstallRecords(registry([{ scope: 'user', installPath: USER }]));
    expect(applicablePlotInstall(records, REPO)).toEqual({ scope: 'user', installPath: USER });
  });

  it('takes a project install for this repository over the user install', () => {
    const records = plotInstallRecords(
      registry([
        { scope: 'user', installPath: USER },
        { scope: 'project', installPath: PROJECT, projectPath: REPO },
      ]),
    );
    expect(applicablePlotInstall(records, REPO)).toEqual({ scope: 'project', installPath: PROJECT });
  });

  it('takes a local install for this repository over a project one', () => {
    const records = plotInstallRecords(
      registry([
        { scope: 'project', installPath: PROJECT, projectPath: REPO },
        { scope: 'local', installPath: LOCAL, projectPath: REPO },
      ]),
    );
    expect(applicablePlotInstall(records, REPO)).toEqual({ scope: 'local', installPath: LOCAL });
  });

  it('ignores a project install for another repository', () => {
    const records = plotInstallRecords(registry([{ scope: 'project', installPath: PROJECT, projectPath: '/work/other' }]));
    expect(applicablePlotInstall(records, REPO)).toBeNull();
  });

  it('reads no record from a registry of another shape', () => {
    expect(plotInstallRecords(null)).toEqual([]);
    expect(plotInstallRecords({ plugins: [] })).toEqual([]);
    expect(plotInstallRecords({ plugins: { 'plot@x': 'not a list' } })).toEqual([]);
  });
});

describe('pluginArtifact', () => {
  const exists = (present: string[]) => (path: string) => present.includes(path);
  const own = `${USER}/skills/plot/scripts/board/board-server.mjs`;

  it("answers the applicable install's artifact over the marketplace checkout", () => {
    const actual = pluginArtifact({
      registry: registry([{ scope: 'user', installPath: USER }]),
      repoRoot: REPO,
      exists: exists([own]),
      found: [marketplace],
    });
    expect(actual).toEqual({ artifact: own, registry: 'installed', installPath: USER });
  });

  it('searches, marketplace first, where there is no registry', () => {
    const cached: FoundArtifact = { path: `${USER}/x/board/board-server.mjs`, mtimeMs: 9, underMarketplaces: false };
    const actual = pluginArtifact({ registry: null, repoRoot: REPO, exists: exists([]), found: [cached, marketplace] });
    expect(actual).toEqual({ artifact: MARKET, registry: 'unread', installPath: '' });
  });

  it('searches by newest mtime, never lexically, where there is no marketplace copy', () => {
    const older: FoundArtifact = { path: '/p/cache/2.5.0/board/board-server.mjs', mtimeMs: 1, underMarketplaces: false };
    const newer: FoundArtifact = { path: '/p/cache/2.10.0/board/board-server.mjs', mtimeMs: 2, underMarketplaces: false };
    const actual = pluginArtifact({ registry: null, repoRoot: REPO, exists: exists([]), found: [newer, older] });
    expect(actual.artifact).toBe(newer.path);
  });

  it('names the install whose artifact is missing, and searches', () => {
    const actual = pluginArtifact({
      registry: registry([{ scope: 'user', installPath: USER }]),
      repoRoot: REPO,
      exists: exists([]),
      found: [marketplace],
    });
    expect(actual).toEqual({ artifact: MARKET, registry: 'install-missing-artifact', installPath: USER });
  });

  it('says no install applies, and searches', () => {
    const actual = pluginArtifact({
      registry: registry([{ scope: 'project', installPath: PROJECT, projectPath: '/work/other' }]),
      repoRoot: REPO,
      exists: exists([]),
      found: [marketplace],
    });
    expect(actual).toEqual({ artifact: MARKET, registry: 'no-install', installPath: '' });
  });

  it('answers no artifact where neither the install nor the search has one', () => {
    const actual = pluginArtifact({ registry: null, repoRoot: REPO, exists: exists([]), found: [] });
    expect(actual).toEqual({ artifact: '', registry: 'unread', installPath: '' });
  });
});
