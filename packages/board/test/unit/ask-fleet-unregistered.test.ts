import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { removeTree } from '../rm-tree.ts';

/**
 * `plot-ask.mjs fleet` on a board with no extension: one refusal line and
 * exit 2, not an unhandled rejection.
 */

const { run } = await import('../../src/server/entry/main.ts');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');

const made: string[] = [];
const saved = { root: process.env.PLOT_REPO_ROOT, scripts: process.env.PLOT_SCRIPTS_DIR, mock: process.env.PLOT_BOARD_MOCK, plugins: process.env.PLOT_PLUGIN_ROOT };
const restore = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

afterEach(() => {
  restore('PLOT_REPO_ROOT', saved.root);
  restore('PLOT_SCRIPTS_DIR', saved.scripts);
  restore('PLOT_BOARD_MOCK', saved.mock);
  restore('PLOT_PLUGIN_ROOT', saved.plugins);
  for (const dir of made.splice(0)) removeTree(dir);
});

describe('plot-ask fleet', () => {
  it('answers unaskable no-fleet-readings, exit 2, where no extension registered fleet state', async () => {
    const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-fleet-'));
    made.push(repoRoot);
    fs.mkdirSync(path.join(repoRoot, 'docs/plans'), { recursive: true });
    process.env.PLOT_REPO_ROOT = repoRoot;
    process.env.PLOT_SCRIPTS_DIR = REAL_SCRIPTS;
    delete process.env.PLOT_BOARD_MOCK;
    // An empty plugin root: no installed extension registers fleet state.
    process.env.PLOT_PLUGIN_ROOT = repoRoot;
    let out = '';
    const code = await run(['fleet'], HERE, (s) => { out += s; });
    expect({ code, out }).toEqual({ code: 2, out: 'unaskable no-fleet-readings\n' });
  });
});
