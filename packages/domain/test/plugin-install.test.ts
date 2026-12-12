import { describe, expect, it } from 'vitest';
import {
  applicablePlotInstall,
  marketplaceRefusal,
  pluginArtifact,
  pluginInstall,
  plotInstallRecords,
  runningFromMarketplace,
  type FoundArtifact,
  type PluginInstall,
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
    expect(applicablePlotInstall(records, REPO)).toEqual({ scope: 'user', installPath: USER, version: '' });
  });

  it('takes a project install for this repository over the user install', () => {
    const records = plotInstallRecords(
      registry([
        { scope: 'user', installPath: USER },
        { scope: 'project', installPath: PROJECT, projectPath: REPO },
      ]),
    );
    expect(applicablePlotInstall(records, REPO)).toEqual({ scope: 'project', installPath: PROJECT, version: '' });
  });

  it('takes a local install for this repository over a project one', () => {
    const records = plotInstallRecords(
      registry([
        { scope: 'project', installPath: PROJECT, projectPath: REPO },
        { scope: 'local', installPath: LOCAL, projectPath: REPO },
      ]),
    );
    expect(applicablePlotInstall(records, REPO)).toEqual({ scope: 'local', installPath: LOCAL, version: '' });
  });

  it("returns the record's version", () => {
    const records = plotInstallRecords(registry([{ scope: 'user', installPath: USER, version: '2.45.0' }]));
    expect(applicablePlotInstall(records, REPO)).toEqual({ scope: 'user', installPath: USER, version: '2.45.0' });
  });

  it("returns '' for a record with no string version", () => {
    const records = plotInstallRecords(registry([{ scope: 'user', installPath: USER, version: 2 }]));
    expect(applicablePlotInstall(records, REPO)?.version).toBe('');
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
    expect(actual).toEqual({ artifact: own, registry: 'installed', installPath: USER, version: '' });
  });

  it("names the applicable install's version", () => {
    const actual = pluginArtifact({
      registry: registry([{ scope: 'user', installPath: USER, version: '2.45.0' }]),
      repoRoot: REPO,
      exists: exists([own]),
      found: [marketplace],
    });
    expect(actual.version).toBe('2.45.0');
  });

  it('searches the newest cache copy over a marketplaces copy where there is no registry', () => {
    const older: FoundArtifact = { path: `${PROJECT}/x/board/board-server.mjs`, mtimeMs: 2, underMarketplaces: false };
    const cached: FoundArtifact = { path: `${USER}/x/board/board-server.mjs`, mtimeMs: 3, underMarketplaces: false };
    const newestMarket: FoundArtifact = { ...marketplace, mtimeMs: 9 };
    const actual = pluginArtifact({
      registry: null,
      repoRoot: REPO,
      exists: exists([]),
      found: [newestMarket, older, cached],
    });
    expect(actual).toEqual({ artifact: cached.path, registry: 'unread', installPath: '', version: '' });
  });

  it('searches the marketplaces copy last, where no other copy exists', () => {
    const actual = pluginArtifact({ registry: null, repoRoot: REPO, exists: exists([]), found: [marketplace] });
    expect(actual.artifact).toBe(MARKET);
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
    expect(actual).toEqual({ artifact: MARKET, registry: 'install-missing-artifact', installPath: USER, version: '' });
  });

  it('says no install applies, and searches', () => {
    const actual = pluginArtifact({
      registry: registry([{ scope: 'project', installPath: PROJECT, projectPath: '/work/other' }]),
      repoRoot: REPO,
      exists: exists([]),
      found: [marketplace],
    });
    expect(actual).toEqual({ artifact: MARKET, registry: 'no-install', installPath: '', version: '' });
  });

  it('answers no artifact where neither the install nor the search has one', () => {
    const actual = pluginArtifact({ registry: null, repoRoot: REPO, exists: exists([]), found: [] });
    expect(actual).toEqual({ artifact: '', registry: 'unread', installPath: '', version: '' });
  });
});

describe('pluginInstall', () => {
  it('answers all four fields for an applicable install', () => {
    expect(pluginInstall(registry([{ scope: 'user', installPath: USER, version: '2.45.0' }]), REPO)).toEqual({
      registry: 'installed',
      scope: 'user',
      installPath: USER,
      version: '2.45.0',
    });
  });

  it('answers unread for an unread registry, never no-install', () => {
    expect(pluginInstall(null, REPO)).toEqual({ registry: 'unread', scope: '', installPath: '', version: '' });
  });

  it('answers other-install where only another repository has a project install', () => {
    const reading = registry([{ scope: 'project', installPath: PROJECT, projectPath: '/work/other' }]);
    expect(pluginInstall(reading, REPO)).toEqual({ registry: 'other-install', scope: '', installPath: '', version: '' });
  });

  it('answers no-install where the registry holds no Plot record', () => {
    expect(pluginInstall({ version: 2, plugins: {} }, REPO).registry).toBe('no-install');
    expect(pluginInstall({ version: 2, plugins: { 'essentials@m': [{ scope: 'user', installPath: USER }] } }, REPO).registry).toBe(
      'no-install',
    );
  });
});

describe('runningFromMarketplace', () => {
  it('is true under <plugins>/marketplaces/<m>/', () => {
    expect(runningFromMarketplace('/plugins/marketplaces/plot-marketplace/skills/plot/scripts', '/plugins')).toBe(true);
    expect(runningFromMarketplace('/plugins/marketplaces/m/skills/plot/scripts', '/plugins/')).toBe(true);
  });

  it('is false under cache/, for a checkout, and for the marketplaces directory itself', () => {
    expect(runningFromMarketplace('/plugins/cache/plot-marketplace/plot/2.45.0/skills/plot/scripts', '/plugins')).toBe(false);
    expect(runningFromMarketplace('/work/repo/skills/plot/scripts', '/plugins')).toBe(false);
    expect(runningFromMarketplace('/plugins/marketplaces', '/plugins')).toBe(false);
    expect(runningFromMarketplace('/plugins-other/marketplaces/m/skills', '/plugins')).toBe(false);
    expect(runningFromMarketplace('/plugins/marketplaces/m/skills', '')).toBe(false);
  });
});

describe('marketplaceRefusal', () => {
  const SCRIPT = '/plugins/marketplaces/plot-marketplace/skills/plot/scripts/plot-host.sh';
  const installed: PluginInstall = { registry: 'installed', scope: 'user', installPath: USER, version: '2.45.0' };

  it('names the installed copy where the registry answers installed', () => {
    expect(marketplaceRefusal(SCRIPT, '/plugins', installed)).toBe(
      'plot: running from the marketplace checkout /plugins/marketplaces/plot-marketplace; ' +
        `run ${USER}/skills/plot/scripts/plot-host.sh (plot@plot-marketplace 2.45.0, user scope)`,
    );
  });

  it('refuses nothing for every other registry word, and nothing outside a checkout', () => {
    for (const registry of ['unread', 'no-install', 'other-install'] as const) {
      expect(marketplaceRefusal(SCRIPT, '/plugins', { registry, scope: '', installPath: '', version: '' })).toBe('');
    }
    expect(marketplaceRefusal(`${USER}/skills/plot/scripts/plot-host.sh`, '/plugins', installed)).toBe('');
  });
});
