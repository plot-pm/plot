import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EXIT, run } from '../../src/server/entry/plugin-artifact.js';

/**
 * THE ENTRY IS AN ADAPTER AND THESE TEST THE ADAPTATION: the disk reads and the
 * wire. `pluginArtifact`'s precedence is asserted in the domain, once. What can
 * only fail here is the line bash reads — three tab-separated fields, `-` for an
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

const answerOf = (args: string[]): { code: number; out: string } => {
  let out = '';
  const code = run(args, (s) => {
    out += s;
  });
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
      JSON.stringify({ version: 2, plugins: { 'plot@plot-marketplace': [{ scope: 'user', installPath }] } }),
    );
    expect(answerOf(['/work/repo', root])).toEqual({ code: EXIT.ok, out: `installed\t${installed}\t${installPath}\n` });
  });

  it('writes `-` for every empty field', () => {
    const root = pluginRoot();
    expect(answerOf(['/work/repo', root])).toEqual({ code: EXIT.ok, out: 'unread\t-\t-\n' });
  });

  it('searches the marketplace copy where the registry does not parse', () => {
    const root = pluginRoot();
    const market = artifactUnder(root, 'marketplaces', 'plot-marketplace');
    writeFileSync(join(root, 'installed_plugins.json'), '{ not json');
    expect(answerOf(['/work/repo', root]).out).toBe(`unread\t${market}\t-\n`);
  });

  it('refuses a call naming no roots', () => {
    expect(answerOf([]).code).toBe(EXIT.usage);
    expect(answerOf(['/work/repo']).code).toBe(EXIT.usage);
  });
});
