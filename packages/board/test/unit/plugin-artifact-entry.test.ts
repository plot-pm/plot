import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { answered, unaskable } from '@plot-pm/domain';
import type { PluginRegistry } from '@plot-pm/domain/ports/plugin-registry';
import { EXIT, run } from '../../src/server/entry/plugin-artifact.ts';

/**
 * THE ENTRY IS AN ADAPTER AND THESE TEST THE ADAPTATION: the disk reads and the
 * wire. `pluginArtifact`'s precedence is asserted in the domain, once. What can
 * only fail here is the line bash reads — four tab-separated fields, `-` for an
 * empty one, because two tabs in a row collapse under bash's `read`.
 */

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const pluginRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'plot-plugin-artifact-'));
  roots.push(root);
  return root;
};

const artifactUnder = (root: string, ...dirs: string[]): string => {
  const board = join(root, ...dirs, 'skills', 'plot', 'scripts', 'board');
  mkdirSync(board, { recursive: true });
  writeFileSync(join(board, 'board-server.mjs'), '// artifact\n');
  return join(board, 'board-server.mjs');
};

const answerOf = (args: string[], registry?: PluginRegistry): { code: number; out: string } => {
  let out = '';
  const code = run(
    args,
    (s) => {
      out += s;
    },
    registry,
  );
  return { code, out };
};

describe('plot-plugin-artifact entry', () => {
  it('prints the installed artifact and its installPath', () => {
    const root = pluginRoot();
    artifactUnder(root, 'marketplaces', 'plot-marketplace');
    const installed = artifactUnder(root, 'cache', 'plot-marketplace', 'plot', '2.45.0');
    const installPath = join(root, 'cache', 'plot-marketplace', 'plot', '2.45.0');
    writeFileSync(
      join(root, 'installed_plugins.json'),
      JSON.stringify({
        version: 2,
        plugins: { 'plot@plot-marketplace': [{ scope: 'user', installPath, version: '2.45.0' }] },
      }),
    );
    expect(answerOf(['/work/repo', root])).toEqual({
      code: EXIT.ok,
      out: `installed\t${installed}\t${installPath}\t2.45.0\n`,
    });
  });

  it('writes `-` for every empty field', () => {
    const root = pluginRoot();
    expect(answerOf(['/work/repo', root])).toEqual({ code: EXIT.ok, out: 'unread\t-\t-\t-\n' });
  });

  it('reads the registry through the port, not the file', () => {
    const root = pluginRoot();
    const installed = artifactUnder(root, 'cache', 'plot-marketplace', 'plot', '2.46.0');
    const installPath = join(root, 'cache', 'plot-marketplace', 'plot', '2.46.0');
    // The plugin root holds no `installed_plugins.json`: only the fake port names the install.
    const port: PluginRegistry = {
      read: () =>
        answered({ plugins: { 'plot@m': [{ scope: 'user', installPath, version: '2.46.0' }] } }),
    };
    expect(answerOf(['/work/repo', root], port).out).toBe(`installed\t${installed}\t${installPath}\t2.46.0\n`);
  });

  it('answers unread where the port cannot read the registry, though a file exists', () => {
    const root = pluginRoot();
    const installPath = join(root, 'cache', 'plot-marketplace', 'plot', '2.45.0');
    artifactUnder(root, 'cache', 'plot-marketplace', 'plot', '2.45.0');
    writeFileSync(
      join(root, 'installed_plugins.json'),
      JSON.stringify({ plugins: { 'plot@m': [{ scope: 'user', installPath, version: '2.45.0' }] } }),
    );
    const port: PluginRegistry = { read: () => unaskable('unread') };
    expect(answerOf(['/work/repo', root], port).out.split('\t')[0]).toBe('unread');
  });

  it('searches the marketplace copy where the registry does not parse', () => {
    const root = pluginRoot();
    const market = artifactUnder(root, 'marketplaces', 'plot-marketplace');
    writeFileSync(join(root, 'installed_plugins.json'), '{ not json');
    expect(answerOf(['/work/repo', root]).out).toBe(`unread\t${market}\t-\t-\n`);
  });

  it('prints the own board named as the third argument, over the installed artifact', () => {
    const root = pluginRoot();
    const installPath = join(root, 'cache', 'plot-marketplace', 'plot', '3.1.0');
    artifactUnder(root, 'cache', 'plot-marketplace', 'plot', '3.1.0');
    writeFileSync(
      join(root, 'installed_plugins.json'),
      JSON.stringify({ plugins: { 'plot@m': [{ scope: 'user', installPath, version: '3.1.0' }] } }),
    );
    const own = artifactUnder(pluginRoot(), 'checkout');
    expect(answerOf(['/work/repo', root, own]).out).toBe(`own-install\t${own}\t-\t-\n`);
  });

  it('asks the registry where the own board named as the third argument is absent', () => {
    const root = pluginRoot();
    const installPath = join(root, 'cache', 'plot-marketplace', 'plot', '3.1.0');
    const installed = artifactUnder(root, 'cache', 'plot-marketplace', 'plot', '3.1.0');
    writeFileSync(
      join(root, 'installed_plugins.json'),
      JSON.stringify({ plugins: { 'plot@m': [{ scope: 'user', installPath, version: '3.1.0' }] } }),
    );
    const absent = join(pluginRoot(), 'board', 'board-server.mjs');
    expect(answerOf(['/work/repo', root, absent]).out).toBe(`installed\t${installed}\t${installPath}\t3.1.0\n`);
  });

  it('refuses a call naming no roots', () => {
    expect(answerOf([]).code).toBe(EXIT.usage);
    expect(answerOf(['/work/repo']).code).toBe(EXIT.usage);
  });
});
