import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * `plot-fleetctl.sh --start` fills `__FLEETD__` from the applicable install
 * that `installed_plugins.json` names, not from the copy that ran it. A start
 * from `cache/<marketplace>/plot/2.39.0/` with a registry naming 2.46.0 names
 * the 2.46.0 bundle; every other registry word names the running copy and
 * prints the word.
 */

const made = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const units = path.join(here, '..', '..', 'skills', 'plot', 'units');
const git = (cwd, ...args) => execFileSync('git', args, { encoding: 'utf8', cwd });
const major = process.versions.node.split('.')[0];

const COPIED = [
  'plot-fleetctl.sh', 'plot-worker-state.sh', 'plot-config.sh', 'plot-monitor-subject.sh', 'plot-desk-root.sh', 'plot-desk-dirt.sh',
  'board/plot-desk-root.mjs', 'board/plot-old-label.mjs', 'board/plot-fleetctl-start.mjs', 'board/plot-fleet-controls.mjs', 'board/plot-plugin-install.mjs',
];

/** A plugin copy at `<plugins>/cache/m/plot/<version>/` holding the fleet scripts and a stub fleetd. */
const pluginCopy = (plugins, version) => {
  const top = path.join(plugins, 'cache', 'm', 'plot', version);
  const dst = path.join(top, 'skills', 'plot', 'scripts');
  fs.mkdirSync(path.join(dst, 'board'), { recursive: true });
  for (const f of COPIED) fs.copyFileSync(path.join(scripts, f), path.join(dst, f));
  fs.cpSync(units, path.join(top, 'skills', 'plot', 'units'), { recursive: true });
  fs.writeFileSync(path.join(dst, 'board', 'plot-fleetd.mjs'), 'process.exit(0);\n');
  fs.writeFileSync(path.join(dst, 'board', 'plot-write-probe.mjs'), 'process.exit(0);\n');
  fs.writeFileSync(path.join(top, '.nvmrc'), `${major}\n`);
  return { top, ctl: path.join(dst, 'plot-fleetctl.sh') };
};

const sandbox = (label) => {
  const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-unit-path-${label}-`)));
  made.push(box);
  const plugins = path.join(box, 'plugins');
  const old = pluginCopy(plugins, '2.39.0');
  const root = path.join(box, 'repo');
  fs.mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), '# t\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n');
  const bin = path.join(box, 'bin');
  fs.mkdirSync(bin);
  for (const [name, body] of [['launchctl', 'exit 113'], ['systemctl', 'exit 3'], ['claude', 'exit 0']]) {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`);
    fs.chmodSync(path.join(bin, name), 0o755);
  }
  const home = path.join(box, 'home');
  fs.mkdirSync(path.join(home, 'Library', 'LaunchAgents'), { recursive: true });
  return { box, plugins, old, root, bin, home };
};

const registry = (plugins, entries) => fs.writeFileSync(path.join(plugins, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'plot@m': entries } }));

const dryStart = ({ old, root, bin, home, plugins }) => {
  try {
    return execFileSync('bash', [old.ctl, '--start', '--dry-run'], {
      encoding: 'utf8',
      cwd: root,
      timeout: 60000,
      env: {
        ...process.env,
        PLOT_UNATTENDED: undefined,
        PLOT_FLEET_LABEL: `com.plot-pm.unit-path-test-${process.pid}`,
        HOME: home,
        PLOT_PLUGIN_ROOT: plugins,
        PATH: `${bin}:${process.env.PATH}`,
      },
    });
  } catch (e) {
    assert.fail(`--start --dry-run exited ${e.status}\n${e.stdout}${e.stderr}`);
  }
};

test('a start from an older cached copy names the installed version\'s fleetd', () => {
  const s = sandbox('installed');
  const installed = pluginCopy(s.plugins, '2.46.0');
  registry(s.plugins, [{ scope: 'user', installPath: installed.top, version: '2.46.0' }]);
  const out = dryStart(s);
  const want = path.join(installed.top, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs');
  assert.match(out, new RegExp(`^fleetd: ${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(registry installed\\)$`, 'm'), out);
  assert.doesNotMatch(out, /2\.39\.0\/skills\/plot\/scripts\/board\/plot-fleetd\.mjs/, out);
});

test('an unread registry keeps the running copy and names the word', () => {
  const s = sandbox('unread');
  const out = dryStart(s);
  assert.ok(out.includes(`fleetd: ${path.join(s.old.top, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs')} (registry unread)`), out);
});

test('an install with no fleetd bundle keeps the running copy and names the word', () => {
  const s = sandbox('missing');
  const installed = path.join(s.plugins, 'cache', 'm', 'plot', '2.46.0');
  fs.mkdirSync(installed, { recursive: true });
  registry(s.plugins, [{ scope: 'user', installPath: installed, version: '2.46.0' }]);
  const out = dryStart(s);
  assert.ok(out.includes(`fleetd: ${path.join(s.old.top, 'skills', 'plot', 'scripts', 'board', 'plot-fleetd.mjs')} (registry install-missing-artifact)`), out);
});
