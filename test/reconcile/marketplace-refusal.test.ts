import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * A launcher that sources `plot-desk-root.sh` from a marketplace checkout
 * (`<plugins>/marketplaces/<m>/`) refuses where the registry answers
 * `installed`, and names the installed copy to run instead. Every other
 * registry word runs it: a machine with no applicable install has only the
 * checkout.
 */

const made: string[] = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const COPIED = ['plot-tmp.sh', 'plot-desk-root.sh', 'plot-config.sh', 'board/plot-desk-root.mjs', 'board/plot-plugin-install.mjs'];
const INSTALL = '/plugins-elsewhere/cache/m/plot/2.46.0';

/** One `installed_plugins.json` record. `projectPath` is set where `scope` is `project`. */
type InstallRecord = { scope: string; installPath: string; version: string; projectPath?: string };

const sandbox = (label: string, plotRecords?: { 'plot@m'?: InstallRecord[] }) => {
  const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-marketplace-${label}-`)));
  made.push(box);
  const plugins = path.join(box, 'plugins');
  const dst = path.join(plugins, 'marketplaces', 'm', 'skills', 'plot', 'scripts');
  fs.mkdirSync(path.join(dst, 'board'), { recursive: true });
  for (const f of COPIED) fs.copyFileSync(path.join(scripts, f), path.join(dst, f));
  // A launcher of the minimal shape: it sources the desk root and exits 0.
  fs.writeFileSync(path.join(dst, 'plot-sample.sh'), [
    '#!/usr/bin/env bash',
    'script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)',
    '. "$script_dir/plot-tmp.sh"',
    '. "$script_dir/plot-desk-root.sh"',
    'exit 0',
    '',
  ].join('\n'));
  if (plotRecords !== undefined) {
    fs.writeFileSync(path.join(plugins, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: plotRecords }));
  }
  const root = path.join(box, 'repo');
  fs.mkdirSync(root);
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root });
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Worktree root:** .worktrees\n');
  return { root, plugins, launcher: path.join(dst, 'plot-sample.sh') };
};

const launch = ({ root, plugins, launcher }: ReturnType<typeof sandbox>) => {
  const r = spawnSync('bash', [launcher], {
    encoding: 'utf8',
    cwd: root,
    timeout: 60000,
    env: { ...process.env, PLOT_PLUGIN_ROOT: plugins },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

test('a marketplace launcher refuses where the registry answers installed, naming the installed copy', () => {
  const s = sandbox('installed', { 'plot@m': [{ scope: 'user', installPath: INSTALL, version: '2.46.0' }] });
  const r = launch(s);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /running from the marketplace checkout/, r.out);
  assert.ok(r.out.includes(`run ${INSTALL}/skills/plot/scripts/plot-sample.sh (plot@m 2.46.0, user scope)`), r.out);
});

test('a marketplace launcher runs where the registry holds no Plot install', () => {
  const r = launch(sandbox('no-install', {}));
  assert.doesNotMatch(r.out, /marketplace checkout/, r.out);
  assert.equal(r.status, 0, r.out);
});

test('a marketplace launcher runs where the only Plot install belongs to another repository', () => {
  const r = launch(sandbox('other-install', { 'plot@m': [{ scope: 'project', installPath: INSTALL, version: '2.46.0', projectPath: '/work/other' }] }));
  assert.doesNotMatch(r.out, /marketplace checkout/, r.out);
  assert.equal(r.status, 0, r.out);
});

test('a marketplace launcher runs where the registry cannot be read', () => {
  const r = launch(sandbox('unread'));
  assert.doesNotMatch(r.out, /marketplace checkout/, r.out);
  assert.equal(r.status, 0, r.out);
});
